import fs from 'node:fs';
import path from 'node:path';
import { db, now, getSetting, DATA_DIR } from '../db.js';
import { requireUser, effective, usageToday, addUsage } from '../auth.js';
import { listForUser, getTranslation, canRead, booksOf, chapter, describe, rules, saveBooks, chapterDocs } from '../services/translations.js';
import { fromVerses, toVerses } from '../../../shared/content.js';
import { iso6393 } from 'iso-639-3';
import { sniffFile, importFile, ACCEPT } from '../services/importers/index.js';
import { explain, rewrite, aiEnabled, classifyUpload } from '../services/ai.js';
import { recordingsFor, recordingFile, voicesForTranslation, verseAudio, cachedVerse, audioConfig, queueInfo } from '../services/audio.js';
import { extractPages, splitBible, splitDocument, samplesForCheck, parseChapterEdit, SPLIT_VERSION, readPdfBook, readPdfBible, pdfFrontBackText } from '../services/pdf.js';
import { normalizeIsbn, findIsbns, lookupIsbn, fetchCover } from '../services/isbn.js';
import { emit } from '../services/webhooks.js';
import { server } from './accounts.js';

function readable(req, reply, id) {
  const t = getTranslation(id);
  if (!t || !canRead(req.user, t)) { reply.code(404).send({ error: 'You do not have access to this book.' }); return null; }
  return t;
}

const limitHit = (req, kind) => emit('user.limit_reached', { userId: req.user.id, username: req.user.username, limit: kind });

