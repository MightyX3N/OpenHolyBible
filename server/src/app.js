// App mode: the same server running inside the Android and desktop apps, for one device.
// Nobody logs in: the app opens /app/open with a secret it got at start, and the device's account and profiles are used.
// A server is optional: connecting to one links profiles to it, keeps their reading in sync and uses its AI and voices.
import { db, now, getSetting, setSetting } from './db.js';
import { createSession, setSessionCookie, profilesOf, accountOf, publicUser, requireUser } from './auth.js';
import { server } from './routes/accounts.js';

export const APP = process.env.OHB_APP === '1';
const KEY = process.env.OHB_APP_KEY || '';

const connection = () => getSetting('app.connection', null);
const links = () => db.prepare('SELECT * FROM app_links').all();
const linkOf = (userId) => db.prepare('SELECT * FROM app_links WHERE local_id = ?').get(userId);

/** the device's own account (made on first start) */
function deviceAccount() {
  let u = db.prepare("SELECT * FROM users WHERE username = 'device' AND parent_id IS NULL").get();
  if (!u) {
    const id = db.prepare(`INSERT INTO users (username, display_name, role, avatar_color, language, created_at) VALUES ('device', '', 'admin', '#7A2E24', ?, ?)`)
      .run(server().language || 'en', now()).lastInsertRowid;
    u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }
  return u;
}

