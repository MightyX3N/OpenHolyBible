import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { db } from './db.js';
import { userFromRequest } from './auth.js';
import accounts from './routes/accounts.js';
import reading, { recheckOldUploads } from './routes/reading.js';
import admin from './routes/admin.js';
import external from './routes/external.js';
import { startWebhookWorker } from './services/webhooks.js';
import { resumeJobs } from './services/audio.js';
import { upgradeDownloads } from './services/translations.js';
import { loadBookNamesIntoParser } from './services/translations.js';
import { API_DOCS } from './docs.js';
import appMode, { APP, appHooks } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = process.env.PUBLIC_DIR || path.resolve(here, '../public');

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' }, trustProxy: true, bodyLimit: 2 * 1024 * 1024 });
await app.register(cookie);
await app.register(multipart);
app.decorateRequest('user', null);
app.addHook('onRequest', async (req) => { if (req.url.startsWith('/api/') && !req.url.startsWith('/api/v1')) req.user = userFromRequest(req); });

app.get('/api/health', async () => ({ ok: true }));
app.get('/api/docs', async (req, reply) => reply.type('text/markdown; charset=utf-8').send(API_DOCS));

if (APP) { appHooks(app); await app.register(appMode); }
await app.register(accounts);
await app.register(admin);
await app.register(external);
await app.register(reading);

if (fs.existsSync(PUBLIC)) {
  await app.register(fstatic, { root: PUBLIC, wildcard: false, setHeaders: (res, p) => {
    if (p.endsWith('sw.js') || p.endsWith('.html') || p.endsWith('manifest.webmanifest')) res.setHeader('cache-control', 'no-cache');
    else if (p.includes(`${path.sep}assets${path.sep}`)) res.setHeader('cache-control', 'public, max-age=31536000, immutable');
  } });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    return reply.type('text/html').header('cache-control', 'no-cache').send(fs.readFileSync(path.join(PUBLIC, 'index.html')));
  });
}

loadBookNamesIntoParser();
startWebhookWorker();
resumeJobs();
db.prepare("UPDATE translations SET status = 'error', error = 'The server restarted during download. Try again.' WHERE status IN ('downloading', 'processing') AND source != 'upload'").run();
db.prepare("UPDATE translations SET split_version = 0 WHERE source = 'upload' AND status = 'processing'").run(); // cut off by a restart: check again
recheckOldUploads().catch(() => {});
upgradeDownloads().catch(() => {});

const port = +process.env.PORT || 8080;
// inside the apps the server is only for this device
await app.listen({ port, host: APP ? '127.0.0.1' : (process.env.HOST || '0.0.0.0') });
if (process.send) process.send({ ready: true, port: app.server.address().port });
