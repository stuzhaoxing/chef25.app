import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

const requests = new AsyncLocalStorage();
const users = new Map();
const prefix = '/api/tavtale/model-consent';

function currentUser(req) {
    const handle = req.user.profile.handle;
    if (!users.has(handle)) {
        users.set(handle, { grants: new Set(), pending: new Map(), clients: new Set() });
    }
    return users.get(handle);
}

function state(user) {
    return {
        grants: [...user.grants].sort(),
        pending: [...user.pending.values()].map(({ id, origin }) => ({ id, origin })),
    };
}

function broadcast(user) {
    const frame = 'data: ' + JSON.stringify(state(user)) + '\n\n';
    for (const client of user.clients) client.write(frame);
}

function decide(user, pending, allowed) {
    user.pending.delete(pending.origin);
    clearTimeout(pending.timer);
    if (allowed) user.grants.add(pending.origin);
    for (const done of pending.waiters) done(allowed);
    broadcast(user);
}

function waitForChoice(user, origin, signal) {
    if (signal.aborted) return Promise.resolve(false);
    if (user.grants.has(origin)) return Promise.resolve(true);
    let pending = user.pending.get(origin);
    if (!pending) {
        pending = { id: randomUUID(), origin, waiters: new Set() };
        user.pending.set(origin, pending);
        pending.timer = setTimeout(() => decide(user, pending, false), 90_000);
    }
    return new Promise(resolve => {
        const finish = allowed => {
            signal.removeEventListener('abort', cancel);
            pending.waiters.delete(finish);
            resolve(allowed);
        };
        const cancel = () => {
            finish(false);
            if (!pending.waiters.size && user.pending.get(origin) === pending) {
                decide(user, pending, false);
            }
        };
        pending.waiters.add(finish);
        signal.addEventListener('abort', cancel, { once: true });
        broadcast(user);
    });
}

// Called with the resolved destination before either HTTP transport opens a connection.
export async function requireRecipient(input) {
    const context = requests.getStore();
    if (!context) return false;
    const url = new URL(input?.url ?? input);
    if (url.protocol === 'data:' || url.protocol === 'file:') return false;
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Unsupported model endpoint protocol');
    if (!await waitForChoice(context.user, url.origin, context.signal)) {
        throw new Error('Model service permission was declined or expired');
    }
    return true;
}

export function installModelConsent(app) {
    app.get(prefix + '/events', (req, res) => {
        const user = currentUser(req);
        res.set({
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
        });
        res.flushHeaders();
        user.clients.add(res);
        broadcast(user);
        res.on('close', () => user.clients.delete(res));
    });
    app.post(prefix + '/decision', (req, res) => {
        const user = currentUser(req);
        const pending = [...user.pending.values()].find(item => item.id === req.body?.id);
        if (!pending || typeof req.body.allow !== 'boolean') return res.sendStatus(409);
        decide(user, pending, req.body.allow);
        res.sendStatus(204);
    });
    app.post(prefix + '/revoke', (req, res) => {
        const user = currentUser(req);
        user.grants.delete(req.body?.origin);
        broadcast(user);
        res.sendStatus(204);
    });
    // Local tokenizers and other routes in these groups run without asking until they send HTTP.
    app.use(['/api/backends', '/api/novelai', '/api/horde', '/api/tokenizers',
        '/api/openrouter', '/api/nanogpt', '/api/openai', '/api/google', '/api/anthropic',
        '/api/azure', '/api/volcengine', '/api/minimax'], (req, res, next) => {
        const abort = new AbortController();
        res.once('close', () => abort.abort());
        requests.run({ user: currentUser(req), signal: abort.signal }, next);
    });
}