/** a request to the connected server, as a profile (its token) or as the account */
async function remote(path, { method = 'GET', body, token, raw = false } = {}) {
  const c = connection();
  if (!c) throw Object.assign(new Error('Not connected to a server.'), { status: 409 });
  const res = await fetch(new URL(path, c.url), {
    method, headers: { authorization: `Bearer ${token || c.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000),
  });
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `The server answered ${res.status}.`), { status: res.status });
  return data;
}

// ---------- sync: reading places, bookmarks and settings of each linked profile; the newest change wins ----------
function localState(userId, since) {
  return {
    places: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, updated_at AS at FROM reading_places WHERE user_id = ? AND updated_at > ?').all(userId, since),
    last: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, updated_at AS at FROM progress WHERE user_id = ?').get(userId) || null,
    bookmarks: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, note, color, created_at AS created, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND COALESCE(updated_at, created_at) > ?').all(userId, since),
    removed: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, at FROM bookmark_removed WHERE user_id = ? AND at > ?').all(userId, since),
    settings: (() => { const r = db.prepare('SELECT json, updated_at AS at FROM user_settings WHERE user_id = ?').get(userId); return r && r.at > since ? { json: JSON.parse(r.json || '{}'), at: r.at } : null; })(),
  };
}
let syncing = null;
export async function syncAll() {
  if (syncing) return syncing;
  syncing = (async () => {
    const out = [];
    for (const l of links()) {
      try {
        // send what changed here, then take what changed there (the same merge rules run on both sides)
        await remote('/api/sync', { method: 'POST', token: l.token, body: localState(l.local_id, l.last_sync || 0) });
        const theirs = await remote(`/api/sync?since=${l.last_sync || 0}`, { token: l.token });
        mergeLocal(l.local_id, theirs);
        db.prepare('UPDATE app_links SET last_sync = ?, error = NULL WHERE local_id = ?').run(theirs.at || now(), l.local_id);
        out.push({ local: l.local_id, ok: true });
      } catch (e) {
        db.prepare('UPDATE app_links SET error = ? WHERE local_id = ?').run(String(e.message).slice(0, 200), l.local_id);
        out.push({ local: l.local_id, ok: false, error: e.message });
      }
    }
    return out;
  })().finally(() => { syncing = null; });
  return syncing;
}
function mergeLocal(u, s) {
  db.transaction(() => {
    for (const p of s.places || []) {
      const cur = db.prepare('SELECT updated_at FROM reading_places WHERE user_id = ? AND translation_id = ?').get(u, p.t);
      if (!cur || cur.updated_at < p.at) db.prepare(`INSERT INTO reading_places (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, translation_id) DO UPDATE SET book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`).run(u, p.t, p.b, p.c, p.v, p.at);
    }
    if (s.last) {
      const cur = db.prepare('SELECT updated_at FROM progress WHERE user_id = ?').get(u);
      if (!cur || cur.updated_at < s.last.at) db.prepare(`INSERT INTO progress (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET translation_id = excluded.translation_id, book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`).run(u, s.last.t, s.last.b, s.last.c, s.last.v, s.last.at);
    }
    for (const m of s.bookmarks || []) {
      const cur = db.prepare('SELECT id, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, m.t, m.b, m.c, m.v);
      const gone = db.prepare('SELECT at FROM bookmark_removed WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, m.t, m.b, m.c, m.v);
      if ((gone && gone.at >= m.at) || (cur && cur.at >= m.at)) continue;
      if (cur) db.prepare('UPDATE bookmarks SET note = ?, color = ?, updated_at = ? WHERE id = ?').run(m.note || '', m.color || null, m.at, cur.id);
      else db.prepare('INSERT INTO bookmarks (user_id, translation_id, book_id, chapter, verse, note, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(u, m.t, m.b, m.c, m.v, m.note || '', m.color || null, m.created || m.at, m.at);
      if (gone) db.prepare('DELETE FROM bookmark_removed WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').run(u, m.t, m.b, m.c, m.v);
    }
    for (const r of s.removed || []) {
      const cur = db.prepare('SELECT id, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, r.t, r.b, r.c, r.v);
      if (cur && cur.at > r.at) continue;
      if (cur) db.prepare('DELETE FROM bookmarks WHERE id = ?').run(cur.id);
      db.prepare('INSERT OR REPLACE INTO bookmark_removed (user_id, translation_id, book_id, chapter, verse, at) VALUES (?, ?, ?, ?, ?, ?)').run(u, r.t, r.b, r.c, r.v, r.at);
    }
    if (s.settings) {
      const cur = db.prepare('SELECT updated_at FROM user_settings WHERE user_id = ?').get(u);
      if (!cur || cur.updated_at < s.settings.at) db.prepare('INSERT INTO user_settings (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(u, JSON.stringify(s.settings.json || {}), s.settings.at);
    }
  })();
}

export default async function appMode(app) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_links (local_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, remote_id INTEGER NOT NULL,
    remote_name TEXT, token TEXT NOT NULL, last_sync INTEGER NOT NULL DEFAULT 0, error TEXT)`);

  // the app opens this with the secret it started the server with; the device's session is set up as a cookie
  app.get('/app/open', async (req, reply) => {
    if (!KEY || req.query.k !== KEY) return reply.code(403).type('text/plain').send('Open OpenHolyBible from the app.');
    const s = server();
    if (s.setupDone) {
      const acc = deviceAccount();
      setSessionCookie(reply, createSession(acc.id, { choose: profilesOf(acc.id).length > 1 || !!acc.pin_hash }), true);
    }
    return reply.redirect('/');
  });

  // first start: "On this device only" (a server can be connected later, or right away from the welcome screen)
  app.post('/api/app/setup', async (req, reply) => {
    const s = server();
    if (s.setupDone) return { ok: true };
    setSetting('server', { ...s, setupDone: true, mode: 'private', profilePicker: false, name: 'OpenHolyBible', language: ['da', 'en'].includes(req.body?.language) ? req.body.language : s.language || 'en' });
    const acc = deviceAccount();
    setSessionCookie(reply, createSession(acc.id), true);
    return { ok: true };
  });

  app.get('/api/app/connection', { preHandler: requireUser }, async () => {
    const c = connection();
    if (!c) return { connected: false };
    return { connected: true, url: c.url, name: c.name, account: c.account, links: links().map((l) => ({ local: l.local_id, remote: l.remote_id, remoteName: l.remote_name, lastSync: l.last_sync, error: l.error })) };
  });

  // "Found: Our Family Bible · Private, invite only"
  app.post('/api/app/probe', { preHandler: requireUser }, async (req, reply) => {
    let url;
    try { url = new URL(/^https?:\/\//i.test(req.body?.url || '') ? req.body.url : `https://${req.body?.url || ''}`); } catch { return reply.code(400).send({ error: 'That is not a web address.' }); }
    try {
      const res = await fetch(new URL('/api/status', url), { signal: AbortSignal.timeout(15000) });
      const st = await res.json();
      if (!('setupDone' in st)) throw new Error('not ours');
      return { url: url.origin, name: st.serverName, mode: st.mode, approval: st.approval };
    } catch { return reply.code(404).send({ error: 'No OpenHolyBible server answered at that address.' }); }
  });

  app.post('/api/app/connect', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const { url, username, password, name } = req.body || {};
    let r;
    try {
      const res = await fetch(new URL('/api/login', url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, token: true }), signal: AbortSignal.timeout(20000) });
      r = await res.json();
      if (!res.ok) return reply.code(res.status).send({ error: r.error || 'Could not log in.' });
    } catch { return reply.code(502).send({ error: 'The server could not be reached.' }); }
    setSetting('app.connection', { url: new URL(url).origin, name: name || new URL(url).host, token: r.token, account: { id: r.account.id, username: r.account.username, displayName: r.account.displayName }, at: now() });
    const local = profilesOf(accountOf(req.user)).map((u) => ({ id: u.id, displayName: u.display_name, avatarColor: u.avatar_color, isChild: !!u.is_child, hasPin: !!u.pin_hash,
      bookmarks: db.prepare('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ?').get(u.id).n,
      lastRead: (() => { const p = db.prepare('SELECT p.chapter, b.name FROM progress p LEFT JOIN books b ON b.translation_id = p.translation_id AND b.book_id = p.book_id WHERE p.user_id = ?').get(u.id); return p?.name ? `${p.name} ${p.chapter}` : null; })() }));
    return { ok: true, remote: r.profiles, local, account: r.account };
  });

  // what to do with each profile on this device: add to the account as a new profile, link to one there, or keep here
  app.post('/api/app/link', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const mine = profilesOf(accountOf(req.user));
    for (const l of req.body?.links || []) {
      const u = mine.find((x) => x.id === +l.local); if (!u) continue;
      db.prepare('DELETE FROM app_links WHERE local_id = ?').run(u.id);
      if (l.action === 'local') continue;
      let remoteId = +l.remote; let remoteName = l.remoteName || '';
      if (l.action === 'new') {
        const made = await remote('/api/family', { method: 'POST', body: { name: u.display_name || 'Reader', kid: !!u.is_child, color: u.avatar_color } });
        remoteId = made.id; remoteName = u.display_name;
      }
      const t = await remote('/api/account/profile-token', { method: 'POST', body: { id: remoteId } });
      db.prepare('INSERT INTO app_links (local_id, remote_id, remote_name, token) VALUES (?, ?, ?, ?)').run(u.id, remoteId, remoteName || t.profile.displayName, t.token);
    }
    return { ok: true, sync: await syncAll() };
  });

  app.post('/api/app/sync', { preHandler: requireUser }, async () => ({ sync: await syncAll() }));

  app.post('/api/app/disconnect', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    try { await remote('/api/logout', { method: 'POST' }); } catch {}
    db.prepare('DELETE FROM app_links').run();
    setSetting('app.connection', null);
    return { ok: true };
  });

  setInterval(() => { if (connection()) syncAll().catch(() => {}); }, 5 * 60e3).unref();
}

