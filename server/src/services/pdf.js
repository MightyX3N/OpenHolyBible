import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { bookIdFromName, BOOK_BY_ID, BOOKS } from '../bible/books.js';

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
    t = t.trim(); if (!t || !chapter || !chapter.content.length) return;
    const last = chapter.content[chapter.content.length - 1];
    last.text = last.text ? `${last.text} ${t}` : t;
  };
  function flush() {
    if (!book) { buf = []; return; }
    const stream = buf.join(' ').replace(/\s+/g, ' ');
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
      let isVerse = false;
      if (n === expect) isVerse = true;
      else if (digits && n > expect && n <= expect + 2 && chapter && chapter.content.length) isVerse = true; // resync after a missed number
      else if (digits && n === 1 && chapter && chapter.content.length > 1 && chapter.number < (BOOK_BY_ID[book.id]?.chapters ?? 999)) { addText(stream.slice(pos, at)); pos = at; startChapter(chapter.number + 1); isVerse = true; }
      if (!isVerse) continue;
      addText(stream.slice(pos, at));
      if (!chapter) startChapter(1);
      if (n > expect) problems.push({ book: book.id, message: `${book.name} ${chapter.number}: verse ${expect}${n - 1 > expect ? `–${n - 1}` : ''} not found` });
      chapter.content.push({ type: 'verse', number: n, text: '' });
      expect = n + 1;
      pos = at + m[2].length;
    }
    addText(stream.slice(pos));
  }

  for (const line of lines) {
    if (line.length <= 40 && !/\d{2,}/.test(line)) {
      const id = bookIdFromName(line.replace(/^(the\s+)?(book\s+of\s+|gospel\s+(according\s+)?(to\s+)?|first\s+book\s+of\s+)/i, '').replace(/[:.]$/, ''));
      if (id && (!book || book.id !== id)) { startBook(id, line); continue; }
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
