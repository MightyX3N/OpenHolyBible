import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { db, now, getSetting, setSetting, DATA_DIR } from '../db.js';
import { BOOKS, BOOK_BY_ID } from '../bible/books.js';
import { rules } from './translations.js';

const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const REC_DIR = path.join(DATA_DIR, 'recordings');
fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(REC_DIR, { recursive: true });

// ---------- human / recorded audio (all public domain, from OpenBible.com) ----------
// Berean's terms: every file offered for download via OpenBible.com, audio included, is dedicated to the public domain.
export const RECORDINGS = [
  { id: 'bsb-hays', source: 'BSB', name: 'Barry Hays', kind: 'human', folder: 'hays', file: (b, c) => `BSB_${pad(b.ord, 2)}_${b.abbr}_${pad(c, 3)}_H.mp3` },
  { id: 'bsb-souer', source: 'BSB', name: 'Bob Souer', kind: 'human', folder: 'souer', file: (b, c) => `BSB_${pad(b.ord, 2)}_${b.abbr}_${pad(c, 3)}.mp3` },
  { id: 'bsb-gilbert', source: 'BSB', name: 'Jordan Gilbert', kind: 'human', folder: 'gilbert', file: (b, c) => `BSB_${pad(b.ord, 2)}_${b.abbr}_${pad(c, 3)}_G.mp3` },
  { id: 'kjv-openbible', source: 'eng_kjv', name: 'OpenBible.com recording (narrator not listed)', kind: 'recorded', folder: 'kjv', file: (b, c) => `KJV_${pad(b.ord, 2)}_${b.abbr}_${pad(c, 3)}.mp3` },
];
const pad = (n, w) => String(n).padStart(w, '0');

export function customRecordings() {
  return getSetting('customRecordings', []).map((c) => ({ ...c, custom: true }));
}
export function allRecordings() { return [...RECORDINGS, ...customRecordings()]; }

export function recordingsFor(t) {
  if (!t) return [];
  const custom = customRecordings().filter((c) => c.translationId === t.id);
  if (t.source !== 'helloao') return custom;
  return [...RECORDINGS.filter((r) => r.source === t.source_id), ...custom];
}

export function recordingUrl(rec, bookId, chapter) {
  const b = BOOK_BY_ID[bookId];
  return `https://openbible.com/audio/${rec.folder}/${rec.file(b, chapter)}`;
}

