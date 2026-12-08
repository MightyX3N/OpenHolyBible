import { db, now, getSetting, setSetting, json } from '../db.js';
import { requireAdmin, publicUser, randomToken, sha256, effective } from '../auth.js';
import { catalogue, importTranslation, getTranslation, describe, rules, apiBibleList, apiBibleEnable } from '../services/translations.js';
import { aiConfig, listModels, testConnection } from '../services/ai.js';
import * as audio from '../services/audio.js';
import { EVENTS, emit, deliver } from '../services/webhooks.js';
import { server } from './accounts.js';

export const SCOPES = ['users:read', 'users:write', 'groups:assign', 'invites:create', 'progress:read', 'limits:read'];

export default async function admin(app) {
  app.addHook('preHandler', requireAdmin);

  // ---------- server ----------
  app.get('/api/admin/server', async () => server());
  app.put('/api/admin/server', async (req) => {
    const s = server(); const b = req.body || {};
    const next = { ...s, ...('mode' in b ? { mode: b.mode === 'public' ? 'public' : 'private' } : {}), ...('approval' in b ? { approval: !!b.approval } : {}),
      ...('name' in b ? { name: String(b.name).slice(0, 60) } : {}), ...('language' in b ? { language: b.language } : {}),
      ...('profilePicker' in b ? { profilePicker: !!b.profilePicker } : {}), ...('uploads' in b ? { uploads: { ...s.uploads, ...b.uploads } } : {}) };
    setSetting('server', next);
    return next;
  });

  // ---------- users ----------
  app.get('/api/admin/users', async () => {
    return db.prepare('SELECT * FROM users ORDER BY status DESC, id').all().map((u) => {
      const p = db.prepare('SELECT p.chapter, b.name AS book, t.short_name AS tr FROM progress p LEFT JOIN books b ON b.translation_id = p.translation_id AND b.book_id = p.book_id LEFT JOIN translations t ON t.id = p.translation_id WHERE p.user_id = ?').get(u.id);
      return { ...publicUser(u), lastActive: u.last_active, reading: p?.book ? `${p.book} ${p.chapter} · ${p.tr}` : null,
        accountName: u.parent_id ? db.prepare('SELECT display_name FROM users WHERE id = ?').get(u.parent_id)?.display_name || null : null,
        groups: db.prepare('SELECT g.id, g.name FROM user_groups ug JOIN groups g ON g.id = ug.group_id WHERE ug.user_id = ?').all(u.id) };
    });
  });
  app.put('/api/admin/users/:id', async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(+req.params.id);
    if (!u) return reply.code(404).send({ error: 'User not found.' });
    const { role, status, groups } = req.body || {};
    if (role && u.id === req.user.id && role !== 'admin') return reply.code(400).send({ error: 'You cannot remove your own admin role.' });
    if (role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role === 'admin' ? 'admin' : 'reader', u.id);
    if (status) {
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(['active', 'disabled'].includes(status) ? status : 'active', u.id);
      if (u.status === 'pending' && status === 'active') emit('user.approved', { id: u.id, username: u.username });
    }
    if (Array.isArray(groups)) setUserGroups(u.id, groups);
    return { ok: true };
  });
  app.delete('/api/admin/users/:id', async (req, reply) => {
    if (+req.params.id === req.user.id) return reply.code(400).send({ error: 'You cannot delete yourself.' });
    db.prepare('DELETE FROM users WHERE id = ?').run(+req.params.id);
    return { ok: true };
  });

  // ---------- translations ----------
  app.get('/api/admin/catalogue', async () => {
    const installed = new Set(db.prepare("SELECT source_id FROM translations WHERE source = 'helloao'").all().map((r) => r.source_id));
    return (await catalogue()).map((t) => ({ ...t, installed: installed.has(t.sourceId) }));
  });
  app.post('/api/admin/translations', async (req) => {
    importTranslation(req.body.sourceId).catch(() => {});
    return { ok: true };
  });
  app.delete('/api/admin/translations/:id', async (req) => {
    db.prepare('DELETE FROM translations WHERE id = ?').run(req.params.id);
    return { ok: true };
  });
  app.get('/api/admin/sources', async () => ({ helloao: getSetting('sources', { helloao: true }).helloao !== false, apiBible: { hasKey: !!getSetting('apiBible', {}).key, keyEnd: (getSetting('apiBible', {}).key || '').slice(-4) },
    apiTranslations: db.prepare("SELECT id, name FROM translations WHERE source = 'apibible'").all() }));
  app.put('/api/admin/api-bible', async (req, reply) => {
    const key = String(req.body?.key || '').trim();
    if (!key) { setSetting('apiBible', {}); return { ok: true }; }
    setSetting('apiBible', { key });
    try { const list = await apiBibleList(); return { ok: true, bibles: list.length }; } catch (e) { return reply.code(400).send({ error: e.message }); }
  });
  app.get('/api/admin/api-bible/bibles', async (req, reply) => { try { return await apiBibleList(); } catch (e) { return reply.code(400).send({ error: e.message }); } });
  app.post('/api/admin/api-bible/enable', async (req, reply) => { try { return { id: await apiBibleEnable(req.body) }; } catch (e) { return reply.code(400).send({ error: e.message }); } });

  // ---------- AI ----------
  app.get('/api/admin/ai', async () => { const c = aiConfig(); return { ...c, apiKey: c.apiKey ? `••••${c.apiKey.slice(-4)}` : '' }; });
  app.put('/api/admin/ai', async (req) => {
    const cur = aiConfig(); const b = req.body || {};
    const next = { ...cur, ...b, apiKey: b.apiKey && !b.apiKey.startsWith('••••') ? b.apiKey : cur.apiKey };
    setSetting('ai', next);
    return { ok: true };
  });
  app.post('/api/admin/ai/models', async (req, reply) => {
    const cur = aiConfig(); const b = { ...cur, ...req.body, apiKey: req.body.apiKey && !req.body.apiKey.startsWith('••••') ? req.body.apiKey : cur.apiKey };
    try { return { models: await listModels(b) }; } catch (e) { return reply.code(400).send({ error: e.message }); }
  });
  app.post('/api/admin/ai/test', async (req, reply) => {
    const cur = aiConfig(); const b = { ...cur, ...req.body, apiKey: req.body.apiKey && !req.body.apiKey.startsWith('••••') ? req.body.apiKey : cur.apiKey };
    try { return { answer: await testConnection(b) }; } catch (e) { return reply.code(400).send({ error: e.message }); }
  });

  // ---------- read aloud ----------
  app.get('/api/admin/audio', async () => {
    const cfg = audio.audioConfig();
    let voices = []; let engineError = null;
    if (cfg.engine === 'kokoro') { try { voices = await audio.kokoroVoices(true); } catch (e) { engineError = e.message; } }
    const langs = {};
    for (const v of voices) (langs[v.lang] ||= []).push(v);
    const installedLangs = db.prepare("SELECT DISTINCT language FROM translations WHERE status = 'ready' AND source != 'apibible'").all().map((r) => r.language);
    const recs = [];
    for (const r of audio.allRecordings()) {
      const t = r.custom ? db.prepare('SELECT id, name, short_name FROM translations WHERE id = ?').get(r.translationId) : db.prepare("SELECT id, name, short_name FROM translations WHERE source = 'helloao' AND source_id = ?").get(r.source);
      const st = audio.recordingStats(r);
      recs.push({ id: r.id, name: r.name, kind: r.kind, custom: !!r.custom, translation: t ? { id: t.id, name: t.name, shortName: t.short_name } : { name: r.source }, installed: !!t,
        chapters: st.chapters, bytes: st.bytes, download: audio.recordingDownloadState(r) });
    }
    const jobs = db.prepare('SELECT j.*, t.short_name FROM audio_jobs j LEFT JOIN translations t ON t.id = j.translation_id ORDER BY j.id DESC LIMIT 20').all()
      .map((j) => ({ ...j, scope: json(j.scope, {}), current: json(j.current, null) }));
    return { config: cfg, voices, languages: langs, installedLangs, engineError, recordings: recs, cache: audio.cacheStats(), suggestedMaxGb: audio.suggestedMaxGb(), queue: audio.queueInfo(), jobs };
  });
  app.put('/api/admin/audio', async (req) => {
    const b = req.body || {};
    const patch = {};
    for (const k of ['engine', 'url', 'maxJobs', 'cacheEnabled', 'maxGb', 'deleteAfterDays']) if (k in b) patch[k] = b[k];
    audio.saveAudioConfig(patch);
    audio.enforceLimits();
    return { ok: true };
  });
  app.post('/api/admin/audio/test', async (req, reply) => {
    try {
      const cfg = audio.audioConfig();
      const vs = await audio.kokoroVoices(true);
      if (!vs.length) throw new Error('The voice engine has no voices.');
      const res = await fetch(`${cfg.url.replace(/\/+$/, '')}/v1/audio/speech`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(120000),
        body: JSON.stringify({ model: 'kokoro', input: 'In the beginning was the Word.', voice: req.body?.voice || vs[0].id, response_format: 'mp3' }) });
      if (!res.ok) throw new Error(`Voice engine answered ${res.status}`);
      reply.type('audio/mpeg');
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { return reply.code(400).send({ error: e.message }); }
  });
  app.post('/api/admin/audio/clear', async (req) => { audio.clearCache({ includeKept: !!req.body?.includeKept }); return { ok: true }; });
  app.post('/api/admin/recordings/custom', async (req, reply) => {
    const parts = req.parts({ limits: { fileSize: 200 * 1024 * 1024, files: 200 } });
    const fields = {}; const files = [];
    for await (const part of parts) {
      if (part.type === 'file') files.push({ name: part.filename, buf: await part.toBuffer() });
      else fields[part.fieldname] = part.value;
    }
    const t = getTranslation(fields.translationId);
    if (!t || !fields.book || !files.length) return reply.code(400).send({ error: 'Pick a translation, a book and the MP3 files.' });
    const list = getSetting('customRecordings', []);
    const name = String(fields.name || 'My recording').slice(0, 60);
    let rec = list.find((c) => c.translationId === t.id && c.name === name);
    if (!rec) { rec = { id: `custom-${Date.now().toString(36)}`, translationId: t.id, name, kind: 'human', ownerId: req.user.id }; list.push(rec); setSetting('customRecordings', list); }
    let saved = 0; const skipped = [];
    for (const f of files) {
      const m = f.name.match(/(\d{1,3})\.mp3$/i);
      if (!m) { skipped.push(f.name); continue; }
      audio.saveCustomChapter({ ...rec, custom: true }, fields.book, +m[1], f.buf); saved++;
    }
    return { ok: true, saved, skipped };
  });
  app.post('/api/admin/recordings/:id/download', async (req, reply) => {
    const r = audio.RECORDINGS.find((x) => x.id === req.params.id); if (!r) return reply.code(404).send({ error: 'Unknown recording.' });
    audio.downloadRecording(r); return { ok: true };
  });
  app.delete('/api/admin/recordings/:id', async (req, reply) => {
    const r = audio.allRecordings().find((x) => x.id === req.params.id); if (!r) return reply.code(404).send({ error: 'Unknown recording.' });
    audio.removeRecording(r); return { ok: true };
  });
  app.post('/api/admin/audio/estimate', async (req) => audio.estimateJob(req.body.translationId, req.body.scope || { type: 'bible' }));
  app.post('/api/admin/audio/jobs', async (req, reply) => {
    const { translationId, voice, scope, keep = true } = req.body || {};
    const t = getTranslation(translationId);
    if (!t || !rules(t).aiVoice) return reply.code(400).send({ error: 'This translation cannot use the AI voice.' });
    const id = db.prepare('INSERT INTO audio_jobs (translation_id, voice, scope, keep, created_at) VALUES (?, ?, ?, ?, ?)').run(translationId, voice, JSON.stringify(scope || { type: 'bible' }), keep ? 1 : 0, now()).lastInsertRowid;
    audio.startJob(id);
    return { id };
  });
  app.put('/api/admin/audio/jobs/:id', async (req) => {
    const { action } = req.body || {};
    const id = +req.params.id;
    if (action === 'pause') db.prepare("UPDATE audio_jobs SET status = 'paused' WHERE id = ? AND status = 'running'").run(id);
    if (action === 'resume') { db.prepare("UPDATE audio_jobs SET status = 'running' WHERE id = ? AND status = 'paused'").run(id); audio.startJob(id); }
    if (action === 'cancel') db.prepare("UPDATE audio_jobs SET status = 'cancelled' WHERE id = ?").run(id);
    if (action === 'stopKeeping') audio.stopKeeping(id);
    if (action === 'remove') db.prepare("DELETE FROM audio_jobs WHERE id = ? AND status IN ('done', 'cancelled', 'error')").run(id);
    return { ok: true };
  });

  // ---------- groups ----------
  app.get('/api/admin/groups', async () => {
    return db.prepare('SELECT * FROM groups ORDER BY builtin DESC, id').all().map((g) => ({
      id: g.id, name: g.name, description: g.description, builtin: !!g.builtin, buyable: !!g.buyable, curatedOnly: !!g.curated_only, aiStyle: g.ai_style,
      limits: json(g.limits, {}), features: json(g.features, {}), accessLink: g.access_link, priority: g.priority,
      members: db.prepare('SELECT COUNT(*) AS n FROM user_groups WHERE group_id = ?').get(g.id).n,
      books: db.prepare('SELECT t.* FROM translation_groups tg JOIN translations t ON t.id = tg.translation_id WHERE tg.group_id = ?').all(g.id).map(describe),
    }));
  });
  app.post('/api/admin/groups', async (req, reply) => {
    const name = String(req.body?.name || '').trim().slice(0, 40);
    if (!name) return reply.code(400).send({ error: 'Give the group a name.' });
    try { return { id: db.prepare('INSERT INTO groups (name, description) VALUES (?, ?)').run(name, String(req.body?.description || '').slice(0, 200)).lastInsertRowid }; }
    catch { return reply.code(400).send({ error: 'A group with that name already exists.' }); }
  });
  app.put('/api/admin/groups/:id', async (req, reply) => {
    const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(+req.params.id);
    if (!g) return reply.code(404).send({ error: 'Group not found.' });
    const b = req.body || {};
    if (b.buyable && !g.builtin) {
      const bad = db.prepare('SELECT t.* FROM translation_groups tg JOIN translations t ON t.id = tg.translation_id WHERE tg.group_id = ?').all(g.id).filter((t) => !rules(t).lockToBuyable);
      if (bad.length) return reply.code(400).send({ error: `This group has books whose licence forbids commercial use (${bad.map((t) => t.short_name).join(', ')}). Remove them first.` });
    }
    db.prepare(`UPDATE groups SET name = ?, description = ?, buyable = ?, curated_only = ?, ai_style = ?, limits = ?, features = ?, access_link = ?, priority = ? WHERE id = ?`).run(
      g.builtin ? g.name : String(b.name ?? g.name).slice(0, 40), String(b.description ?? g.description).slice(0, 200),
      g.builtin ? 0 : (b.buyable ?? g.buyable) ? 1 : 0, g.builtin ? 0 : (b.curatedOnly ?? g.curated_only) ? 1 : 0,
      ['normal', 'kids', 'off'].includes(b.aiStyle) ? b.aiStyle : g.ai_style,
      JSON.stringify(b.limits ?? json(g.limits, {})), JSON.stringify(b.features ?? json(g.features, {})),
      String(b.accessLink ?? g.access_link).slice(0, 300), +(b.priority ?? g.priority) || 0, g.id);
    return { ok: true };
  });
  app.delete('/api/admin/groups/:id', async (req, reply) => {
    const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(+req.params.id);
    if (!g || g.builtin) return reply.code(400).send({ error: 'This group cannot be deleted.' });
    db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
    return { ok: true };
  });
  app.post('/api/admin/groups/:id/books', async (req, reply) => {
    const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(+req.params.id);
    const t = getTranslation(req.body?.translationId);
    if (!g || !t) return reply.code(404).send({ error: 'Not found.' });
    if (g.builtin) return reply.code(400).send({ error: 'Books cannot be locked to the Everyone group.' });
    if (g.buyable && !rules(t).lockToBuyable) {
      return reply.code(400).send({ error: t.source === 'upload' ? 'Confirm that you hold the rights to this upload before locking it to a group that can be bought.' : `Can't be locked here: its licence (${json(t.license, {}).label}) forbids commercial use, and this group can be bought.` });
    }
    db.prepare('INSERT OR IGNORE INTO translation_groups (translation_id, group_id) VALUES (?, ?)').run(t.id, g.id);
    return { ok: true };
  });
  app.delete('/api/admin/groups/:id/books/:tid', async (req) => {
    db.prepare('DELETE FROM translation_groups WHERE group_id = ? AND translation_id = ?').run(+req.params.id, req.params.tid);
    return { ok: true };
  });

  // ---------- API keys & webhooks ----------
  app.get('/api/admin/api-keys', async () => db.prepare('SELECT id, name, prefix, scopes, created_at, last_used FROM api_keys ORDER BY id').all().map((k) => ({ ...k, scopes: json(k.scopes, []) })));
  app.post('/api/admin/api-keys', async (req, reply) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    const scopes = (req.body?.scopes || []).filter((s) => SCOPES.includes(s));
    if (!name || !scopes.length) return reply.code(400).send({ error: 'Give the key a name and at least one permission.' });
    const key = `ohb_${randomToken(24)}`;
    db.prepare('INSERT INTO api_keys (name, key_hash, prefix, scopes, created_at) VALUES (?, ?, ?, ?, ?)').run(name, sha256(key), key.slice(0, 8), JSON.stringify(scopes), now());
    return { key };
  });
  app.delete('/api/admin/api-keys/:id', async (req) => { db.prepare('DELETE FROM api_keys WHERE id = ?').run(+req.params.id); return { ok: true }; });

  app.get('/api/admin/webhooks', async () => ({
    events: EVENTS,
    hooks: db.prepare('SELECT * FROM webhooks ORDER BY id').all().map((h) => ({ id: h.id, url: h.url, events: json(h.events, []), active: !!h.active, secretEnd: h.secret.slice(-4) })),
    deliveries: db.prepare('SELECT d.*, w.url FROM webhook_deliveries d JOIN webhooks w ON w.id = d.webhook_id ORDER BY d.id DESC LIMIT 20').all()
      .map((d) => ({ id: d.id, webhookId: d.webhook_id, event: d.event, status: d.status, code: d.response_code, attempts: d.attempts, at: d.created_at, data: json(d.payload, {}).data })),
  }));
  app.post('/api/admin/webhooks', async (req, reply) => {
    const { url, events } = req.body || {};
    if (!/^https?:\/\//.test(url || '')) return reply.code(400).send({ error: 'Enter the full address, starting with https://' });
    const secret = `whsec_${randomToken(24)}`;
    const id = db.prepare('INSERT INTO webhooks (url, events, secret, created_at) VALUES (?, ?, ?, ?)').run(url, JSON.stringify((events || []).filter((e) => EVENTS.includes(e))), secret, now()).lastInsertRowid;
    return { id, secret };
  });
  app.put('/api/admin/webhooks/:id', async (req) => {
    const { url, events, active } = req.body || {};
    const h = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(+req.params.id);
    db.prepare('UPDATE webhooks SET url = ?, events = ?, active = ? WHERE id = ?').run(url || h.url, JSON.stringify(events ? events.filter((e) => EVENTS.includes(e)) : json(h.events, [])), active === undefined ? h.active : active ? 1 : 0, h.id);
    return { ok: true };
  });
  app.delete('/api/admin/webhooks/:id', async (req) => { db.prepare('DELETE FROM webhooks WHERE id = ?').run(+req.params.id); return { ok: true }; });
  app.post('/api/admin/webhooks/:id/test', async (req) => {
    const h = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(+req.params.id);
    const payload = JSON.stringify({ event: 'test', at: new Date().toISOString(), data: { message: 'Test from OpenHolyBible' } });
    const id = db.prepare("INSERT INTO webhook_deliveries (webhook_id, event, payload, next_attempt, created_at) VALUES (?, 'test', ?, ?, ?)").run(h.id, payload, now(), now()).lastInsertRowid;
    await deliver(db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(id));
    return db.prepare('SELECT status, response_code AS code FROM webhook_deliveries WHERE id = ?').get(id);
  });
  app.post('/api/admin/webhook-deliveries/:id/retry', async (req) => {
    db.prepare("UPDATE webhook_deliveries SET status = 'retrying', next_attempt = ?, attempts = 0 WHERE id = ?").run(now(), +req.params.id);
    await deliver(db.prepare('SELECT * FROM webhook_deliveries WHERE id = ?').get(+req.params.id));
    return { ok: true };
  });

  app.get('/api/admin/effective/:id', async (req) => effective(db.prepare('SELECT * FROM users WHERE id = ?').get(+req.params.id)));
}

export function setUserGroups(userId, groupIds) {
  const before = db.prepare('SELECT group_id FROM user_groups WHERE user_id = ?').all(userId).map((r) => r.group_id).sort().join(',');
  db.transaction(() => {
    db.prepare('DELETE FROM user_groups WHERE user_id = ?').run(userId);
    for (const g of groupIds) db.prepare('INSERT OR IGNORE INTO user_groups (user_id, group_id) SELECT ?, id FROM groups WHERE id = ? AND builtin = 0').run(userId, g);
  })();
  const after = db.prepare('SELECT group_id FROM user_groups WHERE user_id = ?').all(userId).map((r) => r.group_id).sort().join(',');
  if (before !== after) emit('group.changed', { userId, groups: after ? after.split(',').map(Number) : [] });
}
