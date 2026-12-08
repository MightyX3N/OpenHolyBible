import QRCode from 'qrcode';
import { db, now, getSetting, setSetting, json } from '../db.js';
import {
  hashSecret, verifySecret, createSession, setSessionCookie, publicUser, COOKIE, sha256, randomToken,
  requireUser, requireAdmin, effective, usageToday, accountOf, profilesOf,
} from '../auth.js';
import { emit } from '../services/webhooks.js';
import { catalogue, importTranslation } from '../services/translations.js';
import { listModels, testConnection, aiEnabled } from '../services/ai.js';
import { APP, appStatus } from '../app.js';
import { saveAudioConfig } from '../services/audio.js';

export const COLORS = ['#7A2E24', '#2F5A3A', '#2C4A6B', '#8A5A12', '#5B3F7A'];
const pickColor = () => COLORS[Math.floor(Math.random() * COLORS.length)];

export function server() {
  return getSetting('server', { setupDone: false, mode: 'private', approval: false, name: 'OpenHolyBible', language: 'en', profilePicker: true, uploads: { who: 'everyone', visibility: 'private' } });
}

function lastRead(userId) {
  const p = db.prepare(`SELECT p.*, b.name AS book_name FROM progress p LEFT JOIN books b ON b.translation_id = p.translation_id AND b.book_id = p.book_id WHERE p.user_id = ?`).get(userId);
  return p?.book_name ? `${p.book_name} ${p.chapter}` : null;
}

function validUsername(u) { return /^[a-zA-Z0-9._-]{2,32}$/.test(u || ''); }
function validPassword(p) { return typeof p === 'string' && p.length >= 8; }

const attempts = new Map();
function tooMany(key) {
  const a = attempts.get(key) || { n: 0, at: now() };
  if (now() - a.at > 15 * 60e3) { a.n = 0; a.at = now(); }
  a.n++; attempts.set(key, a);
  return a.n > 10;
}

