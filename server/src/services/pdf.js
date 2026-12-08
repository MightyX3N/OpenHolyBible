import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { bookIdFromName, BOOK_BY_ID, BOOKS, OFTEN_LEFT_OUT } from '../bible/books.js';

let pdfjs;
async function loadPdfjs() {
  if (!pdfjs) pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    const out = []; let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} failed: ${err.slice(0, 200)}`))));
    if (input) p.stdin.end(input); else p.stdin.end();
  });
}

let ocrLangs = null;
/** Uses the OCR languages actually installed (wanted list can be set with OCR_LANGS). */
async function ocrLanguages() {
  if (ocrLangs) return ocrLangs;
  const wanted = (process.env.OCR_LANGS || 'eng+dan+deu+nld+swe+nor+fra+spa+por+ita+pol').split('+');
  try {
    const out = (await run('tesseract', ['--list-langs'])).toString();
    const have = new Set(out.split('\n').map((l) => l.trim()));
    ocrLangs = wanted.filter((l) => have.has(l)).join('+') || 'eng';
  } catch { ocrLangs = 'eng'; }
  return ocrLangs;
}

/** Reads every page's text; pages without a text layer go through OCR (tesseract). */
export async function extractPages(file, onProgress = () => {}) {
  const { getDocument } = await loadPdfjs();
  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  const pages = [];
  let ocrPages = 0;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ohb-ocr-'));
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let text = ''; let lastY = null;
      for (const item of tc.items) {
        if (!('str' in item)) continue;
        const y = item.transform[5];
        if (lastY !== null && Math.abs(y - lastY) > 2) text += '\n';
        else if (text && !text.endsWith(' ') && item.str && !item.str.startsWith(' ')) text += ' ';
        text += item.str;
        if (item.hasEOL) text += '\n';
        lastY = y;
      }
      if (text.replace(/\s/g, '').length < 20) {
        try {
          const base = path.join(tmp, `p${i}`);
          await run('pdftoppm', ['-r', '300', '-f', String(i), '-l', String(i), '-singlefile', '-png', file, base]);
          text = (await run('tesseract', [`${base}.png`, '-', '-l', await ocrLanguages()])).toString('utf8');
          ocrPages++;
        } catch (e) { text = ''; }
      }
      pages.push(text);
      onProgress(i, doc.numPages, ocrPages);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { pages, ocrPages, pageCount: doc.numPages };
}

/**
 * A PDF that is a book: chapters from its bookmarks, headings from text sizes, paragraphs from indents, italics from fonts.
 * Also its title, author and a cover made from the first page. Returns null when the pages have no text layer (scans).
 */
export async function readPdfBook(file, onProgress = () => {}) {
  const { readLayout, readOutline, buildBook } = await import('./importers/pdfdoc.js');
  const { getDocument } = await loadPdfjs();
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, isEvalSupported: false }).promise;
  const pages = await readLayout(doc, onProgress);
  const textPages = pages.filter((p) => p.lines.length > 2).length;
  if (textPages < pages.length * 0.5) return null;
  const outline = await readOutline(doc);
  const { chapters } = buildBook(pages, outline);
  const { title, author } = await pdfInfo(doc);
  const cover = await pdfCover(file);
  return { format: 'pdf', kind: 'document', title, author, language: null, chapters, outline: outline.length, cover };
}

/** Title and author from a PDF's details, when they are real ones */
async function pdfInfo(doc) {
  let info = {}; try { info = (await doc.getMetadata()).info || {}; } catch {}
  // "Microsoft Word - BibleNIV.doc", "CSB_Pew_Bible.indb" and similar are names of the source file, not titles
  const clean = (x) => { const v = String(x || '').trim(); return !v || /^(microsoft\s+\w+\s*-|untitled|[a-z][a-z0-9+.-]*:)|\.(docx?|indd|indb|pdf|qxd|qxp|odt)$/i.test(v) ? null : v; };
  return { title: clean(info.Title), author: clean(info.Author) };
}

/** The text of the first and last pages, where a book prints its ISBN */
export async function pdfFrontBackText(file, front = 16, back = 6) {
  const { getDocument } = await loadPdfjs();
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, isEvalSupported: false }).promise;
  try {
    const n = doc.numPages; const want = new Set();
    for (let i = 1; i <= Math.min(front, n); i++) want.add(i);
    for (let i = Math.max(1, n - back + 1); i <= n; i++) want.add(i);
    let out = '';
    for (const i of want) { const tc = await (await doc.getPage(i)).getTextContent(); out += `${tc.items.map((x) => x.str || '').join(' ')}\n`; }
    return out;
  } finally { try { await doc.destroy(); } catch {} }
}

/** The first page as a cover picture */
async function pdfCover(file) {
  try {
    const base = path.join(os.tmpdir(), `ohb-cover-${process.pid}-${Date.now()}`);
    await run('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-jpeg', '-scale-to', '600', file, base]);
    const data = fs.readFileSync(`${base}.jpg`);
    fs.rmSync(`${base}.jpg`, { force: true });
    return { name: 'cover.jpg', type: 'image/jpeg', data };
  } catch { return null; }
}

/**
 * A PDF that is a printed Bible: books from their titles, chapters from their large numbers, verses from their numbers,
 * columns, headings, poetry and the notes at the foot of each page. Returns null when the file is not laid out as a Bible
 * (then it is read as a book, or as plain text) or has no text layer (scans).
 */
export async function readPdfBible(file, onProgress = () => {}) {
  const { readItems, parseBible } = await import('./importers/pdfbible.js');
  const { getDocument } = await loadPdfjs();
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, isEvalSupported: false }).promise;
  try {
    const pages = await readItems(doc, onProgress);
    const textPages = pages.filter((p) => p.items.filter((i) => i.s.trim()).length > 5).length;
    if (textPages < pages.length * 0.5) return null;
    const r = parseBible(pages);
    if (!r) return null;
    const { chapters, chaptersRight } = r.stats;
    // most chapters have the number of verses they should: it was read as a Bible
    if (chapters < 3 || chaptersRight < chapters * 0.7) return null;
    const { title, author } = await pdfInfo(doc);
    return { format: 'pdf', kind: 'bible', title, author, language: null, books: r.books, problems: r.problems, stats: r.stats, cover: await pdfCover(file) };
  } finally { try { await doc.destroy(); } catch {} }
}

/** Small clean-ups of text taken from a PDF layout. */
export function tidy(t) {
  return t
    .replace(/\s+([.,;:!?’”)\]])/g, '$1') // small capitals ("LORD") leave a space before punctuation
    .replace(/(\p{L}) '(s)\b/gu, "$1'$2") // "Lord 's"
    .replace(/(\p{L})\s+\d{1,2}\s*(?=[.,;:!?])/gu, '$1') // a footnote number left before punctuation ("grave 1 ?")
    .replace(/([:;])(?=\p{Lu})/gu, '$1 ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Raised whenever the splitting gets better, so uploads checked by an older version are checked again. */
export const SPLIT_VERSION = 5; // 5: printed Bibles read from their layout (titles, chapter numbers, columns, notes)


const CHAPTER_RE = /^\s*(?:chapter|kapitel|kap\.?|capítulo|chapitre|kapittel|psalm|salme)\s+(\d{1,3}|[ivxlc]+)\s*$/i;
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const roman = (s) => { let n = 0; for (let i = 0; i < s.length; i++) { const a = ROMAN[s[i]], b = ROMAN[s[i + 1]] || 0; n += a < b ? -a : a; } return n; };

/** Splits plain text into books, chapters and verses. Returns { books, problems }.
 *  Book names and "Chapter N" lines are read as headings; everything else is one text stream
 *  in which verse numbers are recognised because they come in order. */
export function splitBible(text, { ocr = false } = {}) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const books = [];
  const problems = [];
  let book = null; let chapter = null; let expect = 1;
  let buf = [];

  const startBook = (id, name) => {
    flush();
    book = { id, name, ord: BOOK_BY_ID[id]?.ord || books.length + 1, chapters: [] };
    books.push(book); chapter = null; expect = 1;
  };
  const startChapter = (n) => {
    if (!book) return;
    chapter = { number: n, content: [] }; book.chapters.push(chapter); expect = 1;
  };
  const addText = (t) => {
    t = t.replace(/\u0001/g, ' ').trim(); if (!t || !chapter || !chapter.content.length) return;
    const last = chapter.content[chapter.content.length - 1];
    last.text = tidy(last.text ? `${last.text} ${t}` : t);
  };
  function flush() {
    if (!book) { buf = []; return; }
    // \u0001 marks where a line started: chapter numbers printed as a big first figure sit at a line start
    const stream = buf.join(' \u0001 ').replace(/[ \t\r\n]+/g, ' ');
    buf = [];
    // numbers of 1–3 digits at a word start (also glued to the next word, as superscripts often are)
    // OCR often turns small superscript numbers into symbols ("?", "*", "®", "!º", "1?"): accept them where the next verse is due
    const re = ocr
      ? /(^|[\s(\[“"‘'])(\d{1,3}|[!?*®º°¹²³§Śś¢]{1,2}\d?|\d[?*!º°])(?=[\s\p{L}“"‘'(\[])/gu
      : /(^|[\s(\[“"‘'])(\d{1,3})(?=[\s\p{L}“"‘'(\[])/gu;
    let pos = 0; let m;
    while ((m = re.exec(stream))) {
      const digits = /^\d+$/.test(m[2]);
      if (!digits && (!chapter || !/^\s?$/.test(m[1]) || !/\p{L}|“|"/u.test(stream[m.index + m[0].length + 1] || ''))) continue;
      const n = digits ? +m[2] : expect;
      const at = m.index + m[1].length;
      const lineStart = /\u0001\s*$/.test(stream.slice(Math.max(0, at - 3), at)) || at === 0;
      let isVerse = false;
      // the next plain numbers after this one tell a chapter start ("17 When Abram…" is followed by verse 2)
      // from a verse (followed by 18) or a number in the text ("120 satraps", "18 inches", a footnote "1")
      const nextNums = () => {
        const r2 = /(^|[\s(\[“"‘'\u0001])(\d{1,3})(?=[\s\p{L}“"‘'(\[])/gu; r2.lastIndex = at + m[2].length;
        const out = []; let x;
        while (out.length < 4 && (x = r2.exec(stream)) && x.index < at + 6000) out.push(+x[2]);
        return out;
      };
      const comesFirst = (nums, a, b) => { const i = nums.indexOf(a); const j = nums.indexOf(b); return i !== -1 && (j === -1 || i < j); };
      const maxCh = BOOK_BY_ID[book.id]?.chapters ?? 999;
      let newChapter = null;
      if (digits && chapter && chapter.content.length >= 2) {
        if (lineStart && n > chapter.number && n <= Math.min(chapter.number + (n === expect ? 1 : 2), maxCh)) {
          const nums = nextNums();
          if (n === expect || n === chapter.number + 2 ? nums[0] === 2 : comesFirst(nums, 2, expect) || !nums.length) newChapter = n;
        } else if (n === 1 && chapter.number < maxCh) {
          if (comesFirst(nextNums(), 2, expect)) newChapter = chapter.number + 1;
        }
      }
      if (newChapter) {
        addText(stream.slice(pos, at));
        if (newChapter > chapter.number + 1) problems.push({ book: book.id, message: `${book.name}: chapter ${chapter.number + 1} not found` });
        startChapter(newChapter);
        if (n === 1) { chapter.content.push({ type: 'verse', number: 1, text: '' }); expect = 2; pos = at + m[2].length; continue; }
        // the chapter number stands where verse 1 would be ("2 Thus the heavens…"), or alone on its line before "1"
        const after = stream.slice(at + m[2].length, at + m[2].length + 8);
        if (/^\s*\u0001\s*1(?=[\s\p{L}“"‘'(\[])/u.test(after)) { pos = at + m[2].length; continue; }
        chapter.content.push({ type: 'verse', number: 1, text: '' });
        expect = 2; pos = at + m[2].length;
        continue;
      }
      // verses many translations leave out (Mark 9:44 …): a gap over them is expected, also in what follows
      const leftOut = (from, to) => { for (let v = from; v <= to; v++) if (!OFTEN_LEFT_OUT.has(`${book.id}.${chapter?.number}.${v}`)) return false; return from <= to; };
      const nextAfter = (v) => { let x = v + 1; while (leftOut(x, x)) x++; return x; };
      if (n === expect) isVerse = true;
      else if (digits && n > expect && chapter && chapter.content.length && leftOut(expect, n - 1)) isVerse = true;
      else if (digits && n > expect && n <= expect + 2 && chapter && chapter.content.length) {
        // resync after a missed number, but only when the numbers after it carry on from it
        const nums = nextNums();
        if (!nums.length || nums[0] === nextAfter(n)) isVerse = true;
      }
      if (!isVerse) continue;
      addText(stream.slice(pos, at));
      if (!chapter) startChapter(1);
      if (n > expect) {
        const missing = Array.from({ length: n - expect }, (_, i) => expect + i);
        const known = missing.every((v) => OFTEN_LEFT_OUT.has(`${book.id}.${chapter.number}.${v}`));
        problems.push({ book: book.id, omitted: known, message: `${book.name} ${chapter.number}:${expect}${n - 1 > expect ? `–${n - 1}` : ''}` + (known ? '' : ' not found') });
      }
      chapter.content.push({ type: 'verse', number: n, text: '' });
      expect = n + 1;
      pos = at + m[2].length;
    }
    addText(stream.slice(pos));
  }

  const nameId = (line) => (line.length <= 40 && !/\d{2,}/.test(line)
    ? bookIdFromName(line.replace(/^(the\s+)?(book\s+of\s+|gospel\s+(according\s+)?(to\s+)?|first\s+book\s+of\s+)/i, '').replace(/[:.]$/, '')) : null);
  const startsChapterOne = (l) => /^1(?=[\s\p{L}“"‘'(\[]|$)/u.test(l) || (CHAPTER_RE.test(l) && /\b(1|i)\s*$/i.test(l));
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const id = nameId(line);
    if (id && (!book || book.id !== id)) {
      let ok = false;
      for (let j = li + 1; j < Math.min(lines.length, li + 9); j++) {
        if (nameId(lines[j])) break; // a list of book names (table of contents)
        if (startsChapterOne(lines[j])) { ok = true; break; }
      }
      if (ok) { startBook(id, BOOK_BY_ID[id]?.name || line); continue; }
    }
    const ch = line.match(CHAPTER_RE);
    if (ch && book) {
      flush();
      const n = /^\d+$/.test(ch[1]) ? +ch[1] : roman(ch[1].toLowerCase());
      startChapter(n);
      continue;
    }
    if (book) buf.push(line);
  }
  flush();
  for (const b of books) {
    b.chapters = b.chapters.filter((c) => c.content.length);
    for (const c of b.chapters) for (const v of c.content) v.text = v.text.replace(/\s+/g, ' ').trim();
    const exp = BOOK_BY_ID[b.id]?.chapters;
    if (exp && b.chapters.length !== exp) problems.push({ book: b.id, message: `${b.name}: found ${b.chapters.length} of ${exp} chapters` });
  }
  return { books: books.filter((b) => b.chapters.length), problems };
}

/**
 * Something that is not laid out as a Bible (a book, a commentary, notes): keep all of it, readable as a book.
 * Sections follow the running headers of the pages (or every 8 pages), "verses" are paragraphs.
 */
export function splitDocument(pages, title) {
  // spaced capitals in running headers ("t h e  l a w") lose their word gaps; compare them without any spaces
  const squash = (l) => l.replace(/\s{2,}/g, '\u0000').replace(/(?<=\S) (?=\S)/g, (m, i, str) => (/^(\S )+\S$/.test(str) || /(^|\u0000)(\S )+\S(\u0000|$)/.test(str) ? '' : ' ')).replace(/\u0000/g, ' ');
  const key = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const raw = pages.map((t) => String(t || '').split(/\n/).map((l) => l.trim()).filter(Boolean));
  const firsts = raw.map((ls) => (ls[0] && ls[0].length <= 70 && !/^\d+$/.test(ls[0]) ? key(ls[0]) : null));
  const count = {}; for (const f of firsts) if (f) count[f] = (count[f] || 0) + 1;
  const isHeader = (i) => { const f = firsts[i]; if (!f) return false; for (let j = Math.max(0, i - 3); j <= Math.min(raw.length - 1, i + 3); j++) if (j !== i && firsts[j] === f) return true; return false; };
  const global = (f) => count[f] > Math.max(3, raw.length * 0.2); // the book's own title on every other page
  const sections = []; let cur = null;
  raw.forEach((ls0, i) => {
    let ls = ls0.map((l) => l.replace(/\s+/g, ' '));
    const head = isHeader(i) ? firsts[i] : null;
    if (head) ls.shift();
    while (ls.length && /^[-–—\s]*\d{1,4}[-–—\s]*$/.test(ls[ls.length - 1])) ls.pop(); // page number at the bottom
    // a chapter start: its number alone on a line, then a short title
    let start = null;
    if (ls.length > 2 && /^\d{1,3}$/.test(ls[0]) && ls[1].length <= 70 && !/[.,;:]$/.test(ls[1])) { start = ls[1]; ls = ls.slice(2); }
    else while (ls.length && /^[-–—\s]*\d{1,4}[-–—\s]*$/.test(ls[0])) ls.shift();
    if (!ls.length && !start) return;
    let open = !cur;
    if (start) open = true;
    else if (head && !global(head) && cur && head !== cur.key && !(cur.key && (head.startsWith(cur.key) || cur.key.startsWith(head)))) open = true;
    else if (!head && cur && !cur.key && cur.pages >= 8 && !sections.some((x) => x.key)) open = true;
    if (open) {
      const t = start || (head && !global(head) ? squash(ls0[0]) : '');
      cur = { key: start ? key(start) : head && !global(head) ? head : null, title: t, lines: [], pages: 0 };
      sections.push(cur);
    }
    cur.lines.push(...ls); cur.pages++;
  });
  const lens = sections.flatMap((s) => s.lines.map((l) => l.length)).sort((a, b) => a - b);
  const median = lens[Math.floor(lens.length / 2)] || 60;
  const chapters = sections.map((sec, si) => {
    const paras = []; let buf = '';
    for (const l of sec.lines) {
      if (/[-‐]$/.test(buf) && /^\p{Ll}/u.test(l)) buf = buf.replace(/\s*[-‐]$/, '') + l; // word split over two lines
      else buf = buf ? `${buf} ${l}` : l;
      if (/[.!?:"”’)]$/.test(l) && l.length < median * 0.82) { paras.push(buf); buf = ''; }
    }
    if (buf) paras.push(buf);
    const content = [];
    if (sec.title) content.push({ type: 'heading', text: sec.title.charAt(0).toUpperCase() + sec.title.slice(1) });
    paras.forEach((t, i) => content.push({ type: 'verse', number: i + 1, text: t.replace(/(\p{L}) - (\p{Ll})/gu, '$1$2') }));
    return { number: si + 1, content };
  }).filter((c) => c.content.some((x) => x.type === 'verse'));
  chapters.forEach((c, i) => { c.number = i + 1; });
  return { books: chapters.length ? [{ id: 'DOC', name: title, ord: 1, chapters }] : [] };
}

export function samplesForCheck(text) {
  const t = text.replace(/\s+/g, ' ');
  const n = t.length;
  return [t.slice(0, 1500), t.slice(Math.floor(n / 2), Math.floor(n / 2) + 1500), t.slice(Math.max(0, n - 1000))].filter((s) => s.trim());
}

export function parseChapterEdit(raw) {
  // one verse per line: "12 text..."
  const content = [];
  for (const line of String(raw).split(/\n+/)) {
    const m = line.trim().match(/^(\d{1,3})\s+(.+)$/);
    if (m) content.push({ type: 'verse', number: +m[1], text: m[2].trim() });
    else if (line.trim() && content.length) content[content.length - 1].text += ` ${line.trim()}`;
  }
  return content;
}

export { BOOKS };
