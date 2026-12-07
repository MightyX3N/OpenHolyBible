import { db, now, json } from '../db.js';
import { sha256, randomToken, effective, usageToday, publicUser } from '../auth.js';
import { setUserGroups, SCOPES } from './admin.js';

/** Developer API for payment/donation systems, member sync and more. Bearer ohb_… keys with scopes. */
export default async function external(app) {
  app.addHook('preHandler', (req, reply, done) => {
    const m = (req.headers.authorization || '').match(/^Bearer\s+(ohb_\S+)$/);
    const key = m && db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(sha256(m[1]));
    if (!key) { reply.code(401).send({ error: 'Missing or unknown API key.' }); return; }
    db.prepare('UPDATE api_keys SET last_used = ? WHERE id = ?').run(now(), key.id);
    req.scopes = new Set(json(key.scopes, []));
    done();
  });
  const need = (scope) => (req, reply, done) => (req.scopes.has(scope) ? done() : reply.code(403).send({ error: `This key needs the ${scope} permission.` }));

  app.get('/api/v1', async () => ({ name: 'OpenHolyBible API', version: 1, scopes: SCOPES, docs: '/api/docs' }));

  app.get('/api/v1/users', { preHandler: need('users:read') }, async (req) => {
    const q = String(req.query.username || req.query.email || '');
    const rows = q ? db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').all(q, q) : db.prepare('SELECT * FROM users ORDER BY id').all();
    return rows.map((u) => ({ ...publicUser(u), groups: db.prepare('SELECT g.id, g.name FROM user_groups ug JOIN groups g ON g.id = ug.group_id WHERE ug.user_id = ?').all(u.id) }));
  });

  app.put('/api/v1/users/:id', { preHandler: need('users:write') }, async (req, reply) => {
    const { status } = req.body || {};
    if (!['active', 'disabled'].includes(status)) return reply.code(400).send({ error: 'status must be active or disabled' });
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, +req.params.id);
    return { ok: true };
  });

  app.get('/api/v1/groups', { preHandler: need('groups:assign') }, async () => db.prepare('SELECT id, name, buyable FROM groups WHERE builtin = 0').all());

  app.post('/api/v1/users/:id/groups', { preHandler: need('groups:assign') }, async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(+req.params.id);
    const g = db.prepare('SELECT * FROM groups WHERE id = ? OR name = ?').get(+req.body?.groupId || -1, String(req.body?.group || ''));
    if (!u || !g || g.builtin) return reply.code(404).send({ error: 'User or group not found.' });
    const cur = db.prepare('SELECT group_id FROM user_groups WHERE user_id = ?').all(u.id).map((r) => r.group_id);
    setUserGroups(u.id, [...new Set([...cur, g.id])]);
    return { ok: true };
  });

  app.delete('/api/v1/users/:id/groups/:group', { preHandler: need('groups:assign') }, async (req) => {
    const cur = db.prepare('SELECT group_id FROM user_groups WHERE user_id = ?').all(+req.params.id).map((r) => r.group_id);
    setUserGroups(+req.params.id, cur.filter((g) => g !== +req.params.group));
    return { ok: true };
  });

  app.post('/api/v1/invites', { preHandler: need('invites:create') }, async (req) => {
    const code = `${randomToken(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4)}-${randomToken(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4)}`;
    const days = +req.body?.days || 7;
    db.prepare("INSERT INTO invites (code, role, uses_left, expires_at, created_at) VALUES (?, 'reader', ?, ?, ?)").run(code, req.body?.once === false ? null : 1, now() + days * 86400e3, now());
    return { code, path: `/join/${code}` };
  });

  app.get('/api/v1/users/:id/progress', { preHandler: need('progress:read') }, async (req) => ({
    progress: db.prepare('SELECT translation_id AS translationId, book_id AS book, chapter, verse, updated_at AS updatedAt FROM progress WHERE user_id = ?').get(+req.params.id) || null,
    bookmarks: db.prepare('SELECT translation_id AS translationId, book_id AS book, chapter, verse, note, created_at AS createdAt FROM bookmarks WHERE user_id = ?').all(+req.params.id),
  }));

  app.get('/api/v1/users/:id/limits', { preHandler: need('limits:read') }, async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(+req.params.id);
    if (!u) return reply.code(404).send({ error: 'User not found.' });
    const e = effective(u);
    const fix = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === Infinity ? null : v]));
    return { limits: fix(e.limits), features: e.features, usageToday: usageToday(u.id), groups: e.groups };
  });
}
