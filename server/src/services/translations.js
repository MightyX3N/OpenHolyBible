import { db, now, json, getSetting } from '../db.js';
import { addBookNames, BOOK_BY_ID } from '../bible/books.js';
import { effective } from '../auth.js';

const HELLOAO = process.env.HELLOAO_URL || 'https://bible.helloao.org';
const UA = { 'user-agent': 'OpenHolyBible (+https://github.com/MightyX3N/OpenHolyBible)' };

// ---------- licences ----------
const CC = [
  [/by-nc-nd/i, 'CC BY-NC-ND 4.0'], [/by-nc-sa/i, 'CC BY-NC-SA 4.0'], [/by-nc\b|by-nc\//i, 'CC BY-NC 4.0'],
  [/by-nd/i, 'CC BY-ND 4.0'], [/by-sa/i, 'CC BY-SA 4.0'], [/licenses\/by\//i, 'CC BY 4.0'], [/zero|cc0/i, 'CC0'],
];

/** Normalise the Free Use Bible API licence object. Returns null when the licence is unclear. */
export function normaliseLicense(l, url) {
  if (!l || typeof l !== 'object') return null;
  const publicDomain = l.publicDomain === true;
  const commercial = l.commercialUse === 'allowed';
  const derivatives = l.derivatives === 'allowed';
  if (!publicDomain && (!['allowed', 'not-allowed'].includes(l.commercialUse) || !['allowed', 'not-allowed'].includes(l.derivatives))) return null;
  let label = publicDomain ? 'Public domain' : null;
  if (!label) for (const [re, name] of CC) if (re.test(url || '')) { label = name; break; }
  if (!label) label = `Open licence${commercial ? '' : ', non-commercial'}${derivatives ? '' : ', no changes'}`;
  return { publicDomain, commercial: publicDomain || commercial, derivatives: publicDomain || derivatives, attribution: l.attribution === 'required', label };
}

export function licenseOf(t) { return json(t.license, {}); }

/** What the AI and audio features may do with a translation. */
export function rules(t) {
  const l = licenseOf(t);
  const api = t.source === 'apibible';
  const upload = t.source === 'upload';
  return {
    aiExplainWithText: !api,                   // API.Bible terms forbid sending copyrighted text to an LLM
    aiRewrite: !api && (upload ? !!t.rights_confirmed : !!l.derivatives),
    aiVoice: !api && (upload ? !!t.rights_confirmed : !!l.derivatives),
    lockToBuyable: !api && (upload ? !!t.rights_confirmed : !!l.commercial),
  };
}

// ---------- catalogue ----------
let catalogueCache = null;
export async function catalogue() {
  if (catalogueCache && now() - catalogueCache.at < 6 * 3600e3) return catalogueCache.list;
  const res = await fetch(`${HELLOAO}/api/available_translations.json`, { headers: UA });
  if (!res.ok) throw new Error(`Free Use Bible API answered ${res.status}`);
  const data = await res.json();
  const list = [];
  for (const t of data.translations) {
    const license = normaliseLicense(t.license, t.licenseUrl);
    if (!license) continue; // licence unclear: skipped
    list.push({
      sourceId: t.id, id: `hao_${t.id}`, name: t.englishName && t.englishName !== t.name ? `${t.name}` : t.name,
      englishName: t.englishName, shortName: t.shortName || t.id, language: t.language,
      languageName: t.languageEnglishName || t.languageName || t.language, direction: t.textDirection || 'ltr',
      license, licenseUrl: t.licenseUrl, licenseNotice: t.licenseNotice || null,
      books: t.numberOfBooks, verses: t.totalNumberOfVerses,
    });
  }
  catalogueCache = { at: now(), list };
  return list;
}

const importing = new Map();

export async function importTranslation(sourceId) {
  const cat = await catalogue();
  const t = cat.find((x) => x.sourceId === sourceId);
  if (!t) throw new Error('This translation is not available or its licence is unclear.');
  if (importing.has(t.id)) return importing.get(t.id);
  const coverage = t.books >= 66 ? 'Full Bible' : t.books >= 27 && t.books < 39 ? 'New Testament' : `${t.books} books`;
  db.prepare(`INSERT INTO translations (id, source, source_id, name, short_name, language, language_name, direction, license, license_url, license_notice, status, coverage, created_at)
    VALUES (?, 'helloao', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'downloading', ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = 'downloading', error = NULL`).run(
    t.id, t.sourceId, t.name, t.shortName, t.language, t.languageName, t.direction, JSON.stringify(t.license), t.licenseUrl, t.licenseNotice, coverage, now());
  const p = (async () => {
    try {
      const res = await fetch(`${HELLOAO}/api/${encodeURIComponent(t.sourceId)}/complete.simple.json`, { headers: UA });
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const data = await res.json();
      saveBooks(t.id, data.books.map((b) => ({
        id: b.id, name: b.commonName || b.name, ord: b.order,
        chapters: b.chapters.map((c) => ({ number: c.chapter.number, content: c.chapter.content })),
      })));
      const hasOT = data.books.some((b) => b.id === 'GEN'); const hasNT = data.books.some((b) => b.id === 'MAT');
      const cov = hasOT && hasNT ? 'Full Bible' : hasNT ? 'New Testament' : hasOT ? 'Old Testament' : `${data.books.length} books`;
      db.prepare("UPDATE translations SET status = 'ready', coverage = ? WHERE id = ?").run(cov, t.id);
    } catch (e) {
      db.prepare("UPDATE translations SET status = 'error', error = ? WHERE id = ?").run(String(e.message || e), t.id);
    } finally {
      importing.delete(t.id);
    }
  })();
  importing.set(t.id, p);
  return p;
}

/** books: [{id, name, ord, chapters:[{number, content:[{type, number, text}|...]}]}] */
export function saveBooks(translationId, books) {
  const insBook = db.prepare('INSERT OR REPLACE INTO books (translation_id, book_id, name, ord, chapters) VALUES (?, ?, ?, ?, ?)');
  const insVerse = db.prepare('INSERT OR REPLACE INTO verses (translation_id, book_id, chapter, verse, text, heading, para) VALUES (?, ?, ?, ?, ?, ?, ?)');
  db.transaction(() => {
    db.prepare('DELETE FROM verses WHERE translation_id = ?').run(translationId);
    db.prepare('DELETE FROM books WHERE translation_id = ?').run(translationId);
    for (const b of books) {
      insBook.run(translationId, b.id, b.name, b.ord, b.chapters.length);
      for (const c of b.chapters) {
        let heading = null; let para = 0;
        for (const item of c.content) {
          if (item.type === 'heading' || item.type === 'hebrew_subtitle') { heading = heading ? `${heading} — ${item.text}` : item.text; continue; }
          if (item.type === 'line_break') { para = 1; continue; }
          if (item.type === 'verse') {
            const text = (Array.isArray(item.text) ? item.text.join(' ') : String(item.text || '')).replace(/\s+/g, ' ').trim();
            if (!text) continue;
            insVerse.run(translationId, b.id, c.number, item.number, text, heading, para);
            heading = null; para = 0;
          }
        }
      }
    }
  })();
  addBookNames(books.map((b) => ({ book_id: b.id, name: b.name })));
}

export function loadBookNamesIntoParser() {
  addBookNames(db.prepare('SELECT DISTINCT book_id, name FROM books').all());
}

// ---------- access ----------
export function canRead(user, t) {
  if (!t || t.status !== 'ready') return false;
  if (user.role === 'admin') return true;
  if (t.source === 'upload' && t.visibility === 'private' && t.owner_id !== user.id) return false;
  const eff = effective(user);
  const locked = db.prepare('SELECT group_id FROM translation_groups WHERE translation_id = ?').all(t.id).map((r) => r.group_id);
  if (eff.curated) {
    const curatedIds = new Set(db.prepare(`SELECT translation_id FROM translation_groups WHERE group_id IN (${eff.curated.map(() => '?').join(',')})`).all(...eff.curated).map((r) => r.translation_id));
    if (!curatedIds.has(t.id)) return false;
  }
  if (!locked.length) return true;
  return locked.some((g) => eff.groups.some((ug) => ug.id === g));
}

export function listForUser(user) {
  const rows = db.prepare('SELECT * FROM translations ORDER BY source, name').all();
  const eff = effective(user);
  const out = [];
  for (const t of rows) {
    if (t.source === 'upload' && t.visibility === 'private' && t.owner_id !== user.id && user.role !== 'admin') continue;
    const locked = db.prepare('SELECT g.id, g.name, g.access_link FROM translation_groups tg JOIN groups g ON g.id = tg.group_id WHERE tg.translation_id = ?').all(t.id);
    const readable = canRead(user, t);
    if (eff.curated && !readable) continue; // kids only see their shelf
    out.push({ ...describe(t), lockedTo: locked.map((g) => ({ id: g.id, name: g.name, accessLink: g.access_link })), readable });
  }
  return out;
}

export function describe(t) {
  return {
    id: t.id, source: t.source, name: t.name, shortName: t.short_name, language: t.language, languageName: t.language_name,
    direction: t.direction, license: licenseOf(t), licenseUrl: t.license_url, licenseNotice: t.license_notice, status: t.status, error: t.error,
    coverage: t.coverage, rules: rules(t), ownerId: t.owner_id, visibility: t.visibility, aiCheck: t.ai_check, aiCheckNote: t.ai_check_note,
    rightsConfirmed: !!t.rights_confirmed, kind: t.kind || 'bible',
  };
}

export function getTranslation(id) { return db.prepare('SELECT * FROM translations WHERE id = ?').get(id); }

export function booksOf(translationId) {
  return db.prepare('SELECT book_id AS id, name, ord, chapters FROM books WHERE translation_id = ? ORDER BY ord').all(translationId);
}

export async function chapter(t, bookId, ch) {
  if (t.source === 'apibible') return apiBibleChapter(t, bookId, ch);
  const verses = db.prepare('SELECT verse, text, heading, para FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? ORDER BY verse').all(t.id, bookId, ch);
  return verses;
}

export function versesRange(translationId, bookId, ch, from, to) {
  return db.prepare('SELECT verse, text FROM verses WHERE translation_id = ? AND book_id = ? AND chapter = ? AND verse BETWEEN ? AND ? ORDER BY verse')
    .all(translationId, bookId, ch, from, to ?? from);
}

// ---------- API.Bible (admin's own key; never sent to the AI) ----------
const APIBIBLE = 'https://api.scripture.api.bible/v1';
function apiKey() { return getSetting('apiBible', {}).key || null; }

export async function apiBibleList() {
  const key = apiKey();
  if (!key) throw new Error('No API.Bible key saved.');
  const res = await fetch(`${APIBIBLE}/bibles`, { headers: { 'api-key': key } });
  if (!res.ok) throw new Error(`API.Bible answered ${res.status}. Check the key.`);
  const data = await res.json();
  return data.data.map((b) => ({ id: b.id, name: b.name, abbreviation: b.abbreviationLocal || b.abbreviation, language: b.language?.id, languageName: b.language?.name }));
}

export async function apiBibleEnable(bible) {
  const id = `api_${bible.id}`;
  db.prepare(`INSERT OR REPLACE INTO translations (id, source, source_id, name, short_name, language, language_name, license, status, coverage, created_at)
    VALUES (?, 'apibible', ?, ?, ?, ?, ?, ?, 'ready', '', ?)`).run(id, bible.id, bible.name, bible.abbreviation || bible.name, bible.language || '', bible.languageName || '',
    JSON.stringify({ label: 'Licensed via your API key', publicDomain: false, commercial: false, derivatives: false }), now());
  const res = await fetch(`${APIBIBLE}/bibles/${bible.id}/books`, { headers: { 'api-key': apiKey() } });
  if (res.ok) {
    const data = await res.json();
    const ins = db.prepare('INSERT OR REPLACE INTO books (translation_id, book_id, name, ord, chapters) VALUES (?, ?, ?, ?, ?)');
    data.data.forEach((b, i) => { if (BOOK_BY_ID[b.id]) ins.run(id, b.id, b.name, BOOK_BY_ID[b.id].ord || i + 1, BOOK_BY_ID[b.id].chapters); });
  }
  return id;
}

async function apiBibleChapter(t, bookId, ch) {
  const key = `apibible:${t.source_id}:${bookId}.${ch}`;
  const cached = db.prepare('SELECT body, fetched_at FROM api_cache WHERE key = ?').get(key);
  if (cached && now() - cached.fetched_at < 30 * 86400e3) return JSON.parse(cached.body); // terms: refresh every 30 days
  const res = await fetch(`${APIBIBLE}/bibles/${t.source_id}/chapters/${bookId}.${ch}?content-type=text&include-notes=false&include-titles=true&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false`, { headers: { 'api-key': apiKey() || '' } });
  if (!res.ok) throw new Error(`API.Bible answered ${res.status}`);
  const data = await res.json();
  const text = String(data.data?.content || '');
  const verses = [];
  const re = /\[(\d+)\]\s*([^[]*)/g; let m;
  while ((m = re.exec(text))) verses.push({ verse: +m[1], text: m[2].replace(/\s+/g, ' ').trim(), heading: null, para: 0 });
  db.prepare('INSERT OR REPLACE INTO api_cache (key, body, fetched_at) VALUES (?, ?, ?)').run(key, JSON.stringify(verses), now());
  return verses;
}
