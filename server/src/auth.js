import crypto from 'node:crypto';
import { db, now, json } from './db.js';

const SESSION_DAYS = 60;
export const COOKIE = 'ohb_session';

// Passwords and PINs: argon2id on servers; scrypt (built into Node) inside the apps, where native modules can't be built.
// Both kinds of stored hash are checked, so data can move between them.
let argon2 = null;
try { if (process.env.OHB_HASH !== 'scrypt') argon2 = (await import('argon2')).default; } catch {}
const scrypt = (s, salt) => new Promise((res, rej) => crypto.scrypt(String(s), salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
export const hashSecret = async (s) => {
  if (argon2) return argon2.hash(s, { type: argon2.argon2id });
  const salt = crypto.randomBytes(16);
  return `scrypt$16384$8$1$${salt.toString('base64')}$${(await scrypt(s, salt)).toString('base64')}`;
};
export const verifySecret = async (hash, s) => {
  if (!hash) return false;
  try {
    if (hash.startsWith('scrypt$')) {
      const [, , , , salt, key] = hash.split('$');
      return crypto.timingSafeEqual(await scrypt(s, Buffer.from(salt, 'base64')), Buffer.from(key, 'base64'));
    }
    return argon2 ? await argon2.verify(hash, s) : false;
  } catch { return false; }
};
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** the account a profile belongs to (an account is its own first profile) */
export const accountOf = (u) => (u ? u.parent_id || u.id : null);
export function profilesOf(accountId) {
  return db.prepare("SELECT * FROM users WHERE (id = ? OR parent_id = ?) AND status = 'active' ORDER BY (id != ?), is_child, id").all(accountId, accountId, accountId);
}

export function createSession(userId, { choose = false } = {}) {
  const token = randomToken();
  const u = db.prepare('SELECT id, parent_id FROM users WHERE id = ?').get(userId);
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, account_id, choose) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sha256(token), userId, now(), now() + SESSION_DAYS * 86400e3, accountOf(u), choose ? 1 : 0);
  return token;
}

export function setSessionCookie(reply, token, remember = true) {
  reply.setCookie(COOKIE, token, {
    path: '/', httpOnly: true, sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    ...(remember ? { maxAge: SESSION_DAYS * 86400 } : {}),
  });
}

export function userFromRequest(req) {
  // the browser sends its session as a cookie; the apps send it as a bearer token
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers?.authorization || '')?.[1];
  const token = req.cookies?.[COOKIE] || bearer;
  if (!token) return null;
  const row = db.prepare(`SELECT u.*, s.account_id AS session_account, s.choose AS session_choose, s.token_hash AS session_hash FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), now());
  if (!row || row.status !== 'active') return null;
  if (!row.last_active || now() - row.last_active > 60e3) {
    db.prepare('UPDATE users SET last_active = ? WHERE id = ?').run(now(), row.id);
  }
  return row;
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, username: u.username, displayName: u.display_name, email: u.email || '',
    role: u.role, status: u.status, isChild: !!u.is_child, parentId: u.parent_id,
    avatarColor: u.avatar_color, language: u.language, hasPin: !!u.pin_hash,
    accountId: u.parent_id || u.id, isAccount: !u.parent_id, managedBy: u.managed_by || null,
  };
}

// ---- groups, limits and features ----
export const DEFAULT_LIMITS = { aiQuestionsPerDay: 20, voiceMinutesPerDay: 30, uploadMb: 50 };
export const DEFAULT_FEATURES = { readAloud: true, aiRewrite: true, pdfUpload: true, aiHelper: true };

export function userGroups(userId) {
  return db.prepare(`SELECT g.* FROM groups g WHERE g.builtin = 1 AND g.name = 'Everyone'
    UNION SELECT g.* FROM groups g JOIN user_groups ug ON ug.group_id = g.id WHERE ug.user_id = ?`).all(userId);
}

/** Effective permissions: the most generous limit across the user's groups,
 *  but a "restricting" group (curated_only / kids AI style) applies its features and AI style. */
export function effective(user) {
  const groups = userGroups(user.id);
  const limits = { ...DEFAULT_LIMITS };
  let features = { ...DEFAULT_FEATURES };
  let aiStyle = 'normal';
  let curated = null;
  let priority = 0;
  const restricting = groups.filter((g) => g.curated_only || g.ai_style === 'kids');
  for (const g of groups) {
    const l = json(g.limits, {});
    for (const k of Object.keys(DEFAULT_LIMITS)) if (typeof l[k] === 'number') limits[k] = Math.max(limits[k], l[k]);
    priority = Math.max(priority, g.priority || 0);
  }
  for (const g of groups) {
    if (g.builtin) continue;
    const f = json(g.features, {});
    if (!restricting.length || restricting.includes(g)) features = { ...features, ...f };
  }
  if (restricting.length) {
    const g = restricting[0];
    const l = json(g.limits, {});
    for (const k of Object.keys(DEFAULT_LIMITS)) if (typeof l[k] === 'number') limits[k] = l[k];
    aiStyle = g.ai_style;
    if (g.curated_only) curated = restricting.filter((x) => x.curated_only).map((x) => x.id);
  } else {
    const off = groups.find((g) => g.ai_style === 'off');
    if (off) aiStyle = 'off';
  }
  if (aiStyle === 'off') features.aiHelper = false;
  if (user.is_child) {
    const us = json(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(user.id)?.json || '{}', {});
    if (us.aiOff) features.aiHelper = false;
  }
  const ai = json(db.prepare("SELECT value FROM settings WHERE key = 'ai'").get()?.value || '{}', {});
  if (ai.explain === false) features.aiHelper = false;
  if (ai.rewrite === false) features.aiRewrite = false;
  if (user.role === 'admin') {
    for (const k of Object.keys(limits)) limits[k] = Infinity;
    if (!restricting.length) features = { ...DEFAULT_FEATURES };
  }
  return { groups: groups.map((g) => ({ id: g.id, name: g.name })), limits, features, aiStyle, curated, priority };
}

const today = () => new Date().toISOString().slice(0, 10);
export function usageToday(userId) {
  return db.prepare('SELECT * FROM usage WHERE user_id = ? AND day = ?').get(userId, today()) || { ai_questions: 0, voice_seconds: 0 };
}
export function addUsage(userId, field, amount) {
  db.prepare(`INSERT INTO usage (user_id, day, ${field}) VALUES (?, ?, ?)
    ON CONFLICT(user_id, day) DO UPDATE SET ${field} = ${field} + excluded.${field}`).run(userId, today(), amount);
}

// ---- fastify hooks ----
export function requireUser(req, reply, done) {
  if (!req.user) { reply.code(401).send({ error: 'Please log in.' }); return; }
  done();
}
export function requireAdmin(req, reply, done) {
  if (!req.user) { reply.code(401).send({ error: 'Please log in.' }); return; }
  if (req.user.role !== 'admin') { reply.code(403).send({ error: 'Only admins can do this.' }); return; }
  done();
}
