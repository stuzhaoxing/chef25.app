// Run against a prepared iOS runtime. All requests and data in this smoke test stay local.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const project = path.resolve(process.argv[2]);
const temp = await mkdtemp(path.join(os.tmpdir(), 'tavtale-consent-'));
const controller = new AbortController();
const servers = [];
let app;

async function serve(handler) {
    const server = http.createServer(handler);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
}
const origin = server => 'http://127.0.0.1:' + server.address().port;

try {
    let firstHits = 0, secondHits = 0, redirectTo = '';
    const second = await serve((req, res) => {
        secondHits++;
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":[]}');
    });
    const first = await serve((req, res) => {
        firstHits++;
        if (redirectTo) return res.writeHead(307, { Location: redirectTo }).end();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(req.url.endsWith('/models') ? '{"data":[{"id":"demo-local"}]}'
            : '{"choices":[{"message":{"role":"assistant","content":"local test reply"}}]}');
    });
    const placeholder = await serve((req, res) => res.end());
    const port = placeholder.address().port;
    await new Promise(resolve => placeholder.close(resolve));
    const url = 'http://127.0.0.1:' + port;
    app = spawn(process.execPath, ['server.js', '--port', String(port), '--listen=false',
        '--browserLaunchEnabled=false', '--enableIPv6=false', '--dataRoot', path.join(temp, 'data'),
        '--configPath', path.join(temp, 'config.yaml')], { cwd: project, stdio: 'ignore' });
    let csrf;
    for (let i = 0; i < 120 && !csrf; i++) {
        if (app.exitCode !== null) throw new Error('Test app exited before startup');
        try { csrf = await fetch(url + '/csrf-token'); } catch { await delay(500); }
    }
    assert.ok(csrf?.ok, 'test app started');
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': (await csrf.json()).token,
        Cookie: csrf.headers.getSetCookie().map(x => x.split(';')[0]).join('; ') };
    function post(route, body) {
        return fetch(url + route, { method: 'POST', headers, body: JSON.stringify(body),
            signal: AbortSignal.timeout(20_000) });
    }
    const local = await post('/api/settings/get', {});
    assert.ok(local.ok, 'ordinary local use');
    const sse = await fetch(url + '/api/tavtale/model-consent/events', { headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]) });
    assert.ok(sse.ok);
    const stream = sse.body.pipeThrough(new TextDecoderStream()).getReader();
    let carry = '';
    async function stateMatching(match) {
        for (;;) {
            const end = carry.indexOf('\n\n');
            if (end < 0) {
                const part = await stream.read();
                assert.equal(part.done, false);
                carry += part.value;
                continue;
            }
            const frame = carry.slice(0, end);
            carry = carry.slice(end + 2);
            const snapshot = JSON.parse(frame.slice('data: '.length));
            if (match(snapshot)) return snapshot;
        }
    }
    const consent = '/api/tavtale/model-consent';
    const chat = '/api/backends/chat-completions';
    const config = { chat_completion_source: 'custom', custom_url: origin(first) + '/v1',
        model: 'demo-local', messages: [{ role: 'user', content: 'synthetic test' }] };
    async function decide(recipient, allow) {
        const state = await stateMatching(s => s.pending.some(x => x.origin === recipient));
        const pending = state.pending.find(x => x.origin === recipient);
        assert.deepEqual(Object.keys(pending).sort(), ['id', 'origin']);
        assert.ok((await post(consent + '/decision', { id: pending.id, allow })).ok);
    }
    const denied = post(chat + '/status', config);
    await decide(origin(first), false);
    await denied;
    assert.equal(firstHits, 0, 'denial sends no model request');
    const granted = post(chat + '/status', config);
    await decide(origin(first), true);
    assert.match(await (await granted).text(), /demo-local/);
    assert.equal(firstHits, 1);
    const reply = await post(chat + '/generate', config);
    assert.match(await reply.text(), /local test reply/);
    assert.equal(firstHits, 2);
    redirectTo = origin(second) + '/models';
    const redirected = post(chat + '/status', config);
    await decide(origin(second), false);
    await redirected;
    assert.equal(secondHits, 0, 'unapproved redirect received nothing');
    redirectTo = '';
    assert.ok((await post(consent + '/revoke', { origin: origin(first) })).ok);
    const before = firstHits;
    const revoked = post(chat + '/generate', config);
    await decide(origin(first), false);
    await revoked;
    assert.equal(firstHits, before, 'revoked origin received nothing');
    console.log('PASS: local use, actual status/generation, denial, grants, redirect isolation, revocation');
} finally {
    controller.abort();
    if (app && app.exitCode === null && app.signalCode === null) {
        const exited = once(app, 'exit');
        app.kill();
        await exited;
    }
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    await rm(temp, { recursive: true, force: true });
}
