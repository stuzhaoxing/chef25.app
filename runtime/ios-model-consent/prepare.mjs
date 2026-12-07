import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function prepareModelConsent(projectRoot) {
    const copy = (source, dest) => cp(
        path.join(import.meta.dirname, source), path.join(projectRoot, dest),
    );
    async function replace(file, match, replacement) {
        const target = path.join(projectRoot, file);
        const text = await readFile(target, 'utf8');
        if (text.includes(replacement)) return;
        if (text.split(match).length !== 2) throw new Error('Unexpected consent integration point: ' + file);
        await writeFile(target, text.replace(match, () => replacement));
    }
    await copy('server.mjs', 'src/tavtale-model-consent.mjs');
    await copy('client.js', 'public/tavtale-model-consent.js');
    await copy('dialog.css', 'public/css/tavtale-model-consent.css');
    await replace('src/server-main.js', 'app.use(requireLoginMiddleware);',
        "app.use(requireLoginMiddleware);\ninstallModelConsent(app);");
    await replace('src/server-main.js', "import './fetch-patch.js';",
        "import './fetch-patch.js';\nimport { installModelConsent } from './tavtale-model-consent.mjs';");
    // node-fetch follows redirects by recursively calling this function, checking each new origin.
    const fetchEntry = 'export default async function fetch(url, options_) {';
    await replace('node_modules/node-fetch/src/index.js', fetchEntry,
        "import { requireRecipient } from '../../../src/tavtale-model-consent.mjs';\n" +
        fetchEntry + '\n\tawait requireRecipient(url);');
    // The Horde SDK uses built-in fetch. Its internal cross-origin redirects cannot be intercepted.
    await replace('src/fetch-patch.js', 'const originalFetch = globalThis.fetch;',
        "import { requireRecipient } from './tavtale-model-consent.mjs';\nconst originalFetch = globalThis.fetch;");
    await replace('src/fetch-patch.js', 'return originalFetch(request, options);',
        "const guarded = await requireRecipient(request);\n        return originalFetch(request, guarded ? { ...options, redirect: 'error' } : options);");
    // Restoring the default Horde selector used to contact the provider on every local launch.
    await replace('public/script.js', 'function changeMainAPI(api = null) {',
        'function changeMainAPI(api = null, discoverHorde = true) {');
    await replace('public/script.js', "if (main_api == 'koboldhorde') {\n        getStatusHorde();",
        "if (discoverHorde && main_api == 'koboldhorde') {\n        getStatusHorde();");
    await replace('public/script.js', "changeMainAPI();\n\n        //Load User's Name and Avatar",
        "changeMainAPI(null, false);\n\n        //Load User's Name and Avatar");
    await replace('public/scripts/horde.js', "$('#horde_refresh').on('click', () => getHordeModels(true));",
        "$('#horde_refresh').on('click', () => { getStatusHorde(); getHordeModels(true); });");
    await replace('public/index.html', '</head>',
        '<link rel="stylesheet" href="/css/tavtale-model-consent.css">\n<script defer src="/tavtale-model-consent.js"></script>\n</head>');
}