const recFetches = new Map();
export async function recordingFile(rec, bookId, chapter) {
  const row = db.prepare('SELECT file FROM recordings_downloaded WHERE recording_id = ? AND book_id = ? AND chapter = ?').get(rec.id, bookId, chapter);
  if (row && fs.existsSync(row.file)) return row.file;
  if (rec.custom) throw new Error('This chapter has no recording.');
  const key = `${rec.id}/${bookId}/${chapter}`;
  if (recFetches.has(key)) return recFetches.get(key);
  const p = (async () => {
    const res = await fetch(recordingUrl(rec, bookId, chapter));
    if (!res.ok) throw new Error(`Recording not available (${res.status})`);
    const dir = path.join(REC_DIR, rec.id, bookId); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${chapter}.mp3`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(file, buf);
    db.prepare('INSERT OR REPLACE INTO recordings_downloaded (recording_id, book_id, chapter, file, bytes) VALUES (?, ?, ?, ?, ?)').run(rec.id, bookId, chapter, file, buf.length);
    return file;
  })().finally(() => recFetches.delete(key));
  recFetches.set(key, p);
  return p;
}

export function recordingStats(rec) {
  return db.prepare('SELECT COUNT(*) AS chapters, COALESCE(SUM(bytes), 0) AS bytes FROM recordings_downloaded WHERE recording_id = ?').get(rec.id);
}

const recDownloads = new Map();
export function downloadRecording(rec) {
  if (recDownloads.has(rec.id)) return recDownloads.get(rec.id);
  const state = { done: 0, total: BOOKS.reduce((n, b) => n + b.chapters, 0), running: true, error: null };
  recDownloads.set(rec.id, state);
  (async () => {
    for (const b of BOOKS) for (let c = 1; c <= b.chapters; c++) {
      if (!state.running) return;
      try { await recordingFile(rec, b.id, c); } catch (e) { state.error = e.message; }
      state.done++;
    }
    state.running = false;
  })();
  return state;
}
export function recordingDownloadState(rec) { return recDownloads.get(rec.id) || null; }
export function saveCustomChapter(rec, bookId, chapter, buf) {
  const dir = path.join(REC_DIR, rec.id, bookId); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${chapter}.mp3`);
  fs.writeFileSync(file, buf);
  db.prepare('INSERT OR REPLACE INTO recordings_downloaded (recording_id, book_id, chapter, file, bytes) VALUES (?, ?, ?, ?, ?)').run(rec.id, bookId, chapter, file, buf.length);
}

export function removeRecording(rec) {
  if (rec.custom) setSetting('customRecordings', getSetting('customRecordings', []).filter((c) => c.id !== rec.id));
  const s = recDownloads.get(rec.id); if (s) s.running = false;
  fs.rmSync(path.join(REC_DIR, rec.id), { recursive: true, force: true });
  db.prepare('DELETE FROM recordings_downloaded WHERE recording_id = ?').run(rec.id);
}

// ---------- AI voice (Kokoro, OpenAI-compatible speech API) ----------
export function audioConfig() {
  const cpus = os.cpus().length;
  const c = getSetting('audio', {});
  return {
    engine: c.engine || 'off', url: c.url || 'http://kokoro:8880',
    maxJobs: c.maxJobs || Math.max(1, Math.floor(cpus / 4)), suggestedJobs: Math.max(1, Math.floor(cpus / 4)), cpuThreads: cpus,
    cacheEnabled: c.cacheEnabled !== false, maxGb: c.maxGb ?? null, deleteAfterDays: c.deleteAfterDays ?? 60,
  };
}
export function saveAudioConfig(patch) { setSetting('audio', { ...getSetting('audio', {}), ...patch }); }

// Kokoro voice ids start with a language letter (Kokoro's own convention).
const KOKORO_LANG = { a: 'en', b: 'en', e: 'es', f: 'fr', h: 'hi', i: 'it', j: 'ja', p: 'pt', z: 'zh' };
const KOKORO_ACCENT = { a: 'English (US)', b: 'English (UK)', e: 'Spanish', f: 'French', h: 'Hindi', i: 'Italian', j: 'Japanese', p: 'Portuguese (BR)', z: 'Chinese' };
const ISO3_TO_2 = { eng: 'en', spa: 'es', fra: 'fr', hin: 'hi', ita: 'it', jpn: 'ja', por: 'pt', cmn: 'zh', zho: 'zh' };

let voiceCache = { at: 0, voices: [] };
export async function kokoroVoices(force = false) {
  const cfg = audioConfig();
  if (cfg.engine !== 'kokoro') return [];
  if (!force && now() - voiceCache.at < 600e3 && voiceCache.voices.length) return voiceCache.voices;
  const res = await fetch(`${cfg.url.replace(/\/+$/, '')}/v1/audio/voices`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Voice engine answered ${res.status}`);
  const data = await res.json();
  const list = (data.voices || data || []).map((v) => (typeof v === 'string' ? { id: v } : { id: v.id || v.name, grade: v.overall_grade })).filter((v) => v.id);
  // the engine reports a quality grade for most voices: best first, so the default is the best voice
  const rank = (g) => (g ? 'ABCDF'.indexOf(g[0]) * 3 + (g[1] === '+' ? 0 : g[1] === '-' ? 2 : 1) : 99);
  const voices = list.filter((v) => /^[a-z][fm]_/.test(v.id) && KOKORO_LANG[v.id[0]]).sort((a, b) => rank(a.grade) - rank(b.grade)).map((v) => ({
    id: v.id, lang: KOKORO_LANG[v.id[0]], grade: v.grade || null,
    label: `${KOKORO_ACCENT[v.id[0]]} · ${v.id.slice(3).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())} (${v.id[1] === 'f' ? 'female' : 'male'})`,
  }));
  voiceCache = { at: now(), voices };
  return voices;
}

export async function voicesForTranslation(t) {
  if (!t || !rules(t).aiVoice) return [];
  const lang = ISO3_TO_2[t.language] || t.language;
  try { return (await kokoroVoices()).filter((v) => v.lang === lang); } catch { return []; }
}

const keyFor = (tid, voice, bookId, ch, verse, text) => crypto.createHash('sha256').update(`${tid}|${voice}|${bookId}|${ch}|${verse}|${text}`).digest('hex').slice(0, 40);

function wavSeconds(buf) {
  // RIFF header: byte rate at 28, data chunk size follows "data"
  const byteRate = buf.readUInt32LE(28);
  const idx = buf.indexOf('data', 12);
  const size = idx > 0 ? buf.readUInt32LE(idx + 4) : buf.length - 44;
  return byteRate ? Math.min(size, buf.length) / byteRate : 0;
}

function toOpus(wav, out) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '24k', '-application', 'voip', out]);
    let err = '';
    ff.stderr.on('data', (d) => { err += d; });
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${err.slice(0, 200)}`))));
    ff.stdin.end(wav);
  });
}

// ---- queue: dedupe identical requests, cap parallel jobs, live listeners before pre-generation ----
const inflight = new Map();
let active = 0;
const liveWaiting = [];
const jobWaiting = [];
let lastLive = 0;