export default async function reading(app) {
  app.addHook('preHandler', (req, reply, done) => (req.url.startsWith('/api/') && !req.url.startsWith('/api/v1/') ? requireUser(req, reply, done) : done()));

  app.get('/api/translations', async (req) => listForUser(req.user));

  app.get('/api/translations/:id/books', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    return { translation: describe(t), books: booksOf(t.id) };
  });

  app.get('/api/translations/:id/chapters/:book/:ch', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    try {
      const verses = await chapter(t, req.params.book, +req.params.ch);
      const book = db.prepare('SELECT name, chapters FROM books WHERE translation_id = ? AND book_id = ?').get(t.id, req.params.book);
      const doc = t.source === 'apibible' ? { blocks: fromVerses(verses), notes: {}, title: null, level: 0 } : (chapterDocs(t.id, req.params.book, +req.params.ch)[0] || { blocks: fromVerses(verses), notes: {} });
      return { translation: describe(t), book: req.params.book, bookName: book?.name, chapters: book?.chapters, chapter: +req.params.ch, verses, blocks: doc.blocks, notes: doc.notes, title: doc.title, level: doc.level };
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  // a whole Bible book at once, so the reader can lay chapters out one after another like a printed Bible
  app.get('/api/translations/:id/text/:book', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    if (t.source === 'apibible') return reply.code(400).send({ error: 'Not available for API translations.' });
    const book = db.prepare('SELECT name, chapters FROM books WHERE translation_id = ? AND book_id = ?').get(t.id, req.params.book);
    if (!book) return reply.code(404).send({ error: 'Not found.' });
    const chapters = chapterDocs(t.id, req.params.book);
    reply.header('cache-control', 'private, max-age=300');
    return { book: req.params.book, bookName: book.name, chapters };
  });

  // pictures and covers of imported books
  app.get('/api/translations/:id/assets/:name', async (req, reply) => {
    const own = getTranslation(req.params.id);
    // the person who uploaded a book sees its pictures while checking it, before it is saved
    const t = own && own.source === 'upload' && (own.owner_id === req.user.id || req.user.role === 'admin') ? own : readable(req, reply, req.params.id);
    if (!t) return;
    const name = path.basename(String(req.params.name));
    const file = path.join(DATA_DIR, 'books', t.id, name);
    if (!fs.existsSync(file)) return reply.code(404).send({ error: 'Not found.' });
    const ext = path.extname(name).toLowerCase();
    return sendFile(req, reply, file, { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif' }[ext] || 'image/jpeg');
  });

  // contents of a book: chapter / section titles with their level (1 = part, 2 = chapter, 3 = section)
  app.get('/api/translations/:id/toc', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    if (t.source === 'apibible') return [];
    const rows = db.prepare(`SELECT d.book_id AS book, d.chapter, d.title, d.level FROM chapter_docs d JOIN books b ON b.translation_id = d.translation_id AND b.book_id = d.book_id
      WHERE d.translation_id = ? AND d.title IS NOT NULL AND d.title != '' ORDER BY b.ord, d.chapter`).all(t.id);
    if (rows.length || t.kind !== 'document') return rows;
    // older uploads: a section's first heading is its title
    return db.prepare(`SELECT v.book_id AS book, v.chapter, v.heading AS title, 2 AS level FROM verses v JOIN books b ON b.translation_id = v.translation_id AND b.book_id = v.book_id
      WHERE v.translation_id = ? AND v.heading IS NOT NULL AND v.verse = (SELECT MIN(verse) FROM verses x WHERE x.translation_id = v.translation_id AND x.book_id = v.book_id AND x.chapter = v.chapter)
      ORDER BY b.ord, v.chapter`).all(t.id);
  });

  app.get('/api/translations/:id/search', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    if (t.source === 'apibible') return reply.code(400).send({ error: 'Search is not available for API translations.' });
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return [];
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    return db.prepare(`SELECT v.book_id AS book, b.name AS bookName, v.chapter, v.verse, v.text FROM verses v JOIN books b ON b.translation_id = v.translation_id AND b.book_id = v.book_id
      WHERE v.translation_id = ? AND v.text LIKE ? ESCAPE '\\' ORDER BY b.ord, v.chapter, v.verse LIMIT 60`).all(t.id, like);
  });

  // ---------- progress & bookmarks ----------
  // the last place read; with ?t= the place in that Bible or book
  app.get('/api/progress', async (req) => (req.query.t
    ? db.prepare('SELECT translation_id AS translationId, book_id AS book, chapter, verse FROM reading_places WHERE user_id = ? AND translation_id = ?').get(req.user.id, String(req.query.t))
    : db.prepare('SELECT translation_id AS translationId, book_id AS book, chapter, verse FROM progress WHERE user_id = ?').get(req.user.id)) || null);

  // the library: every Bible and book the reader can open, with where they are in it
  app.get('/api/library', async (req) => {
    const places = new Map(db.prepare('SELECT * FROM reading_places WHERE user_id = ?').all(req.user.id).map((r) => [r.translation_id, r]));
    const kidsIds = new Set(db.prepare("SELECT tg.translation_id FROM translation_groups tg JOIN groups g ON g.id = tg.group_id WHERE g.curated_only = 1 OR g.ai_style = 'kids'").all().map((r) => r.translation_id));
    const chaptersOf = db.prepare('SELECT book_id, name, chapters FROM books WHERE translation_id = ? ORDER BY ord');
    const out = [];
    for (const t of listForUser(req.user)) {
      if (!t.readable || t.status !== 'ready') continue;
      const p = places.get(t.id);
      let place = null;
      if (p) {
        // how far in: chapters before this one out of all chapters
        const bs = chaptersOf.all(t.id); let before = 0; let total = 0; let name = p.book_id;
        for (const b of bs) { if (b.book_id === p.book_id) { before = total + p.chapter - 1; name = b.name; } total += b.chapters; }
        const title = t.kind === 'document' ? db.prepare('SELECT title FROM chapter_docs WHERE translation_id = ? AND book_id = ? AND chapter = ?').get(t.id, p.book_id, p.chapter)?.title : null;
        place = { book: p.book_id, bookName: name, chapter: p.chapter, verse: p.verse, title, percent: total ? Math.round((before / total) * 100) : 0, at: p.updated_at };
      }
      out.push({ id: t.id, name: t.name, shortName: t.shortName, language: t.language, languageName: t.languageName, kind: t.kind, shelf: t.shelf,
        author: t.author, cover: t.cover, coverage: t.coverage, source: t.source, mine: t.source === 'upload' && t.ownerId === req.user.id, kids: kidsIds.has(t.id), place });
    }
    return out;
  });
  app.put('/api/progress', async (req) => {
    const { translationId, book, chapter: ch, verse } = req.body || {};
    db.prepare(`INSERT INTO progress (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET translation_id = excluded.translation_id, book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`)
      .run(req.user.id, translationId, book, ch, verse || 1, now());
    db.prepare(`INSERT INTO reading_places (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, translation_id) DO UPDATE SET book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`)
      .run(req.user.id, translationId, book, ch, verse || 1, now());
    return { ok: true };
  });
  app.get('/api/bookmarks', async (req) => db.prepare(`SELECT bm.*, b.name AS book_name, t.name AS translation_name, t.kind AS translation_kind,
    (SELECT v.text FROM verses v WHERE v.translation_id = bm.translation_id AND v.book_id = bm.book_id AND v.chapter = bm.chapter AND v.verse = bm.verse) AS text
    FROM bookmarks bm LEFT JOIN books b ON b.translation_id = bm.translation_id AND b.book_id = bm.book_id LEFT JOIN translations t ON t.id = bm.translation_id
    WHERE user_id = ? ORDER BY created_at DESC`).all(req.user.id));
  app.post('/api/bookmarks', async (req) => {
    const { translationId, book, chapter: ch, verse, note = '', color = null } = req.body || {};
    const id = db.prepare('INSERT INTO bookmarks (user_id, translation_id, book_id, chapter, verse, note, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, translationId, book, ch, verse || 1, String(note).slice(0, 2000), color, now(), now()).lastInsertRowid;
    db.prepare('DELETE FROM bookmark_removed WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').run(req.user.id, translationId, book, ch, verse || 1);
    return { id };
  });
  app.put('/api/bookmarks/:id', async (req) => {
    const { note, color } = req.body || {};
    db.prepare('UPDATE bookmarks SET note = COALESCE(?, note), color = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(note ?? null, color ?? null, now(), +req.params.id, req.user.id);
    return { ok: true };
  });
  app.get('/api/bookmarks/chapter/:tid/:book/:ch', async (req) => db.prepare('SELECT id, verse, note, color FROM bookmarks WHERE user_id = ? AND book_id = ? AND chapter = ?')
    .all(req.user.id, req.params.book, +req.params.ch));
  app.get('/api/me/export', async (req, reply) => {
    reply.header('content-disposition', 'attachment; filename="openholybible-my-data.json"');
    return {
      user: { username: req.user.username, displayName: req.user.display_name, email: req.user.email, language: req.user.language },
      settings: JSON.parse(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(req.user.id)?.json || '{}'),
      progress: db.prepare('SELECT translation_id, book_id, chapter, verse, updated_at FROM progress WHERE user_id = ?').get(req.user.id) || null,
      bookmarks: db.prepare('SELECT translation_id, book_id, chapter, verse, note, color, created_at FROM bookmarks WHERE user_id = ?').all(req.user.id),
    };
  });
  app.delete('/api/bookmarks/:id', async (req) => {
    const bm = db.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?').get(+req.params.id, req.user.id);
    if (bm) {
      db.prepare('DELETE FROM bookmarks WHERE id = ?').run(bm.id);
      // remembered, so a synced device removes it too
      db.prepare('INSERT OR REPLACE INTO bookmark_removed (user_id, translation_id, book_id, chapter, verse, at) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, bm.translation_id, bm.book_id, bm.chapter, bm.verse, now());
    }
    return { ok: true };
  });

  // ---------- sync (the apps): reading places, bookmarks and settings of this profile; the newest change wins ----------
  const syncState = (userId, since = 0) => ({
    at: now(),
    places: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, updated_at AS at FROM reading_places WHERE user_id = ? AND updated_at > ?').all(userId, since),
    last: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, updated_at AS at FROM progress WHERE user_id = ?').get(userId) || null,
    bookmarks: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, note, color, created_at AS created, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND COALESCE(updated_at, created_at) > ?').all(userId, since),
    removed: db.prepare('SELECT translation_id AS t, book_id AS b, chapter AS c, verse AS v, at FROM bookmark_removed WHERE user_id = ? AND at > ?').all(userId, since),
    settings: (() => { const r = db.prepare('SELECT json, updated_at AS at FROM user_settings WHERE user_id = ?').get(userId); return r && r.at > since ? { json: JSON.parse(r.json || '{}'), at: r.at } : null; })(),
  });
  app.get('/api/sync', async (req) => syncState(req.user.id, +req.query.since || 0));
  app.post('/api/sync', async (req) => {
    const u = req.user.id; const body = req.body || {};
    db.transaction(() => {
      for (const p of body.places || []) {
        const cur = db.prepare('SELECT updated_at FROM reading_places WHERE user_id = ? AND translation_id = ?').get(u, p.t);
        if (!cur || cur.updated_at < p.at) db.prepare(`INSERT INTO reading_places (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, translation_id) DO UPDATE SET book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`).run(u, p.t, p.b, p.c, p.v, p.at);
      }
      if (body.last) {
        const cur = db.prepare('SELECT updated_at FROM progress WHERE user_id = ?').get(u);
        if (!cur || cur.updated_at < body.last.at) db.prepare(`INSERT INTO progress (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET translation_id = excluded.translation_id, book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`).run(u, body.last.t, body.last.b, body.last.c, body.last.v, body.last.at);
      }
      for (const m of body.bookmarks || []) {
        const cur = db.prepare('SELECT id, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, m.t, m.b, m.c, m.v);
        const gone = db.prepare('SELECT at FROM bookmark_removed WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, m.t, m.b, m.c, m.v);
        if (gone && gone.at >= m.at) continue;
        if (cur && cur.at >= m.at) continue;
        if (cur) db.prepare('UPDATE bookmarks SET note = ?, color = ?, updated_at = ? WHERE id = ?').run(String(m.note || '').slice(0, 2000), m.color || null, m.at, cur.id);
        else db.prepare('INSERT INTO bookmarks (user_id, translation_id, book_id, chapter, verse, note, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(u, m.t, m.b, m.c, m.v, String(m.note || '').slice(0, 2000), m.color || null, m.created || m.at, m.at);
        if (gone) db.prepare('DELETE FROM bookmark_removed WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').run(u, m.t, m.b, m.c, m.v);
      }
      for (const r of body.removed || []) {
        const cur = db.prepare('SELECT id, COALESCE(updated_at, created_at) AS at FROM bookmarks WHERE user_id = ? AND translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(u, r.t, r.b, r.c, r.v);
        if (cur && cur.at > r.at) continue;
        if (cur) db.prepare('DELETE FROM bookmarks WHERE id = ?').run(cur.id);
        db.prepare('INSERT OR REPLACE INTO bookmark_removed (user_id, translation_id, book_id, chapter, verse, at) VALUES (?, ?, ?, ?, ?, ?)').run(u, r.t, r.b, r.c, r.v, r.at);
      }
      if (body.settings && !req.user.is_child) {
        const cur = db.prepare('SELECT updated_at FROM user_settings WHERE user_id = ?').get(u);
        if (!cur || cur.updated_at < body.settings.at) db.prepare('INSERT INTO user_settings (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(u, JSON.stringify(body.settings.json || {}), body.settings.at);
      }
    })();
    return { ok: true };
  });

  // ---------- AI helper ----------
  function aiGate(req, reply) {
    const eff = effective(req.user);
    if (!aiEnabled() || !eff.features.aiHelper) { reply.code(403).send({ error: 'The AI helper is turned off.' }); return null; }
    const used = usageToday(req.user.id).ai_questions;
    if (used >= eff.limits.aiQuestionsPerDay) { limitHit(req, 'aiQuestionsPerDay'); reply.code(429).send({ error: `You have used today's ${eff.limits.aiQuestionsPerDay} AI questions. They reset tomorrow.`, limit: true }); return null; }
    return eff;
  }

  app.post('/api/ai/explain', async (req, reply) => {
    const eff = aiGate(req, reply); if (!eff) return;
    const { translationId, book, chapter: ch, from, to, question } = req.body || {};
    const t = readable(req, reply, translationId); if (!t) return;
    try {
      const us = JSON.parse(db.prepare('SELECT json FROM user_settings WHERE user_id = ?').get(req.user.id)?.json || '{}');
      const q = question ? String(question).slice(0, 500).trim() : '';
      const args = { t, bookId: book, chapter: +ch, from: +from || 1, to: +to || +from || 1, question: q,
        style: eff.aiStyle === 'kids' ? 'kids' : us.aiLength === 'long' ? 'long' : 'normal', answerLanguage: us.aiLanguage || req.user.language || 'en' };
      // asked before (by anyone here, the same way): the saved answer, free
      const key = JSON.stringify([t.id, t.content_version || 0, args.bookId, args.chapter, args.from, args.to, q.toLowerCase().replace(/\s+/g, ' '), args.style, args.answerLanguage]);
      const saved = db.prepare('SELECT body FROM ai_answers WHERE key = ?').get(key);
      let out;
      if (saved) out = { ...JSON.parse(saved.body), saved: true };
      else {
        out = await explain(args);
        db.prepare('INSERT OR REPLACE INTO ai_answers (key, body, at) VALUES (?, ?, ?)').run(key, JSON.stringify(out), now());
        addUsage(req.user.id, 'ai_questions', 1);
      }
      if (us.goodToKnow === false) out.goodToKnow = '';
      return out;
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  app.post('/api/ai/rewrite', async (req, reply) => {
    const eff = aiGate(req, reply); if (!eff) return;
    if (!eff.features.aiRewrite || getSetting('ai', {}).rewrite === false) return reply.code(403).send({ error: 'AI translate and simplify are turned off for you.' });
    const { translationId, book, chapter: ch, from, to, mode, language } = req.body || {};
    const t = readable(req, reply, translationId); if (!t) return;
    if (!rules(t).aiRewrite) return reply.code(403).send({ error: 'This translation\'s licence does not allow changes, so the AI cannot rewrite it.' });
    const verses = (await chapter(t, book, +ch)).filter((v) => v.verse >= (+from || 1) && v.verse <= (+to || 999));
    try {
      const out = await rewrite({ verses: verses.slice(0, 60), mode: mode === 'translate' ? 'translate' : 'simple', language: language || req.user.language || 'en', style: eff.aiStyle });
      addUsage(req.user.id, 'ai_questions', 1);
      return { verses: out };
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  // ---------- read aloud ----------
  app.get('/api/audio/options/:id', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    const eff = effective(req.user);
    if (!eff.features.readAloud) return { recordings: [], voices: [], enabled: false };
    const recs = recordingsFor(t).map((r) => ({ id: r.id, name: r.name, kind: r.kind, license: 'Public domain' }));
    const voices = audioConfig().engine === 'kokoro' ? await voicesForTranslation(t) : [];
    return { enabled: true, recordings: recs, voices, aiVoiceAllowed: rules(t).aiVoice };
  });

  app.get('/api/audio/recording/:rec/:book/:ch', async (req, reply) => {
    const rec = (await import('../services/audio.js')).allRecordings().find((r) => r.id === req.params.rec);
    if (!rec) return reply.code(404).send({ error: 'Unknown recording.' });
    try {
      const file = await recordingFile(rec, req.params.book, +req.params.ch);
      return sendFile(req, reply, file, 'audio/mpeg');
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  // status of each verse (cached or not) so the player knows what to prepare
  app.get('/api/audio/verse/:id/:voice/:book/:ch/:verse', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    if (!rules(t).aiVoice) return reply.code(403).send({ error: 'This translation\'s licence does not allow an AI voice.' });
    const eff = effective(req.user);
    if (!eff.features.readAloud) return reply.code(403).send({ error: 'Read aloud is turned off for you.' });
    const v = db.prepare('SELECT text FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? AND verse = ?').get(t.id, req.params.book, +req.params.ch, +req.params.verse);
    if (!v) return reply.code(404).send({ error: 'Verse not found.' });
    const voice = req.params.voice;
    const ok = (await voicesForTranslation(t)).some((x) => x.id === voice);
    if (!ok) return reply.code(400).send({ error: 'That voice is not available for this translation.' });
    const cached = cachedVerse(t.id, voice, req.params.book, +req.params.ch, +req.params.verse, v.text);
    if (!cached) {
      const usedSec = usageToday(req.user.id).voice_seconds;
      if (usedSec >= eff.limits.voiceMinutesPerDay * 60) { limitHit(req, 'voiceMinutesPerDay'); return reply.code(429).send({ error: `You have used today's ${eff.limits.voiceMinutesPerDay} minutes of new AI voice audio. Saved audio still plays.`, limit: true }); }
    }
    try {
      const out = await verseAudio({ tid: t.id, voice, bookId: req.params.book, ch: +req.params.ch, verse: +req.params.verse, text: v.text, live: true });
      if (out.generated) addUsage(req.user.id, 'voice_seconds', out.seconds);
      reply.header('x-audio-seconds', String(out.seconds));
      return sendFile(req, reply, out.file, 'audio/ogg');
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  app.get('/api/audio/queue', async () => queueInfo());

  // ---------- PDF uploads ----------
  app.post('/api/uploads', async (req, reply) => {
    const s = server();
    const eff = effective(req.user);
    if (s.uploads?.enabled === false || !eff.features.pdfUpload || (s.uploads?.who === 'admins' && req.user.role !== 'admin')) return reply.code(403).send({ error: 'PDF upload is turned off for you.' });
    const file = await req.file({ limits: { fileSize: (eff.limits.uploadMb === Infinity ? 2000 : eff.limits.uploadMb) * 1024 * 1024 } });
    if (!file) return reply.code(400).send({ error: 'No file received.' });
    const ext = (path.extname(file.filename || '').toLowerCase() || (/pdf$/i.test(file.mimetype) ? '.pdf' : /epub/i.test(file.mimetype) ? '.epub' : ''));
    if (!ACCEPT.includes(ext)) return reply.code(400).send({ error: 'This kind of file cannot be added. Use a PDF, an EPUB ebook or a Bible file (USFM, USX, OSIS, Zefania).' });
    const dir = path.join(DATA_DIR, 'uploads'); fs.mkdirSync(dir, { recursive: true });
    const id = `up_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const dest = path.join(dir, `${id}${ext}`);
    await new Promise((res, rej) => { const w = fs.createWriteStream(dest); file.file.pipe(w); w.on('finish', res); w.on('error', rej); });
    if (file.file.truncated) { fs.rmSync(dest, { force: true }); return reply.code(400).send({ error: `The file is bigger than your limit of ${eff.limits.uploadMb} MB.` }); }
    const name = file.filename.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').slice(0, 80);
    db.prepare(`INSERT INTO translations (id, source, name, short_name, language, license, status, owner_id, visibility, created_at)
      VALUES (?, 'upload', ?, ?, ?, ?, 'processing', ?, 'private', ?)`).run(id, name, name.slice(0, 12), req.user.language === 'da' ? 'dan' : 'eng',
      JSON.stringify({ label: 'Your upload' }), req.user.id, now());
    processUpload(id, dest, req.user);
    return { id };
  });

  app.get('/api/uploads/:id', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const p = uploadState.get(t.id) || {};
    const books = booksOf(t.id);
    const spot = [];
    for (const b of books.slice(0, 1).concat(books.filter((x) => ['PSA', 'JHN'].includes(x.id)))) {
      const ch = b.id === 'PSA' ? 23 : b.id === 'JHN' ? 3 : 1;
      const v = db.prepare('SELECT verse, text FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? ORDER BY verse LIMIT 1 OFFSET ?').get(t.id, b.id, ch, b.id === 'JHN' ? 15 : 0)
        || db.prepare('SELECT chapter, verse, text FROM verses WHERE translation_id = ? AND book_id = ? ORDER BY chapter, verse LIMIT 1').get(t.id, b.id);
      if (v) spot.push({ book: b.id, bookName: b.name, chapter: v.chapter || ch, verse: v.verse, text: v.text });
    }
    const toc = db.prepare(`SELECT d.book_id AS book, d.chapter, d.title, d.level, d.notes, d.blocks FROM chapter_docs d JOIN books b ON b.translation_id = d.translation_id AND b.book_id = d.book_id
      WHERE d.translation_id = ? ORDER BY b.ord, d.chapter`).all(t.id);
    const counts = { chapters: toc.length, notes: 0, pictures: 0, parts: 0 };
    const contents = [];
    for (const r of toc) {
      const notes = r.notes ? Object.keys(JSON.parse(r.notes)).length : 0;
      const pictures = (r.blocks.match(/"t":"img"/g) || []).length;
      counts.notes += notes; counts.pictures += pictures;
      if (r.level === 1) counts.parts++;
      if (t.kind === 'document') contents.push({ book: r.book, chapter: r.chapter, title: r.title, level: r.level || 2, notes, pictures, words: (r.blocks.match(/\S+/g) || []).length });
    }
    return { ...describe(t), progress: p, books, spot, problems: p.problems || [], counts, contents };
  });

  app.get('/api/uploads/:id/chapter/:book/:ch', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const verses = db.prepare('SELECT verse, text FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? ORDER BY verse').all(t.id, req.params.book, +req.params.ch);
    return { raw: verses.map((v) => `${v.verse} ${v.text}`).join('\n') };
  });

  app.put('/api/uploads/:id/chapter/:book/:ch', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const content = parseChapterEdit(req.body?.raw || '');
    db.transaction(() => {
      db.prepare('DELETE FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ?').run(t.id, req.params.book, +req.params.ch);
      const ins = db.prepare('INSERT INTO verses (translation_id, book_id, chapter, verse, text) VALUES (?, ?, ?, ?, ?)');
      for (const v of content) ins.run(t.id, req.params.book, +req.params.ch, v.number, v.text);
      // the page shows the chapter's blocks: rebuild them from the corrected verses
      const vs = db.prepare('SELECT verse, text, heading, para FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? ORDER BY verse').all(t.id, req.params.book, +req.params.ch);
      db.prepare('UPDATE chapter_docs SET blocks = ?, notes = NULL WHERE translation_id = ? AND book_id = ? AND chapter = ?').run(JSON.stringify(fromVerses(vs)), t.id, req.params.book, +req.params.ch);
    })();
    return { ok: true, verses: content.length };
  });

  app.put('/api/uploads/:id', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const { name, language, visibility, rightsConfirmed, save, author, shelf } = req.body || {};
    if (author !== undefined) db.prepare('UPDATE translations SET author = ? WHERE id = ?').run(String(author || '').slice(0, 120) || null, t.id);
    if (shelf === 'bibles' || shelf === 'books') db.prepare('UPDATE translations SET shelf = ? WHERE id = ?').run(shelf, t.id);
    const s = server();
    const vis = visibility === 'server' && (req.user.role === 'admin' || s.uploads?.visibility === 'server') ? 'server' : 'private';
    db.prepare(`UPDATE translations SET name = COALESCE(?, name), short_name = COALESCE(?, short_name), language = COALESCE(?, language), visibility = ?,
      rights_confirmed = COALESCE(?, rights_confirmed), status = CASE WHEN ? AND status = 'review' THEN 'ready' ELSE status END WHERE id = ?`)
      .run(name?.slice(0, 80) || null, name ? (t.kind !== 'document' && name.match(/^([A-Z]{2,6})\b/)?.[1]) || shortName(name) : null, language || null, vis, rightsConfirmed === undefined ? null : (rightsConfirmed ? 1 : 0), save ? 1 : 0, t.id);
    // a book that is not a Bible is shown under its own name
    if (name && t.kind === 'document') db.prepare("UPDATE books SET name = ? WHERE translation_id = ? AND book_id = 'DOC'").run(name.slice(0, 80), t.id);
    return { ok: true };
  });

  // the book's ISBN: looked up in Open Library; its cover replaces the first page of the file
  app.post('/api/uploads/:id/isbn', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const raw = String(req.body?.isbn || '').trim();
    if (!raw) { db.prepare('UPDATE translations SET isbn = NULL, publisher = NULL, published = NULL, isbn_info = NULL WHERE id = ?').run(t.id); return { ok: true, isbn: null }; }
    if (!normalizeIsbn(raw)) return reply.code(400).send({ error: 'This is not a valid ISBN. It has 10 or 13 digits, often starting with 978.' });
    const r = await applyIsbn(t.id, { isbn: raw });
    return { ok: true, ...r, translation: describe(getTranslation(t.id)) };
  });

  // split and check the PDF again with the current version (it replaces the stored split, including hand fixes)
  app.post('/api/uploads/:id/recheck', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    if (t.status === 'processing') return { ok: true };
    if (!recheckUpload(t.id)) return reply.code(410).send({ error: 'The file of this upload is no longer on the server. Upload it again.' });
    return { ok: true };
  });

  app.delete('/api/uploads/:id', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    db.prepare('DELETE FROM translations WHERE id = ?').run(t.id);
    const f = uploadPath(t.id); if (f) fs.rmSync(f, { force: true });
    fs.rmSync(path.join(DATA_DIR, 'books', t.id), { recursive: true, force: true });
    return { ok: true };
  });
}

const uploadState = new Map();

/** "CSB Pew Bible, Black Hardcover" → "CSB Pew Bible": the binding and its colour are not part of the title */
const BINDING_WORDS = new Set(('black brown burgundy garnet navy blue red white pink purple green gray grey tan teal gold silver ivory cream charcoal saddle british '
  + 'mahogany walnut light dark deep and with over hardcover hardback paperback softcover soft cover leathertouch leather imitation genuine bonded cloth board '
  + 'flexisoft trade paper edition indexed thumb-indexed case of').split(' '));
function bookTitle(title) {
  const parts = String(title || '').split(/\s*[,–—]\s*|\s+-\s+/);
  while (parts.length > 1 && parts[parts.length - 1].toLowerCase().split(/[\s-]+/).every((w) => !w || BINDING_WORDS.has(w) || /^\d+$/.test(w))) parts.pop();
  return parts.join(', ').trim();
}

/**
 * Set a book's ISBN (given, or the first one found in its text) and fill in what Open Library knows about it.
 * auto: while a new upload is being read, its title comes from there too; when someone types an ISBN, the page fills it in.
 * Returns {isbn, info, cover, error} or null when no ISBN was given or found.
 */
export async function applyIsbn(id, { isbn = null, text = '', auto = false } = {}) {
  const code = isbn ? normalizeIsbn(isbn) : findIsbns(text)[0];
  if (!code) return null;
  db.prepare('UPDATE translations SET isbn = ? WHERE id = ?').run(code, id);
  let info = null; let error = null;
  try { info = await lookupIsbn(code); } catch (e) { error = `Open Library could not be reached (${e.cause?.code || e.message}).`; }
  const cover = await fetchCover(code, info?.coverUrl);
  if (info) {
    const title = info.title ? bookTitle(info.title) || info.title : null;
    db.prepare('UPDATE translations SET publisher = ?, published = ?, isbn_info = ? WHERE id = ?')
      .run(info.publisher, info.published, JSON.stringify({ title, subtitle: info.subtitle, authors: info.authors, language: info.language, url: info.url }), id);
    const t = getTranslation(id);
    if (auto && title && t.status !== 'ready') {
      // a Bible's own short name ("CSB Pew Bible" → CSB) is the first word in capitals
      const abbr = t.kind !== 'document' && title.match(/^([A-Z]{2,6})\b/)?.[1];
      db.prepare('UPDATE translations SET name = ?, short_name = ? WHERE id = ?').run(title.slice(0, 80), abbr || shortName(title), id);
      if (t.kind === 'document') db.prepare("UPDATE books SET name = ? WHERE translation_id = ? AND book_id = 'DOC'").run(title.slice(0, 80), id);
      // a Bible's "authors" in catalogues are its publisher's imprints: only books get theirs
      if (t.kind === 'document' && info.authors.length && !t.author) db.prepare('UPDATE translations SET author = ? WHERE id = ?').run(info.authors.slice(0, 3).join(', '), id);
      if (info.language) db.prepare('UPDATE translations SET language = ? WHERE id = ?').run(info.language, id);
    }
  }
  if (cover) {
    const dir = path.join(DATA_DIR, 'books', id); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'isbn-cover.jpg'), cover.data);
    db.prepare("UPDATE translations SET cover = 'isbn-cover.jpg' WHERE id = ?").run(id);
  }
  return { isbn: code, info, cover: !!cover, error };
}

/** Split and check a stored upload again. Returns false when its PDF is gone. */
/** the stored file of an upload (any of the formats), or null */
export function uploadPath(id) {
  const dir = path.join(DATA_DIR, 'uploads');
  for (const ext of ACCEPT) { const f = path.join(dir, `${id}${ext}`); if (fs.existsSync(f)) return f; }
  return null;
}

export function recheckUpload(id) {
  const file = uploadPath(id);
  if (!file) return false;
  db.prepare("UPDATE translations SET status = 'processing', error = NULL, ai_check = NULL, ai_check_note = NULL WHERE id = ?").run(id);
  processUpload(id, file);
  return true;
}

/** At start-up: uploads that were not saved yet (or were cut off by a restart) and were split by an older version are checked again, one at a time. */
export async function recheckOldUploads() {
  const old = db.prepare("SELECT id FROM translations WHERE source = 'upload' AND split_version < ? AND status IN ('review', 'error', 'processing') ORDER BY created_at DESC").all(SPLIT_VERSION)
    .filter(({ id }) => uploadPath(id));
  // show them all as being checked right away (newest first), so nobody acts on an old result meanwhile
  for (const { id } of old) { db.prepare("UPDATE translations SET status = 'processing', error = NULL, ai_check = NULL, ai_check_note = NULL WHERE id = ?").run(id); uploadState.set(id, { step: 'waiting' }); }
  for (const { id } of old) await processUpload(id, uploadPath(id));
}
/** "Mere Christianity" → "Mere Christianity", long names → their first words or initials, at most 20 characters */
function shortName(name) {
  const n = String(name).trim();
  if (n.length <= 20) return n;
  const words = n.split(/[\s_-]+/).filter(Boolean);
  let out = '';
  for (const w of words) { if ((out ? `${out} ${w}` : w).length > 20) break; out = out ? `${out} ${w}` : w; }
  return out || n.slice(0, 20);
}
/** two-letter or regional language codes ("en-GB", "da") → the three-letter codes used everywhere else ("eng", "dan") */
function lang3(code) {
  const c = String(code || '').toLowerCase().split(/[-_]/)[0];
  if (!c) return null;
  if (c.length === 3 && iso6393.some((l) => l.iso6393 === c)) return c;
  return iso6393.find((l) => l.iso6391 === c || l.iso6392B === c)?.iso6393 || null;
}

/** EPUB and Bible files: their structure is read from the file, nothing is guessed */
async function processImport(id, file, type, st, read = null) {
  st.step = 'reading';
  const r = read || await importFile(file, type);
  st.step = 'splitting';
  const t0 = getTranslation(id);
  // pictures and the cover
  const dir = path.join(DATA_DIR, 'books', id);
  fs.rmSync(dir, { recursive: true, force: true });
  if (r.assets?.length) { fs.mkdirSync(dir, { recursive: true }); for (const a of r.assets) fs.writeFileSync(path.join(dir, a.name), a.data); }
  const books = r.books.map((b) => ({ id: b.id, name: r.kind === 'document' ? (r.title || t0.name) : b.name, ord: b.ord, chapters: b.chapters }));
  saveBooks(id, books);
  const kind = r.kind;
  const hasOT = books.some((b) => b.id === 'GEN'); const hasNT = books.some((b) => b.id === 'MAT');
  const title = (r.title || '').replace(/\s+/g, ' ').trim();
  db.prepare(`UPDATE translations SET kind = ?, format = ?, author = ?, cover = ?, coverage = ?, language = COALESCE(?, language),
    name = COALESCE(?, name), short_name = COALESCE(?, short_name) WHERE id = ?`).run(kind, r.format, r.author || null, r.cover?.name || null,
    kind === 'document' ? 'Book' : hasOT && hasNT ? 'Full Bible' : hasNT ? 'New Testament' : hasOT ? 'Old Testament' : `${books.length} books`,
    lang3(r.language), title ? title.slice(0, 80) : null, title ? shortName(title) : null, id);
  const problems = [...(r.problems || [])];
  if (kind === 'bible') {
    // compare verse counts with a translation already on the server (only to point out where to look; differences can be normal)
    const ref = db.prepare("SELECT id FROM translations WHERE source = 'helloao' AND status = 'ready' ORDER BY CASE source_id WHEN 'BSB' THEN 0 ELSE 1 END LIMIT 1").get();
    if (ref) {
      const cnt = db.prepare('SELECT COUNT(*) AS n FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ?');
      const mine = db.prepare('SELECT COUNT(*) AS n FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ?');
      for (const b of books) for (const c of b.chapters) {
        const exp = cnt.get(ref.id, b.id, c.number).n; const got = mine.get(id, b.id, c.number).n;
        if (exp && Math.abs(exp - got) > 1) problems.push({ book: b.id, message: `${b.name} ${c.number}: the file has ${got} verses, other translations have ${exp}` });
      }
    }
  }
  st.problems = problems;
  // the real book behind its ISBN: title, author, publisher and cover
  st.step = 'isbn';
  try {
    const known = getTranslation(id)?.isbn;
    const text = known ? '' : r.isbnText || (r.format === 'pdf' ? await pdfFrontBackText(file).catch(() => '') : '');
    await applyIsbn(id, { isbn: known, text, auto: true });
  } catch {}
  st.step = 'checking';
  const chapters = books.flatMap((b) => b.chapters);
  const notes = chapters.reduce((n, c) => n + Object.keys(c.notes || {}).length, 0);
  const pics = chapters.reduce((n, c) => n + c.blocks.filter((x) => x.t === 'img').length, 0);
  const fmt = { pdf: 'a PDF', epub: 'an EPUB ebook', usfm: 'a USFM Bible file', usx: 'a USX Bible file', usfx: 'a USFX Bible file', osis: 'an OSIS Bible file', zefania: 'a Zefania XML Bible file' }[r.format] || 'a file';
  const structure = kind === 'document'
    ? `The upload is ${fmt}${title ? ` titled "${title}"` : ''}${r.author ? ` by ${r.author}` : ''} with ${chapters.length} chapters or sections (${chapters.map((c) => c.title).filter(Boolean).slice(0, 12).join('; ')}), ${notes} notes and ${pics} pictures.`
    : `The upload is ${fmt} with ${books.length} Bible books (${books.slice(0, 8).map((b) => b.name).join(', ')}${books.length > 8 ? ', …' : ''}), ${chapters.length} chapters and verses marked in the file.`;
  // samples from the body of the book, at a quarter, half and three quarters of all its text
  // (front and back matter such as imprints and licences say little about what the book is)
  const all = chapters.map((c) => toVerses(c.blocks).map((v) => v.text).join(' ')).join('\n');
  const samples = [0.25, 0.5, 0.75].map((f) => { const at = Math.max(0, Math.floor(all.length * f) - 750); return all.slice(at, at + 1500); }).filter((x) => x.trim());
  let check = { result: 'unclear', note: 'The AI helper is turned off, so the file was not checked.' };
  if (aiEnabled()) { try { check = await classifyUpload(samples, structure); } catch (e) { check = { result: 'unclear', note: `The AI check failed: ${e.message}` }; } }
  db.prepare("UPDATE translations SET ai_check = ?, ai_check_note = ?, status = 'review', split_version = ? WHERE id = ?").run(check.result, check.note, SPLIT_VERSION, id);
  emit('upload.checked', { id, ownerId: t0?.owner_id, result: check.result });
  st.step = 'done';
}

async function processUpload(id, file) {
  const st = { step: 'reading', page: 0, pages: 0, ocrPages: 0 };
  uploadState.set(id, st);
  try {
    const type = await sniffFile(file);
    if (!type) throw new Error('This file could not be read. Use a PDF, an EPUB ebook or a Bible file (USFM, USX, OSIS, Zefania).');
    if (type !== 'pdf') return await processImport(id, file, type, st);
    // a printed Bible: read from its layout (titles, chapter numbers, verse numbers, columns, notes)
    const bible = await readPdfBible(file, (i, n) => { st.page = i; st.pages = n; }).catch(() => null);
    if (bible) {
      return await processImport(id, file, 'pdf-bible', st, { ...bible, cover: bible.cover ? { name: bible.cover.name } : null, assets: bible.cover ? [bible.cover] : [] });
    }
    st.page = 0;
    const { pages, ocrPages, pageCount } = await extractPages(file, (i, n, o) => { st.page = i; st.pages = n; st.ocrPages = o; });
    st.step = 'splitting'; st.ocrPages = ocrPages; st.pages = pageCount;
    const text = pages.join('\n');
    let { books, problems } = splitBible(text, { ocr: ocrPages > 0 });
    // if most of the text did not end up in verses, it is not laid out as a Bible: keep all of it as a readable book
    const inVerses = books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.content.reduce((k, v) => k + v.text.length, 0), 0), 0);
    const kind = inVerses >= text.replace(/\s+/g, ' ').length * 0.5 ? 'bible' : 'document';
    if (kind === 'document') {
      // a book: read its layout (bookmarks, text sizes, indents) instead of only its text
      st.step = 'reading'; st.page = 0;
      const book = await readPdfBook(file, (i, n) => { st.page = i; st.pages = n; }).catch(() => null);
      st.step = 'splitting';
      if (book?.chapters.length) {
        return await processImport(id, file, 'pdf-book', st, {
          format: 'pdf', kind: 'document', title: book.title, author: book.author, language: null, problems: [],
          cover: book.cover ? { name: book.cover.name } : null, assets: book.cover ? [book.cover] : [],
          books: [{ id: 'DOC', name: book.title || getTranslation(id)?.name || 'Document', ord: 1, chapters: book.chapters }],
        });
      }
      ({ books } = splitDocument(pages, getTranslation(id)?.name || 'Document')); problems = [];
    }
    db.prepare("UPDATE translations SET kind = ?, format = 'pdf' WHERE id = ?").run(kind, id);
    // compare verse counts with a translation already on the server
    const ref = db.prepare("SELECT id FROM translations WHERE source = 'helloao' AND status = 'ready' ORDER BY CASE source_id WHEN 'BSB' THEN 0 ELSE 1 END LIMIT 1").get();
    if (ref) {
      const cnt = db.prepare('SELECT COUNT(*) AS n FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ?');
      for (const b of books) for (const c of b.chapters) {
        const exp = cnt.get(ref.id, b.id, c.number).n;
        if (exp && Math.abs(exp - c.content.length) > 1) problems.push({ book: b.id, message: `${b.name} ${c.number}: found ${c.content.length} verses, other translations have ${exp}` });
      }
    }
    st.problems = problems;
    saveBooks(id, books.map((b) => ({ id: b.id, name: b.name, ord: b.ord, chapters: b.chapters })));
    const hasOT = books.some((b) => b.id === 'GEN'); const hasNT = books.some((b) => b.id === 'MAT');
    db.prepare('UPDATE translations SET coverage = ? WHERE id = ?').run(kind === 'document' ? 'Book' : hasOT && hasNT ? 'Full Bible' : hasNT ? 'New Testament' : hasOT ? 'Old Testament' : `${books.length} books`, id);
    st.step = 'isbn';
    try { const known = getTranslation(id)?.isbn; await applyIsbn(id, { isbn: known, text: known ? '' : [...pages.slice(0, 16), ...pages.slice(-6)].join('\n'), auto: true }); } catch {}
    st.step = 'checking';
    let check = { result: 'unclear', note: 'The AI helper is turned off, so the file was not checked.' };
    const verseCount = books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.content.length, 0), 0);
    const structure = kind === 'document'
      ? `The app found no Bible layout (book names with numbered chapters and verses) in most of the text; it reads as ${books[0]?.chapters.length || 0} sections of plain paragraphs.`
      : books.length
      ? `The app found ${books.length} Bible book name(s) as headings (${books.slice(0, 8).map((b) => b.name).join(', ')}${books.length > 8 ? ', …' : ''}), ${books.reduce((n, b) => n + b.chapters.length, 0)} chapters and ${verseCount} verses numbered in order.`
      : 'The app found no Bible book names, chapters or numbered verses.';
    if (aiEnabled()) { try { check = await classifyUpload(samplesForCheck(text), structure); } catch (e) { check = { result: 'unclear', note: `The AI check failed: ${e.message}` }; } }
    db.prepare("UPDATE translations SET ai_check = ?, ai_check_note = ?, status = 'review', split_version = ? WHERE id = ?").run(check.result, check.note, SPLIT_VERSION, id);
    const t = getTranslation(id);
    emit('upload.checked', { id, ownerId: t?.owner_id, result: check.result });
    st.step = 'done';
  } catch (e) {
    st.step = 'error';
    db.prepare("UPDATE translations SET status = 'error', error = ? WHERE id = ?").run(String(e.message || e), id);
  }
}

export function sendFile(req, reply, file, type) {
  const stat = fs.statSync(file);
  const range = req.headers.range;
  reply.header('accept-ranges', 'bytes').header('cache-control', 'private, max-age=86400').type(type);
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    const start = m[1] ? +m[1] : 0; const end = m[2] ? Math.min(+m[2], stat.size - 1) : stat.size - 1;
    reply.code(206).header('content-range', `bytes ${start}-${end}/${stat.size}`).header('content-length', end - start + 1);
    return reply.send(fs.createReadStream(file, { start, end }));
  }
  reply.header('content-length', stat.size);
  return reply.send(fs.createReadStream(file));
}