export default async function accounts(app) {
  app.get('/api/status', async (req) => {
    const s = server();
    return {
      setupDone: !!s.setupDone, mode: s.mode, approval: !!s.approval, serverName: s.name, language: s.language,
      profilePicker: s.mode === 'private' && s.profilePicker !== false, profileColors: COLORS,
      app: APP ? appStatus(req.user) : null, ai: aiEnabled() || !!(APP && appStatus(req.user)?.connected),
      user: req.user ? { ...publicUser(req.user), effective: effective(req.user), usage: usageToday(req.user.id),
        profiles: profilesOf(req.user.session_account || accountOf(req.user)).length, chooseProfile: !!req.user.session_choose } : null,
    };
  });

  // ---------- first-run setup (only while no setup is done) ----------
  const setupOnly = (req, reply, done) => { if (server().setupDone) reply.code(403).send({ error: 'Setup is already done.' }); else done(); };

  app.get('/api/setup/catalogue', { preHandler: setupOnly }, async () => {
    const list = await catalogue();
    return list.map((t) => ({ sourceId: t.sourceId, name: t.name, shortName: t.shortName, language: t.language, languageName: t.languageName, license: t.license, books: t.books }));
  });
  app.post('/api/setup/test-ai', { preHandler: setupOnly }, async (req, reply) => {
    try {
      const models = req.body.model ? null : await listModels(req.body);
      if (models) return { ok: true, models };
      return { ok: true, answer: await testConnection(req.body) };
    } catch (e) { return reply.code(400).send({ error: e.message }); }
  });

  app.post('/api/setup', { preHandler: setupOnly }, async (req, reply) => {
    const b = req.body || {};
    if (!validUsername(b.admin?.username)) return reply.code(400).send({ error: 'Pick a username of 2–32 letters, numbers, dots or dashes.' });
    if (!validPassword(b.admin?.password)) return reply.code(400).send({ error: 'The password must be at least 8 characters.' });
    const hash = await hashSecret(b.admin.password);
    let userId;
    db.transaction(() => {
      db.prepare("INSERT OR IGNORE INTO groups (name, description, builtin) VALUES ('Everyone', 'Everyone who has an account', 1)").run();
      userId = db.prepare(`INSERT INTO users (username, display_name, email, password_hash, role, avatar_color, language, created_at)
        VALUES (?, ?, ?, ?, 'admin', ?, ?, ?)`).run(b.admin.username, b.admin.displayName || b.admin.username, b.admin.email || null, hash, COLORS[0], b.language || 'en', now()).lastInsertRowid;
      setSetting('server', {
        setupDone: true, mode: b.mode === 'public' ? 'public' : 'private', approval: !!b.approval, name: (b.serverName || 'OpenHolyBible').slice(0, 60),
        language: b.language || 'en', profilePicker: true,
        uploads: { enabled: b.uploads?.enabled !== false, who: b.uploads?.who || 'everyone', visibility: b.uploads?.visibility || 'private' },
      });
      setSetting('ai', { provider: b.ai?.provider || 'off', url: b.ai?.url || '', apiKey: b.ai?.apiKey || '', model: b.ai?.model || '', explain: true, rewrite: true });
      if (b.apiBible?.key) setSetting('apiBible', { key: b.apiBible.key });
    })();
    if (b.audio?.engine) saveAudioConfig({ engine: b.audio.engine, url: b.audio.url });
    else {
      // turn read aloud on if a Kokoro voice engine answers at its usual address (docker-compose service "kokoro")
      const url = process.env.KOKORO_URL || 'http://kokoro:8880';
      fetch(`${url}/v1/audio/voices`, { signal: AbortSignal.timeout(3000) }).then((r) => { if (r.ok) saveAudioConfig({ engine: 'kokoro', url }); }).catch(() => {});
    }
    for (const id of (b.translations || []).slice(0, 50)) importTranslation(id).catch(() => {});
    const token = createSession(userId);
    setSessionCookie(reply, token);
    return { ok: true };
  });

  // ---------- sign-up, invites, login ----------
  app.post('/api/signup', async (req, reply) => {
    const s = server();
    if (s.mode !== 'public') return reply.code(403).send({ error: 'This server is invite only.' });
    if (tooMany(`signup:${req.ip}`)) return reply.code(429).send({ error: 'Too many tries. Wait a little and try again.' });
    const { username, displayName, password, email, language } = req.body || {};
    if (!validUsername(username)) return reply.code(400).send({ error: 'Pick a username of 2–32 letters, numbers, dots or dashes.' });
    if (!validPassword(password)) return reply.code(400).send({ error: 'The password must be at least 8 characters.' });
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return reply.code(400).send({ error: 'That username is taken.' });
    const status = s.approval ? 'pending' : 'active';
    const id = db.prepare(`INSERT INTO users (username, display_name, email, password_hash, status, avatar_color, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(username, (displayName || username).slice(0, 60), email || null, await hashSecret(password), status, pickColor(), language || s.language, now()).lastInsertRowid;
    emit('user.created', { id, username, status });
    if (status === 'pending') return { ok: true, pending: true };
    setSessionCookie(reply, createSession(id));
    return { ok: true };
  });

  app.get('/api/invites/:code', async (req, reply) => {
    const inv = db.prepare('SELECT i.*, u.display_name AS by_name FROM invites i LEFT JOIN users u ON u.id = i.created_by WHERE code = ?').get(req.params.code.toUpperCase());
    if (!inv || (inv.expires_at && inv.expires_at < now()) || inv.uses_left === 0) return reply.code(404).send({ error: 'This invite does not work any more. Ask for a new one.' });
    return { code: inv.code, by: inv.by_name, expiresAt: inv.expires_at, once: inv.uses_left === 1, serverName: server().name };
  });

  app.post('/api/invites/:code/accept', async (req, reply) => {
    const code = req.params.code.toUpperCase();
    if (tooMany(`invite:${req.ip}`)) return reply.code(429).send({ error: 'Too many tries. Wait a little and try again.' });
    const inv = db.prepare('SELECT * FROM invites WHERE code = ?').get(code);
    if (!inv || (inv.expires_at && inv.expires_at < now()) || inv.uses_left === 0) return reply.code(404).send({ error: 'This invite does not work any more. Ask for a new one.' });
    const { username, displayName, password } = req.body || {};
    if (!validUsername(username)) return reply.code(400).send({ error: 'Pick a username of 2–32 letters, numbers, dots or dashes.' });
    if (!validPassword(password)) return reply.code(400).send({ error: 'The password must be at least 8 characters.' });
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return reply.code(400).send({ error: 'That username is taken.' });
    const hash = await hashSecret(password);
    const id = db.transaction(() => {
      if (inv.uses_left !== null) db.prepare('UPDATE invites SET uses_left = uses_left - 1 WHERE code = ?').run(code);
      return db.prepare(`INSERT INTO users (username, display_name, password_hash, role, avatar_color, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(username, (displayName || username).slice(0, 60), hash, inv.role === 'admin' ? 'admin' : 'reader', pickColor(), server().language, now()).lastInsertRowid;
    })();
    emit('user.created', { id, username, status: 'active', invite: code });
    emit('invite.used', { code, userId: id });
    setSessionCookie(reply, createSession(id));
    return { ok: true };
  });

  app.get('/api/profiles', async () => {
    const s = server();
    if (s.mode !== 'private' || s.profilePicker === false) return { enabled: false, profiles: [] };
    // accounts, and profiles that open with their own PIN (a profile without a PIN opens only from its account)
    const rows = db.prepare("SELECT * FROM users WHERE status = 'active' AND (parent_id IS NULL OR pin_hash IS NOT NULL) ORDER BY is_child, id").all();
    return { enabled: true, profiles: rows.map((u) => ({ username: u.username, displayName: u.display_name, avatarColor: u.avatar_color, isChild: !!u.is_child, lastRead: lastRead(u.id) })) };
  });

  app.post('/api/login', async (req, reply) => {
    const { username, password, pin, remember = true } = req.body || {};
    if (tooMany(`login:${req.ip}:${String(username).toLowerCase()}`)) return reply.code(429).send({ error: 'Too many tries. Wait 15 minutes and try again.' });
    const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username || '');
    // an account logs in with its password; a profile of an account with its PIN
    const byPin = u && !u.password_hash;
    const ok = u && (byPin ? !!u.pin_hash && await verifySecret(u.pin_hash, String(pin || password || '')) : await verifySecret(u.password_hash, String(password || '')));
    if (!ok) return reply.code(401).send({ error: byPin ? (u.pin_hash ? 'That PIN is not right.' : 'Log in with the account this profile belongs to.') : 'Wrong username or password.' });
    if (u.status === 'pending') return reply.code(403).send({ error: 'An admin has not approved your account yet.' });
    if (u.status !== 'active') return reply.code(403).send({ error: 'This account is turned off.' });
    // an account with more profiles asks who is reading
    const choose = !u.parent_id && profilesOf(u.id).length > 1;
    const session = createSession(u.id, { choose });
    // the apps keep the session themselves and send it as a bearer token
    if (req.body?.token) return { ok: true, token: session, account: publicUser(u), profiles: profilesOf(accountOf(u)).map((p) => ({ id: p.id, displayName: p.display_name, avatarColor: p.avatar_color, isChild: !!p.is_child, hasPin: !!p.pin_hash })) };
    setSessionCookie(reply, session, remember);
    return { ok: true, chooseProfile: choose };
  });

  app.post('/api/logout', async (req, reply) => {
    const t = req.cookies?.[COOKIE];
    if (t) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(t));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/logout-everywhere', { preHandler: requireUser }, async (req, reply) => {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---------- my account ----------
  app.put('/api/me', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const { displayName, language, email, avatarColor } = req.body || {};
    db.prepare('UPDATE users SET display_name = COALESCE(?, display_name), language = COALESCE(?, language), email = COALESCE(?, email), avatar_color = COALESCE(?, avatar_color) WHERE id = ?')
      .run(displayName?.slice(0, 60) || null, language || null, email ?? null, COLORS.includes(avatarColor) ? avatarColor : null, req.user.id);
    return { ok: true };
  });

  app.post('/api/me/password', { preHandler: requireUser }, async (req, reply) => {
    const { current, next } = req.body || {};
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    if (!(await verifySecret(req.user.password_hash, current || ''))) return reply.code(400).send({ error: 'The current password is not right.' });
    if (!validPassword(next)) return reply.code(400).send({ error: 'The new password must be at least 8 characters.' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashSecret(next), req.user.id);
    return { ok: true };
  });

  app.get('/api/me/settings', { preHandler: requireUser }, async (req) => {
    return json(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(req.user.id)?.json || '{}', {});
  });
  app.put('/api/me/settings', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const cur = json(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(req.user.id)?.json || '{}', {});
    const next = { ...cur, ...(req.body || {}) };
    db.prepare('INSERT INTO user_settings (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(req.user.id, JSON.stringify(next), now());
    return next;
  });

  // ---------- profiles of an account (adults and kids) ----------
  const acct = (req) => req.user.session_account || accountOf(req.user);
  const profileOut = (u, me) => ({
    ...publicUser(u), lastRead: lastRead(u.id), current: u.id === me.id,
    settings: json(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(u.id)?.json || '{}', {}),
    bookmarks: db.prepare('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ?').get(u.id).n,
    groups: db.prepare('SELECT g.id, g.name FROM user_groups ug JOIN groups g ON g.id = ug.group_id WHERE ug.user_id = ?').all(u.id),
  });
  // a profile someone may change: in the same account, not the account itself, and the one asking is not a kid
  const myProfile = (req, reply) => {
    const c = db.prepare('SELECT * FROM users WHERE id = ?').get(+req.params.id);
    const same = c && c.parent_id && c.parent_id === acct(req);
    if (!c || ((!same || req.user.is_child) && req.user.role !== 'admin') || !c.parent_id) { reply.code(404).send({ error: 'Profile not found.' }); return null; }
    return c;
  };

  // everyone in my account: who is reading?
  app.get('/api/account/profiles', { preHandler: requireUser }, async (req) => profilesOf(acct(req)).map((u) => ({
    id: u.id, displayName: u.display_name, avatarColor: u.avatar_color, isChild: !!u.is_child, hasPin: !!u.pin_hash, isAccount: !u.parent_id,
    lastRead: lastRead(u.id), current: u.id === req.user.id, managedBy: u.managed_by || null,
  })));

  // open another profile of my account (its PIN when it has one)
  app.post('/api/account/switch', { preHandler: requireUser }, async (req, reply) => {
    const { id, pin } = req.body || {};
    const target = profilesOf(acct(req)).find((u) => u.id === +id);
    if (!target) return reply.code(404).send({ error: 'Profile not found.' });
    if (target.pin_hash && target.id !== req.user.id) {
      if (tooMany(`pin:${req.ip}:${target.id}`)) return reply.code(429).send({ error: 'Too many tries. Wait 15 minutes and try again.' });
      if (!(await verifySecret(target.pin_hash, String(pin || '')))) return reply.code(401).send({ error: 'That PIN is not right.' });
    }
    db.prepare('UPDATE sessions SET user_id = ?, choose = 0 WHERE token_hash = ?').run(target.id, req.user.session_hash);
    return { ok: true };
  });

  // a session of its own for one profile of my account (the apps keep one per linked profile)
  app.post('/api/account/profile-token', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const { id, pin } = req.body || {};
    const target = profilesOf(acct(req)).find((u) => u.id === +id);
    if (!target) return reply.code(404).send({ error: 'Profile not found.' });
    if (target.pin_hash && target.id !== req.user.id && !(await verifySecret(target.pin_hash, String(pin || ''))) && req.user.parent_id) return reply.code(401).send({ error: 'That PIN is not right.' });
    return { token: createSession(target.id), profile: publicUser(target) };
  });

  app.get('/api/family', { preHandler: requireUser }, async (req) => profilesOf(acct(req)).filter((u) => u.parent_id).map((u) => profileOut(u, req.user)));

  app.post('/api/family', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'Children cannot add profiles.' });
    const { name, pin, groupId, kid = true, color, managedBy } = req.body || {};
    if (!name?.trim()) return reply.code(400).send({ error: 'Give the profile a name.' });
    if (pin != null && pin !== '' && !/^\d{4}$/.test(String(pin))) return reply.code(400).send({ error: 'The PIN must be 4 digits.' });
    const account = acct(req);
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20) || 'profile';
    let username = base; let i = 1;
    while (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) username = `${base}${++i}`;
    const family = profilesOf(account);
    const manager = kid ? (family.find((u) => u.id === +managedBy && !u.is_child)?.id || req.user.id) : null;
    // on a device (the apps) grown-ups look after it, so they can download Bibles and change settings
    const id = db.prepare(`INSERT INTO users (username, display_name, pin_hash, role, is_child, parent_id, managed_by, avatar_color, language, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(username, name.trim().slice(0, 40), pin ? await hashSecret(String(pin)) : null, APP && !kid ? 'admin' : 'reader', kid ? 1 : 0, account, manager,
      COLORS.includes(color) ? color : pickColor(), req.user.language, now()).lastInsertRowid;
    if (kid) {
      const kids = groupId ? db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId) : db.prepare("SELECT id FROM groups WHERE ai_style = 'kids' ORDER BY id LIMIT 1").get();
      if (kids) db.prepare('INSERT OR IGNORE INTO user_groups (user_id, group_id) VALUES (?, ?)').run(id, kids.id);
    } else {
      // a grown-up profile starts with the account's groups; an admin can change them per profile
      db.prepare('INSERT OR IGNORE INTO user_groups (user_id, group_id) SELECT ?, group_id FROM user_groups WHERE user_id = ?').run(id, account);
    }
    emit('user.created', { id, username, child: !!kid, accountId: account });
    return { ok: true, id, username };
  });

  app.put('/api/family/:id', { preHandler: requireUser }, async (req, reply) => {
    const c = myProfile(req, reply); if (!c) return;
    const { name, pin, settings, color, kid, managedBy } = req.body || {};
    if (name) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name.slice(0, 40), c.id);
    if (color && COLORS.includes(color)) db.prepare('UPDATE users SET avatar_color = ? WHERE id = ?').run(color, c.id);
    if (pin === null || pin === '') db.prepare('UPDATE users SET pin_hash = NULL WHERE id = ?').run(c.id);
    else if (pin !== undefined) {
      if (!/^\d{4}$/.test(String(pin))) return reply.code(400).send({ error: 'The PIN must be 4 digits.' });
      db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(await hashSecret(String(pin)), c.id);
    }
    if (kid !== undefined) db.prepare('UPDATE users SET is_child = ?, managed_by = CASE WHEN ? THEN COALESCE(managed_by, ?) ELSE NULL END WHERE id = ?').run(kid ? 1 : 0, kid ? 1 : 0, req.user.id, c.id);
    if (managedBy !== undefined) {
      const m = profilesOf(acct(req)).find((u) => u.id === +managedBy && !u.is_child);
      if (m) db.prepare('UPDATE users SET managed_by = ? WHERE id = ?').run(m.id, c.id);
    }
    if (settings) {
      const cur = json(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(c.id)?.json || '{}', {});
      db.prepare('INSERT INTO user_settings (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(c.id, JSON.stringify({ ...cur, ...settings }), now());
    }
    return { ok: true };
  });

  app.delete('/api/family/:id', { preHandler: requireUser }, async (req, reply) => {
    const c = myProfile(req, reply); if (!c) return;
    db.prepare('DELETE FROM users WHERE id = ?').run(c.id);
    return { ok: true };
  });

  // a PIN on my own profile (also on the account itself): asked when someone opens it from "Who's reading?"
  app.put('/api/me/pin', { preHandler: requireUser }, async (req, reply) => {
    if (req.user.is_child) return reply.code(403).send({ error: 'A parent manages this profile.' });
    const { pin } = req.body || {};
    if (pin === null || pin === '') { db.prepare('UPDATE users SET pin_hash = NULL WHERE id = ?').run(req.user.id); return { ok: true }; }
    if (!/^\d{4}$/.test(String(pin))) return reply.code(400).send({ error: 'The PIN must be 4 digits.' });
    db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(await hashSecret(String(pin)), req.user.id);
    return { ok: true };
  });

  // ---------- invites (admin) ----------
  app.post('/api/admin/invites', { preHandler: requireAdmin }, async (req) => {
    const { role = 'reader', once = true, days = 7 } = req.body || {};
    const code = `${randomToken(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4)}-${randomToken(6).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4)}`;
    db.prepare('INSERT INTO invites (code, role, uses_left, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(code, role === 'admin' ? 'admin' : 'reader', once ? 1 : null, days ? now() + days * 86400e3 : null, req.user.id, now());
    return { code };
  });
  app.get('/api/admin/invites', { preHandler: requireAdmin }, async () => {
    return db.prepare('SELECT * FROM invites WHERE (expires_at IS NULL OR expires_at > ?) AND (uses_left IS NULL OR uses_left > 0) ORDER BY created_at DESC').all(now())
      .map((i) => ({ code: i.code, role: i.role, once: i.uses_left === 1, expiresAt: i.expires_at }));
  });
  app.delete('/api/admin/invites/:code', { preHandler: requireAdmin }, async (req) => {
    db.prepare('DELETE FROM invites WHERE code = ?').run(req.params.code);
    return { ok: true };
  });
  app.get('/api/admin/invites/:code/qr', { preHandler: requireAdmin }, async (req, reply) => {
    const url = `${req.query.base || ''}/join/${encodeURIComponent(req.params.code)}`;
    reply.type('image/svg+xml');
    return QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#2B2622', light: '#FFFCF6' } });
  });
}