function acquire(live) {
  return new Promise((resolve) => {
    (live ? liveWaiting : jobWaiting).push(resolve);
    pump();
  });
}
function pump() {
  const max = audioConfig().maxJobs;
  while (active < max && (liveWaiting.length || (jobWaiting.length && now() - lastLive > 20000))) {
    active++;
    (liveWaiting.shift() || jobWaiting.shift())();
  }
}
function release() { active--; pump(); }
setInterval(pump, 5000).unref();

export function queueInfo() { return { active, waiting: liveWaiting.length, jobsWaiting: jobWaiting.length }; }

export function cachedVerse(tid, voice, bookId, ch, verse, text) {
  return db.prepare('SELECT * FROM audio_cache WHERE key = ?').get(keyFor(tid, voice, bookId, ch, verse, text));
}

/** Returns { file, seconds, generated } for one verse, generating it if needed. */
export async function verseAudio({ tid, voice, bookId, ch, verse, text, live = true, keep = false }) {
  const key = keyFor(tid, voice, bookId, ch, verse, text);
  const row = db.prepare('SELECT * FROM audio_cache WHERE key = ?').get(key);
  if (row && fs.existsSync(row.file)) {
    db.prepare('UPDATE audio_cache SET last_played = ?, keep = MAX(keep, ?) WHERE key = ?').run(live ? now() : row.last_played, keep ? 1 : 0, key);
    return { file: row.file, seconds: row.seconds, generated: false };
  }
  if (live) lastLive = now();
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    await acquire(live);
    try {
      if (live) lastLive = now();
      const cfg = audioConfig();
      const res = await fetch(`${cfg.url.replace(/\/+$/, '')}/v1/audio/speech`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(300000),
        body: JSON.stringify({ model: 'kokoro', input: text, voice, response_format: 'wav', speed: 1 }),
      });
      if (!res.ok) throw new Error(`Voice engine answered ${res.status}`);
      const wav = Buffer.from(await res.arrayBuffer());
      const seconds = wavSeconds(wav);
      const dir = path.join(AUDIO_DIR, key.slice(0, 2)); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${key}.opus`);
      await toOpus(wav, file);
      const bytes = fs.statSync(file).size;
      if (cfg.cacheEnabled || keep) {
        db.prepare(`INSERT OR REPLACE INTO audio_cache (key, translation_id, voice, book_id, chapter, verse, file, bytes, seconds, keep, last_played, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(key, tid, voice, bookId, ch, verse, file, bytes, seconds, keep ? 1 : 0, now(), now());
        enforceLimits();
      } else {
        setTimeout(() => fs.rm(file, { force: true }, () => {}), 600e3).unref();
      }
      return { file, seconds, generated: true };
    } finally { release(); }
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function cacheStats() {
  const s = db.prepare('SELECT COALESCE(SUM(bytes),0) AS total, COALESCE(SUM(CASE WHEN keep = 1 THEN bytes ELSE 0 END),0) AS kept, COUNT(*) AS files FROM audio_cache').get();
  let free = null;
  try { const st = fs.statfsSync(DATA_DIR); free = st.bavail * st.bsize; } catch {}
  return { ...s, freeBytes: free };
}

export function suggestedMaxGb() {
  const { freeBytes, total } = cacheStats();
  if (freeBytes == null) return null;
  return Math.max(1, Math.floor(((freeBytes + total) * 0.1) / 1e9)); // a tenth of the space the server reports
}

export function enforceLimits() {
  const cfg = audioConfig();
  const maxBytes = (cfg.maxGb ?? suggestedMaxGb() ?? 10) * 1e9;
  if (cfg.deleteAfterDays) {
    const old = db.prepare('SELECT key, file FROM audio_cache WHERE keep = 0 AND last_played < ?').all(now() - cfg.deleteAfterDays * 86400e3);
    for (const r of old) { fs.rm(r.file, { force: true }, () => {}); db.prepare('DELETE FROM audio_cache WHERE key = ?').run(r.key); }
  }
  let { total } = cacheStats();
  if (total <= maxBytes) return;
  const rows = db.prepare('SELECT key, file, bytes FROM audio_cache WHERE keep = 0 ORDER BY last_played ASC').iterate();
  for (const r of rows) {
    if (total <= maxBytes) break;
    fs.rm(r.file, { force: true }, () => {});
    db.prepare('DELETE FROM audio_cache WHERE key = ?').run(r.key);
    total -= r.bytes;
  }
}

export function clearCache({ includeKept = false } = {}) {
  const rows = db.prepare(`SELECT key, file FROM audio_cache ${includeKept ? '' : 'WHERE keep = 0'}`).all();
  for (const r of rows) fs.rm(r.file, { force: true }, () => {});
  db.prepare(`DELETE FROM audio_cache ${includeKept ? '' : 'WHERE keep = 0'}`).run();
}

setInterval(() => { try { enforceLimits(); } catch {} }, 3600e3).unref();

