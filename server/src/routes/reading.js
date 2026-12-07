import fs from 'node:fs';
import path from 'node:path';
import { db, now, getSetting, DATA_DIR } from '../db.js';
import { requireUser, effective, usageToday, addUsage } from '../auth.js';
import { listForUser, getTranslation, canRead, booksOf, chapter, describe, rules, saveBooks } from '../services/translations.js';
import { explain, rewrite, aiEnabled, classifyUpload } from '../services/ai.js';
import { recordingsFor, recordingFile, voicesForTranslation, verseAudio, cachedVerse, audioConfig, queueInfo } from '../services/audio.js';
import { extractPages, splitBible, splitDocument, samplesForCheck, parseChapterEdit, SPLIT_VERSION } from '../services/pdf.js';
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
      return { translation: describe(t), book: req.params.book, bookName: book?.name, chapters: book?.chapters, chapter: +req.params.ch, verses };
    } catch (e) { return reply.code(502).send({ error: e.message }); }
  });

  // a whole Bible book at once, so the reader can lay chapters out one after another like a printed Bible
  app.get('/api/translations/:id/text/:book', async (req, reply) => {
    const t = readable(req, reply, req.params.id); if (!t) return;
    if (t.source === 'apibible') return reply.code(400).send({ error: 'Not available for API translations.' });
    const book = db.prepare('SELECT name, chapters FROM books WHERE translation_id = ? AND book_id = ?').get(t.id, req.params.book);
    if (!book) return reply.code(404).send({ error: 'Not found.' });
    const rows = db.prepare('SELECT chapter, verse, text, heading, para FROM verses WHERE translation_id = ? AND book_id = ? ORDER BY chapter, verse').all(t.id, req.params.book);
    const chapters = [];
    for (const r of rows) {
      let c = chapters[chapters.length - 1];
      if (!c || c.chapter !== r.chapter) { c = { chapter: r.chapter, verses: [] }; chapters.push(c); }
      c.verses.push({ verse: r.verse, text: r.text, heading: r.heading, para: r.para });
    }
    reply.header('cache-control', 'private, max-age=300');
    return { book: req.params.book, bookName: book.name, chapters };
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
  app.get('/api/progress', async (req) => db.prepare('SELECT translation_id AS translationId, book_id AS book, chapter, verse FROM progress WHERE user_id = ?').get(req.user.id) || null);
  app.put('/api/progress', async (req) => {
    const { translationId, book, chapter: ch, verse } = req.body || {};
    db.prepare(`INSERT INTO progress (user_id, translation_id, book_id, chapter, verse, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET translation_id = excluded.translation_id, book_id = excluded.book_id, chapter = excluded.chapter, verse = excluded.verse, updated_at = excluded.updated_at`)
      .run(req.user.id, translationId, book, ch, verse || 1, now());
    return { ok: true };
  });
  app.get('/api/bookmarks', async (req) => db.prepare(`SELECT bm.*, b.name AS book_name FROM bookmarks bm LEFT JOIN books b ON b.translation_id = bm.translation_id AND b.book_id = bm.book_id
    WHERE user_id = ? ORDER BY created_at DESC`).all(req.user.id));
  app.post('/api/bookmarks', async (req) => {
    const { translationId, book, chapter: ch, verse, note = '', color = null } = req.body || {};
    const id = db.prepare('INSERT INTO bookmarks (user_id, translation_id, book_id, chapter, verse, note, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, translationId, book, ch, verse || 1, String(note).slice(0, 2000), color, now()).lastInsertRowid;
    return { id };
  });
  app.put('/api/bookmarks/:id', async (req) => {
    const { note, color } = req.body || {};
    db.prepare('UPDATE bookmarks SET note = COALESCE(?, note), color = ? WHERE id = ? AND user_id = ?').run(note ?? null, color ?? null, +req.params.id, req.user.id);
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
    db.prepare('DELETE FROM bookmarks WHERE id = ? AND user_id = ?').run(+req.params.id, req.user.id);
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
      const out = await explain({ t, bookId: book, chapter: +ch, from: +from || 1, to: +to || +from || 1, question: question ? String(question).slice(0, 500) : '',
        style: eff.aiStyle === 'kids' ? 'kids' : us.aiLength === 'long' ? 'long' : 'normal', answerLanguage: us.aiLanguage || req.user.language || 'en' });
      if (us.goodToKnow === false) out.goodToKnow = '';
      addUsage(req.user.id, 'ai_questions', 1);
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
    if (!/pdf$/i.test(file.mimetype) && !/\.pdf$/i.test(file.filename)) return reply.code(400).send({ error: 'Only PDF files can be uploaded.' });
    const dir = path.join(DATA_DIR, 'uploads'); fs.mkdirSync(dir, { recursive: true });
    const id = `up_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const dest = path.join(dir, `${id}.pdf`);
    await new Promise((res, rej) => { const w = fs.createWriteStream(dest); file.file.pipe(w); w.on('finish', res); w.on('error', rej); });
    if (file.file.truncated) { fs.rmSync(dest, { force: true }); return reply.code(400).send({ error: `The file is bigger than your limit of ${eff.limits.uploadMb} MB.` }); }
    const name = file.filename.replace(/\.pdf$/i, '').slice(0, 80);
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
    return { ...describe(t), progress: p, books, spot, problems: p.problems || [] };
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
    })();
    return { ok: true, verses: content.length };
  });

  app.put('/api/uploads/:id', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    const { name, language, visibility, rightsConfirmed, save } = req.body || {};
    const s = server();
    const vis = visibility === 'server' && (req.user.role === 'admin' || s.uploads?.visibility === 'server') ? 'server' : 'private';
    db.prepare(`UPDATE translations SET name = COALESCE(?, name), short_name = COALESCE(?, short_name), language = COALESCE(?, language), visibility = ?,
      rights_confirmed = COALESCE(?, rights_confirmed), status = CASE WHEN ? AND status = 'review' THEN 'ready' ELSE status END WHERE id = ?`)
      .run(name?.slice(0, 80) || null, name ? shortName(name) : null, language || null, vis, rightsConfirmed === undefined ? null : (rightsConfirmed ? 1 : 0), save ? 1 : 0, t.id);
    // a book that is not a Bible is shown under its own name
    if (name && t.kind === 'document') db.prepare("UPDATE books SET name = ? WHERE translation_id = ? AND book_id = 'DOC'").run(name.slice(0, 80), t.id);
    return { ok: true };
  });

  // split and check the PDF again with the current version (it replaces the stored split, including hand fixes)
  app.post('/api/uploads/:id/recheck', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    if (t.status === 'processing') return { ok: true };
    if (!recheckUpload(t.id)) return reply.code(410).send({ error: 'The PDF file of this upload is no longer on the server. Upload it again.' });
    return { ok: true };
  });

  app.delete('/api/uploads/:id', async (req, reply) => {
    const t = getTranslation(req.params.id);
    if (!t || t.source !== 'upload' || (t.owner_id !== req.user.id && req.user.role !== 'admin')) return reply.code(404).send({ error: 'Upload not found.' });
    db.prepare('DELETE FROM translations WHERE id = ?').run(t.id);
    fs.rmSync(path.join(DATA_DIR, 'uploads', `${t.id}.pdf`), { force: true });
    return { ok: true };
  });
}

const uploadState = new Map();

/** Split and check a stored upload again. Returns false when its PDF is gone. */
export function recheckUpload(id) {
  const file = path.join(DATA_DIR, 'uploads', `${id}.pdf`);
  if (!fs.existsSync(file)) return false;
  db.prepare("UPDATE translations SET status = 'processing', error = NULL, ai_check = NULL, ai_check_note = NULL WHERE id = ?").run(id);
  processUpload(id, file);
  return true;
}

/** At start-up: uploads that were not saved yet (or were cut off by a restart) and were split by an older version are checked again, one at a time. */
export async function recheckOldUploads() {
  const old = db.prepare("SELECT id FROM translations WHERE source = 'upload' AND split_version < ? AND status IN ('review', 'error', 'processing') ORDER BY created_at DESC").all(SPLIT_VERSION)
    .filter(({ id }) => fs.existsSync(path.join(DATA_DIR, 'uploads', `${id}.pdf`)));
  // show them all as being checked right away (newest first), so nobody acts on an old result meanwhile
  for (const { id } of old) { db.prepare("UPDATE translations SET status = 'processing', error = NULL, ai_check = NULL, ai_check_note = NULL WHERE id = ?").run(id); uploadState.set(id, { step: 'waiting' }); }
  for (const { id } of old) await processUpload(id, path.join(DATA_DIR, 'uploads', `${id}.pdf`));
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
async function processUpload(id, file) {
  const st = { step: 'reading', page: 0, pages: 0, ocrPages: 0 };
  uploadState.set(id, st);
  try {
    const { pages, ocrPages, pageCount } = await extractPages(file, (i, n, o) => { st.page = i; st.pages = n; st.ocrPages = o; });
    st.step = 'splitting'; st.ocrPages = ocrPages; st.pages = pageCount;
    const text = pages.join('\n');
    let { books, problems } = splitBible(text, { ocr: ocrPages > 0 });
    // if most of the text did not end up in verses, it is not laid out as a Bible: keep all of it as a readable book
    const inVerses = books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.content.reduce((k, v) => k + v.text.length, 0), 0), 0);
    const kind = inVerses >= text.replace(/\s+/g, ' ').length * 0.5 ? 'bible' : 'document';
    if (kind === 'document') { ({ books } = splitDocument(pages, getTranslation(id)?.name || 'Document')); problems = []; }
    db.prepare('UPDATE translations SET kind = ? WHERE id = ?').run(kind, id);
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