/** hooks for every route (Fastify keeps hooks inside a plugin to that plugin, so these go on the main instance) */
export function appHooks(app) {
  // the AI helper and AI voices come from the connected server, as the linked profile (or the account)
  app.addHook('preHandler', async (req, reply) => {
    const u = req.url;
    if (!(u.startsWith('/api/ai/') || u.startsWith('/api/audio/verse/'))) return;
    const c = connection(); if (!c || !req.user) return; // not connected: the local server answers ("turned off")
    const token = linkOf(req.user.id)?.token || c.token;
    try {
      const res = await remote(u, { method: req.method, body: req.method === 'POST' ? req.body : undefined, token, raw: true });
      reply.code(res.status);
      for (const h of ['content-type', 'x-audio-seconds']) if (res.headers.get(h)) reply.header(h, res.headers.get(h));
      return reply.send(Buffer.from(await res.arrayBuffer()));
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  // keep in step: every few minutes, and soon after something changed here
  let timer = null;
  app.addHook('onResponse', async (req) => {
    if (!connection() || req.method === 'GET') return;
    if (!/^\/api\/(progress|bookmarks|me\/settings)/.test(req.url)) return;
    clearTimeout(timer); timer = setTimeout(() => syncAll().catch(() => {}), 8000);
  });
}

/** what the app shows about the connection in /api/status */
export function appStatus(user) {
  if (!APP) return null;
  const c = connection();
  return { connected: !!c, server: c ? { name: c.name, url: c.url } : null, linked: user ? !!linkOf(user.id) : false };
}
export { publicUser };