// ---------- pre-generate jobs ----------
const OT = BOOKS.slice(0, 39).map((b) => b.id); const NT = BOOKS.slice(39).map((b) => b.id);
function scopeBooks(scope) {
  if (scope.type === 'ot') return OT;
  if (scope.type === 'nt') return NT;
  if (scope.type === 'books') return scope.books || [];
  return [...OT, ...NT];
}

export function estimateJob(tid, scope) {
  const books = scopeBooks(scope);
  if (!books.length) return { verses: 0, words: 0, estBytes: 0 };
  const r = db.prepare(`SELECT COUNT(*) AS verses, COALESCE(SUM(LENGTH(text) - LENGTH(REPLACE(text, ' ', '')) + 1), 0) AS words
    FROM verses WHERE translation_id = ? AND book_id IN (${books.map(() => '?').join(',')})`).get(tid, ...books);
  // measured average bytes per word from this server's own saved audio, if any
  const m = db.prepare('SELECT SUM(a.bytes) AS b, SUM(LENGTH(v.text) - LENGTH(REPLACE(v.text, \' \', \'\')) + 1) AS w FROM audio_cache a JOIN verses v ON v.translation_id = a.translation_id AND v.book_id = a.book_id AND v.chapter = a.chapter AND v.verse = a.verse').get();
  const perWord = m?.w > 200 ? m.b / m.w : 1300; // ~24 kbps Opus at ~150 words per minute until measured
  return { verses: r.verses, words: r.words, estBytes: Math.round(r.words * perWord), measured: m?.w > 200 };
}

const runningJobs = new Map();
export function startJob(id) {
  if (runningJobs.has(id)) return;
  const ctl = { stop: false };
  runningJobs.set(id, ctl);
  (async () => {
    const job = db.prepare('SELECT * FROM audio_jobs WHERE id = ?').get(id);
    if (!job) return;
    const scope = JSON.parse(job.scope);
    const books = scopeBooks(scope);
    const verses = db.prepare(`SELECT book_id, chapter, verse, text FROM verses WHERE translation_id = ? AND book_id IN (${books.map(() => '?').join(',')})`).all(job.translation_id, ...books)
      .sort((a, b) => (BOOK_BY_ID[a.book_id].ord - BOOK_BY_ID[b.book_id].ord) || a.chapter - b.chapter || a.verse - b.verse);
    db.prepare("UPDATE audio_jobs SET status = 'running', total = ? WHERE id = ?").run(verses.length, id);
    let done = 0; const started = now();
    for (const v of verses) {
      if (ctl.stop) return;
      const cur = db.prepare('SELECT status FROM audio_jobs WHERE id = ?').get(id);
      if (!cur || cur.status === 'cancelled') return;
      while (db.prepare('SELECT status FROM audio_jobs WHERE id = ?').get(id)?.status === 'paused') { await new Promise((r) => setTimeout(r, 2000)); if (ctl.stop) return; }
      try {
        await verseAudio({ tid: job.translation_id, voice: job.voice, bookId: v.book_id, ch: v.chapter, verse: v.verse, text: v.text, live: false, keep: !!job.keep });
      } catch (e) {
        db.prepare("UPDATE audio_jobs SET error = ? WHERE id = ?").run(String(e.message), id);
        await new Promise((r) => setTimeout(r, 10000));
      }
      done++;
      if (done % 5 === 0 || done === verses.length) {
        const name = db.prepare('SELECT name FROM books WHERE translation_id = ? AND book_id = ?').get(job.translation_id, v.book_id)?.name || v.book_id;
        db.prepare('UPDATE audio_jobs SET done = ?, current = ? WHERE id = ?').run(done, JSON.stringify({ label: `${name} ${v.chapter}`, msPerVerse: (now() - started) / done }), id);
      }
    }
    db.prepare("UPDATE audio_jobs SET status = 'done', done = total WHERE id = ?").run(id);
  })().catch((e) => db.prepare("UPDATE audio_jobs SET status = 'error', error = ? WHERE id = ?").run(String(e.message), id))
    .finally(() => runningJobs.delete(id));
}

export function resumeJobs() {
  for (const j of db.prepare("SELECT id FROM audio_jobs WHERE status IN ('queued', 'running')").all()) startJob(j.id);
}

export function stopKeeping(jobId) {
  const job = db.prepare('SELECT * FROM audio_jobs WHERE id = ?').get(jobId);
  if (!job) return;
  const books = scopeBooks(JSON.parse(job.scope));
  db.prepare(`UPDATE audio_cache SET keep = 0 WHERE translation_id = ? AND voice = ? AND book_id IN (${books.map(() => '?').join(',')})`).run(job.translation_id, job.voice, ...books);
  db.prepare('UPDATE audio_jobs SET keep = 0 WHERE id = ?').run(jobId);
}
