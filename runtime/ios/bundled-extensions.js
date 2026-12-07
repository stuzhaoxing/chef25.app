import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { PUBLIC_DIRECTORIES } from '../constants.js';
import { getConfigValue } from '../util.js';

export const router = express.Router();

export function extensionsEnabledFeatureGuard(_req, res, next) {
    if (!getConfigValue('extensions.enabled', true, 'boolean')) return res.sendStatus(404);
    next();
}

function bundledExtensions(directory, prefix = '') {
    return fs.readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && entry.name !== 'third-party')
        .filter(entry => fs.existsSync(path.join(directory, entry.name, 'manifest.json')))
        .map(entry => ({ type: 'system', name: prefix + entry.name }));
}

router.use(extensionsEnabledFeatureGuard);
router.get('/discover', (_req, res) => {
    res.json([
        ...bundledExtensions(PUBLIC_DIRECTORIES.extensions),
        ...bundledExtensions(PUBLIC_DIRECTORIES.globalExtensions, 'third-party/'),
    ]);
});
// The iOS app bundle is the only source of extension code, including updates.
router.use((_req, res) => res.sendStatus(404));
