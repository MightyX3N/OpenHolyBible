// Bible files: USFM, USX, USFX, OSIS and Zefania XML → books of chapters in the shared book format.
// Everything comes from the markup in the file (books, chapters, verses, headings, poetry, notes); nothing is guessed.
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DomUtils } from 'htmlparser2';
import { parseDocument } from 'htmlparser2';
import { BOOKS, BOOK_BY_ID } from '../../bible/books.js';

const require = createRequire(import.meta.url);

// usfm-grammar: the native build on servers; its WebAssembly build where native modules can't be built (the apps)
let usfmParser = null;
async function usfmToUsx(text) {
  if (!usfmParser) {
    try {
      const { USFMParser } = require('usfm-grammar');
      const { XMLSerializer } = require('@xmldom/xmldom');
      usfmParser = (src) => { const p = new USFMParser(src); return { errors: p.errors || [], usx: new XMLSerializer().serializeToString(p.toUSX(true)) }; };
    } catch {
      const fs = await import('node:fs');
      const dir = path.dirname(require.resolve('usfm-grammar-web/package.json'));
      const { USFMParser } = await import(pathToFileURL(path.join(dir, 'dist/bundle.mjs')).href);
      // its loader fetches the .wasm files; in Node they are read from disk
      const realFetch = globalThis.fetch;
      globalThis.fetch = async (u, o) => (/^(https?|data|blob):/.test(String(u)) ? realFetch(u, o) : new Response(fs.readFileSync(String(u).startsWith('file:') ? new URL(String(u)) : String(u)), { headers: { 'content-type': 'application/wasm' } }));
      try { await USFMParser.init(path.join(dir, 'tree-sitter-usfm.wasm'), path.join(dir, 'web-tree-sitter.wasm')); } finally { globalThis.fetch = realFetch; }
      usfmParser = (src) => { const p = new USFMParser(src); const x = p.toUSX(true); return { errors: p.errors || [], usx: typeof x === 'string' ? x : x.outerHTML || String(x) }; };
    }
  }
  return usfmParser(text);
}

// books outside the 66 (USFM codes, in the usual order)
const EXTRA = ['TOB', 'JDT', 'ESG', 'WIS', 'SIR', 'BAR', 'LJE', 'S3Y', 'SUS', 'BEL', '1MA', '2MA', '3MA', '4MA', '1ES', '2ES', 'MAN', 'PS2', 'ODA', 'PSS', 'EZA', '5EZ', '6EZ', 'DAG', 'PS3', '2BA', 'LBA', 'JUB', 'ENO', '1MQ', '2MQ', '3MQ', 'REP', '4BA', 'LAO'];
const EXTRA_NAMES = { TOB: 'Tobit', JDT: 'Judith', ESG: 'Esther (Greek)', WIS: 'Wisdom of Solomon', SIR: 'Sirach', BAR: 'Baruch', LJE: 'Letter of Jeremiah', S3Y: 'Song of the Three Young Men', SUS: 'Susanna', BEL: 'Bel and the Dragon', '1MA': '1 Maccabees', '2MA': '2 Maccabees', '3MA': '3 Maccabees', '4MA': '4 Maccabees', '1ES': '1 Esdras', '2ES': '2 Esdras', MAN: 'Prayer of Manasseh', PS2: 'Psalm 151', DAG: 'Daniel (Greek)', LAO: 'Laodiceans' };
export const ordOf = (id) => BOOK_BY_ID[id]?.ord ?? (EXTRA.includes(id) ? 100 + EXTRA.indexOf(id) : 200);
export const knownBook = (id) => !!BOOK_BY_ID[id] || EXTRA.includes(id);
const defaultName = (id) => BOOK_BY_ID[id]?.name || EXTRA_NAMES[id] || id;

// OSIS book names → USFM codes
const OSIS = { Gen: 'GEN', Exod: 'EXO', Lev: 'LEV', Num: 'NUM', Deut: 'DEU', Josh: 'JOS', Judg: 'JDG', Ruth: 'RUT', '1Sam': '1SA', '2Sam': '2SA', '1Kgs': '1KI', '2Kgs': '2KI', '1Chr': '1CH', '2Chr': '2CH', Ezra: 'EZR', Neh: 'NEH', Esth: 'EST', Job: 'JOB', Ps: 'PSA', Prov: 'PRO', Eccl: 'ECC', Song: 'SNG', Isa: 'ISA', Jer: 'JER', Lam: 'LAM', Ezek: 'EZK', Dan: 'DAN', Hos: 'HOS', Joel: 'JOL', Amos: 'AMO', Obad: 'OBA', Jonah: 'JON', Mic: 'MIC', Nah: 'NAM', Hab: 'HAB', Zeph: 'ZEP', Hag: 'HAG', Zech: 'ZEC', Mal: 'MAL',
  Matt: 'MAT', Mark: 'MRK', Luke: 'LUK', John: 'JHN', Acts: 'ACT', Rom: 'ROM', '1Cor': '1CO', '2Cor': '2CO', Gal: 'GAL', Eph: 'EPH', Phil: 'PHP', Col: 'COL', '1Thess': '1TH', '2Thess': '2TH', '1Tim': '1TI', '2Tim': '2TI', Titus: 'TIT', Phlm: 'PHM', Heb: 'HEB', Jas: 'JAS', '1Pet': '1PE', '2Pet': '2PE', '1John': '1JN', '2John': '2JN', '3John': '3JN', Jude: 'JUD', Rev: 'REV',
  Tob: 'TOB', Jdt: 'JDT', EsthGr: 'ESG', AddEsth: 'ESG', Wis: 'WIS', Sir: 'SIR', Bar: 'BAR', EpJer: 'LJE', PrAzar: 'S3Y', Sus: 'SUS', Bel: 'BEL', '1Macc': '1MA', '2Macc': '2MA', '3Macc': '3MA', '4Macc': '4MA', '1Esd': '1ES', '2Esd': '2ES', PrMan: 'MAN', AddPs: 'PS2', EpLao: 'LAO' };

const markOf = (i) => { let s = ''; i++; while (i > 0) { i--; s = String.fromCharCode(97 + (i % 26)) + s; i = Math.floor(i / 26); } return s; };

/** Collects books, chapters, paragraphs, verses and notes as a file is read. */
export class BibleBuilder {
  constructor() { this.books = []; this.book = null; this.ch = null; this.cur = null; this.problems = []; this.labels = new Map(); }
  startBook(id, name) {
    id = String(id || '').toUpperCase();
    if (!knownBook(id)) { this.book = null; this.ch = null; return false; }
    this.book = this.books.find((b) => b.id === id);
    if (!this.book) { this.book = { id, name: (name || '').trim() || defaultName(id), ord: ordOf(id), chapters: [] }; this.books.push(this.book); }
    this.ch = null; this.cur = null;
    return true;
  }
  bookName(name) { if (this.book && name?.trim()) this.book.name = name.trim(); }
  chapter(n) {
    if (!this.book) return;
    n = +n; if (!n) return;
    this.ch = this.book.chapters.find((c) => c.number === n);
    if (!this.ch) { this.ch = { number: n, blocks: [], notes: {}, nn: 0 }; this.book.chapters.push(this.ch); }
    this.cur = null; this.pendingHeads = [];
  }
  /** start a paragraph: style '' (normal), 'n' (no indent / continues), 'q1'…'q4', 'd', 'b', 'li', 'c' */
  para(style = '') {
    if (!this.ch) { this.pendingStyle = style; return; }
    this.cur = { t: 'p', c: [] }; if (style) this.cur.s = style;
    this.ch.blocks.push(this.cur);
  }
  heading(text, level = 3) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (!this.ch) { (this.preHeads ||= []).push({ text, level }); return; }
    this.ch.blocks.push({ t: 'h', l: level, c: [text] });
    this.cur = null;
  }
  ensure() {
    if (!this.ch) return false;
    if (this.preHeads?.length) { for (const h of this.preHeads) this.ch.blocks.push({ t: 'h', l: h.level, c: [h.text] }); this.preHeads = []; }
    if (!this.cur) this.para(this.pendingStyle || ''), (this.pendingStyle = null);
    return true;
  }
  verse(n) {
    if (!this.ch) return;
    n = parseInt(n, 10); if (!n) return;
    this.ensure();
    const last = this.cur.c[this.cur.c.length - 1];
    if (typeof last === 'string' && last && !/\s$/.test(last)) this.cur.c[this.cur.c.length - 1] = `${last} `;
    this.cur.c.push({ v: n });
  }
  text(t, f = null) {
    if (t == null || !this.ch) return;
    t = String(t).replace(/\s+/g, ' ');
    if (!t) return;
    if (!this.cur) { if (!t.trim()) return; this.ensure(); }
    const c = this.cur.c; const last = c[c.length - 1];
    const lastText = typeof last === 'string' ? last : last?.x != null ? last.x : last?.v != null || last?.br ? ' ' : last?.n != null ? '.' : null;
    if ((lastText == null || /\s$/.test(lastText)) && /^\s/.test(t)) t = t.replace(/^\s+/, '');
    if (!t) return;
    if (!f && typeof last === 'string') c[c.length - 1] += t;
    else if (f && last?.f === f && last.x != null) last.x += t;
    else c.push(f ? { x: t, f } : t);
  }
  lineBreak() { if (this.cur) this.cur.c.push({ br: 1 }); }
  note(caller, runs) {
    if (!this.ch) return;
    runs = (runs || []).filter((r) => (typeof r === 'string' ? r.trim() : r.x?.trim()));
    if (!runs.length) return;
    this.ensure();
    const id = String(++this.ch.nn);
    const m = caller && caller !== '+' && caller !== '-' ? caller : markOf(this.ch.nn - 1);
    this.ch.notes[id] = { m, c: runs };
    const c = this.cur.c; const last = c[c.length - 1];
    if (typeof last === 'string') c[c.length - 1] = last.replace(/\s+$/, '');
    c.push({ n: id });
  }
  finish() {
    for (const b of this.books) {
      b.chapters.sort((a, x) => a.number - x.number);
      for (const ch of b.chapters) {
        delete ch.nn;
        for (const bl of ch.blocks) if (bl.t === 'p') {
          // tidy spaces at the ends of paragraphs
          const c = bl.c;
          while (c.length && typeof c[c.length - 1] === 'string' && !c[c.length - 1].trim()) c.pop();
          if (typeof c[c.length - 1] === 'string') c[c.length - 1] = c[c.length - 1].replace(/\s+$/, '');
          if (typeof c[0] === 'string') c[0] = c[0].replace(/^\s+/, '');
        }
        ch.blocks = ch.blocks.filter((bl) => bl.t !== 'p' || bl.c.length);
        if (!Object.keys(ch.notes).length) ch.notes = {};
      }
      b.chapters = b.chapters.filter((ch) => ch.blocks.some((bl) => bl.t === 'p' && bl.c.some((r) => r?.v != null)));
    }
    this.books = this.books.filter((b) => b.chapters.length).sort((a, b) => a.ord - b.ord);
    this.books.forEach((b, i) => { b.ord = i + 1; });
    return this.books;
  }
}

// paragraph styles
const PARA = { p: '', m: 'n', mi: 'b', pi: 'b', pi1: 'b', pi2: 'b', nb: null, pc: 'c', pm: 'b', pmo: 'b', pmc: 'b', pmr: 'b', cls: 'n', pr: 'c', ph: 'n', ph1: 'n', li: 'li', li1: 'li', li2: 'li', li3: 'li', lim: 'li', d: 'd', b: '', q: 'q1', q1: 'q1', q2: 'q2', q3: 'q3', q4: 'q4', qr: 'q1', qc: 'c', qm: 'q1', qm1: 'q1', qm2: 'q2', qa: 'c', qd: 'd', sp: 'd', po: 'n', lh: 'n', lf: 'n', pb: null };
const HEAD = { s: 3, s1: 3, s2: 3, s3: 3, s4: 3, ms: 2, ms1: 2, ms2: 2, ms3: 3, mr: null, sr: null, r: null, d: null, sd: null, mte: 2, mte1: 2, sp: null, cd: 3 };
// character styles
const CHAR = { it: 'i', bd: 'b', bdit: 'bi', em: 'i', add: 'i', sc: 'sc', nd: 'sc', wj: 'woj', tl: 'i', bk: 'i', sls: 'i', qs: 'i', qac: 'i', no: null, sup: 'sup' };
const SKIP_CHAR = new Set(['fig', 'rq', 'va', 'vp', 'ca', 'cp', 'xt', 'fr', 'xo', 'fv', 'rb', 'jmp']);

/** USFM: turned into USX with usfm-grammar (a full USFM 3 parser), then read like USX */
export async function readUsfm(texts, bb = new BibleBuilder()) {
  for (const src of [].concat(texts)) {
    // word-level markup (\w word|strong="H1234"\w*) carries study data the reader does not use; keeping only the word
    // makes parsing much faster and avoids nesting that some files get wrong
    const clean = String(src).replace(/\\\+?w\s+([^|\\]*?)(?:\|[^\\]*)?\\\+?w\*/g, '$1');
    let out;
    try { out = await usfmToUsx(clean); }
    catch (e) { bb.problems.push({ message: `A USFM file could not be read: ${String(e.message || e).slice(0, 160)}` }); continue; }
    if (out.errors.length) bb.problems.push({ message: `${clean.match(/\\id\s+(\S+)/)?.[1] || 'A book'}: ${out.errors.length} place(s) in the USFM could not be read and were left out.` });
    readUsx(out.usx, bb);
  }
  return bb;
}

// ---------- XML formats ----------
const xml = (src) => parseDocument(String(src), { xmlMode: true, decodeEntities: true });
const a = (el, n) => el?.attribs?.[n] ?? null;
const local = (name) => String(name || '').replace(/^.*:/, '');

/** USX (and the very similar USFX): <book code>, <chapter number>, <para style>, <verse number>, <char style>, <note> */
export function readUsx(texts, bb = new BibleBuilder()) {
  for (const src of [].concat(texts)) {
    const doc = xml(src);
    let inBook = false;
    const walk = (nodes, f = null) => {
      for (const n of nodes || []) {
        if (n.type === 'text') { if (inBook) bb.text(n.data, f); continue; }
        if (n.type !== 'tag') continue;
        const tag = local(n.name); const style = a(n, 'style') || a(n, 'sfm') || '';
        if (tag === 'book') {
          inBook = bb.startBook(a(n, 'code') || a(n, 'id'));
          // the text after the book code often names the translation ("World English Bible (WEB)")
          const label = (n.children || []).filter((c) => c.type === 'text').map((c) => c.data).join(' ').replace(/\S+\.(u?sfm|usx|txt)\b/gi, '').replace(/\s+/g, ' ').trim();
          if (label) bb.labels.set(label, (bb.labels.get(label) || 0) + 1);
          if (n.children?.some((c) => c.type === 'tag')) walk(n.children, f); // USFX keeps the whole book inside <book>
          continue;
        }
        if (!inBook) { walk(n.children, f); continue; }
        if (tag === 'h' || (tag === 'para' && style === 'h')) { bb.bookName(DomUtils.textContent(n)); continue; }
        if (tag === 'id' || tag === 'ide' || tag === 'toc' || tag === 'rem' || tag === 'cl' || tag === 'figure' || tag === 'fig' || tag === 'ref' && false) continue;
        if (tag === 'chapter' || tag === 'c') { if (a(n, 'number') || a(n, 'id')) bb.chapter(a(n, 'number') || a(n, 'id')); continue; }
        if (tag === 'verse' || tag === 'v') { if (a(n, 'number') || a(n, 'id')) bb.verse(a(n, 'number') || a(n, 'id')); continue; }
        if (tag === 've') continue;
        if (tag === 'note' || tag === 'f' || tag === 'x') {
          const st = style || (tag === 'x' ? 'x' : 'f');
          if (st.startsWith('x')) continue; // cross references are left out
          const runs = [];
          const nw = (nodes2, ff = null) => { for (const c of nodes2 || []) { if (c.type === 'text') { const t = c.data.replace(/\s+/g, ' '); if (t) runs.push(ff ? { x: t, f: ff } : t); continue; } if (c.type !== 'tag') continue; const cs = a(c, 'style') || local(c.name); if (['fr', 'xo', 'fv'].includes(cs)) continue; nw(c.children, { fq: 'i', fqa: 'i', fk: 'b', it: 'i', bd: 'b', nd: 'sc', add: 'i' }[cs] || ff); } };
          nw(n.children);
          if (typeof runs[0] === 'string') runs[0] = runs[0].replace(/^\s+/, '');
          bb.note(a(n, 'caller') && !['+', '-'].includes(a(n, 'caller')) ? a(n, 'caller') : null, runs);
          continue;
        }
        if (tag === 'optbreak' || tag === 'br') { bb.lineBreak(); continue; }
        // USFX writes the paragraph markers as their own elements (<p>, <q level="2">, <s>, <d>)
        const pstyle = tag === 'para' ? style : ['p', 'q', 'qs', 'd', 's', 'ms', 'mt', 'li', 'b', 'm', 'pi', 'mi', 'nb', 'pc'].includes(tag) ? (tag === 'q' ? `q${a(n, 'level') || 1}` : tag === 'p' ? (a(n, 'sfm') || 'p') : tag) : null;
        if (pstyle != null) {
          if (/^(mt\d?|imt\d?|is\d?|ip|ipi|im|io\d?|iot|ili|imq|ie|rem|toc\d?|h)$/.test(pstyle)) continue; // titles and introductions
          if (HEAD[pstyle] !== undefined || /^s\d?$/.test(pstyle) || /^ms\d?$/.test(pstyle)) {
            if (pstyle === 'd') { bb.para('d'); walk(n.children, f); bb.cur = null; continue; }
            if (HEAD[pstyle] === null) continue;
            bb.heading(DomUtils.textContent(n), HEAD[pstyle] || 3);
            continue;
          }
          const st = PARA[pstyle];
          if (pstyle === 'b') { bb.cur = null; continue; }
          if (st !== null) bb.para(st ?? '');
          walk(n.children, f);
          continue;
        }
        if (tag === 'char' || CHAR[tag] !== undefined || tag === 'w' || tag === 'wj' || tag === 'add' || tag === 'nd') {
          const cs = tag === 'char' ? style : tag;
          if (SKIP_CHAR.has(cs)) continue;
          walk(n.children, CHAR[cs] !== undefined ? CHAR[cs] || f : f);
          continue;
        }
        walk(n.children, f);
      }
    };
    walk(doc.children);
  }
  return bb;
}

/** OSIS XML (Sword, open-bibles) */
export function readOsis(src, bb = new BibleBuilder()) {
  const doc = xml(src);
  let inBook = false; let inVerse = false;
  const walk = (nodes, f = null) => {
    for (const n of nodes || []) {
      if (n.type === 'text') { if (inBook && (inVerse || bb.cur)) bb.text(n.data, f); continue; }
      if (n.type !== 'tag') continue;
      const tag = local(n.name); const type = a(n, 'type') || '';
      if (tag === 'header') continue;
      if (tag === 'div' && type === 'book') { inBook = bb.startBook(OSIS[a(n, 'osisID')] || ''); walk(n.children, f); inBook = false; continue; }
      if (!inBook) { walk(n.children, f); continue; }
      if (tag === 'chapter') {
        if (a(n, 'eID')) continue;
        const id = a(n, 'osisID') || a(n, 'sID') || ''; const num = id.split('.')[1]; if (num) bb.chapter(num);
        walk(n.children, f); continue;
      }
      if (tag === 'verse') {
        if (a(n, 'eID')) { inVerse = false; continue; }
        const id = a(n, 'osisID') || a(n, 'sID') || ''; const parts = id.split(' ')[0].split('.');
        if (parts[1] && (!bb.ch || bb.ch.number !== +parts[1])) bb.chapter(parts[1]);
        if (parts[2]) { bb.verse(parts[2]); inVerse = true; }
        if (n.children?.length) { walk(n.children, f); inVerse = false; }
        continue;
      }
      if (tag === 'title') {
        if (type === 'main' || type === 'runningHead' || a(n, 'short')) continue;
        if (type === 'psalm' || a(n, 'canonical') === 'true') { bb.para('d'); walk(n.children, f); bb.cur = null; continue; }
        if (type === 'chapter') continue;
        bb.heading(DomUtils.textContent(n), 3); continue;
      }
      if (tag === 'note') {
        if (type === 'crossReference') continue;
        const runs = []; const nw = (ns, ff = null) => { for (const c of ns || []) { if (c.type === 'text') { const t = c.data.replace(/\s+/g, ' '); if (t) runs.push(ff ? { x: t, f: ff } : t); } else if (c.type === 'tag' && !['reference', 'catchWord'].includes(local(c.name)) || local(c.name) === 'catchWord') nw(c.children, local(c.name) === 'catchWord' || local(c.name) === 'hi' && a(c, 'type') === 'italic' ? 'i' : ff); } };
        nw(n.children);
        if (typeof runs[0] === 'string') runs[0] = runs[0].replace(/^\s+/, '');
        bb.note(a(n, 'n'), runs); continue;
      }
      if (tag === 'p') { bb.para(''); walk(n.children, f); bb.cur = null; continue; }
      if (tag === 'lg') { walk(n.children, f); bb.cur = null; continue; }
      if (tag === 'l') { if (a(n, 'eID')) { bb.cur = null; continue; } bb.para(`q${Math.min(4, +(a(n, 'level') || 1))}`); if (n.children?.length) { walk(n.children, f); bb.cur = null; } continue; }
      if (tag === 'item') { bb.para('li'); walk(n.children, f); bb.cur = null; continue; }
      if (tag === 'lb') { if (bb.cur) bb.lineBreak(); continue; }
      if (tag === 'milestone') { if (type === 'x-p' || type === 'pilcrow') bb.para(''); continue; }
      if (tag === 'hi') { walk(n.children, { italic: 'i', bold: 'b', 'small-caps': 'sc', super: 'sup', emphasis: 'i' }[type] || f); continue; }
      if (tag === 'divineName') { walk(n.children, 'sc'); continue; }
      if (tag === 'transChange') { walk(n.children, 'i'); continue; }
      if (tag === 'q' && a(n, 'who') === 'Jesus') { walk(n.children, 'woj'); continue; }
      if (tag === 'reference' || tag === 'rdg') continue;
      walk(n.children, f);
    }
  };
  walk(doc.children);
  return bb;
}

/** Zefania XML: <BIBLEBOOK bnumber bname><CHAPTER cnumber><VERS vnumber>text<NOTE>…</NOTE></VERS> */
export function readZefania(src, bb = new BibleBuilder()) {
  const doc = xml(src);
  for (const book of DomUtils.findAll((e) => e.name?.toUpperCase() === 'BIBLEBOOK', doc.children)) {
    const nr = +a(book, 'bnumber');
    const id = nr >= 1 && nr <= 66 ? BOOKS[nr - 1].id : nr >= 67 ? EXTRA[nr - 67] : null;
    if (!id || !bb.startBook(id, a(book, 'bname') || a(book, 'bsname'))) continue;
    for (const ch of (book.children || []).filter((c) => c.name?.toUpperCase() === 'CHAPTER')) {
      bb.chapter(a(ch, 'cnumber'));
      bb.para('');
      for (const v of ch.children || []) {
        const tag = v.name?.toUpperCase();
        if (tag === 'CAPTION') { bb.heading(DomUtils.textContent(v), 3); continue; }
        if (tag === 'PROLOG' || tag === 'REMARK') continue;
        if (tag !== 'VERS') continue;
        bb.verse(a(v, 'vnumber'));
        const walk = (ns, f = null) => {
          for (const n of ns || []) {
            if (n.type === 'text') { bb.text(n.data, f); continue; }
            if (n.type !== 'tag') continue;
            const t = n.name.toUpperCase();
            if (t === 'NOTE') { bb.note(null, [DomUtils.textContent(n).replace(/\s+/g, ' ').trim()]); continue; }
            if (t === 'BR') { bb.lineBreak(); continue; }
            if (t === 'STYLE') { const fs = (a(n, 'fs') || a(n, 'css') || '').toLowerCase(); walk(n.children, /italic/.test(fs) ? 'i' : /bold/.test(fs) ? 'b' : /super/.test(fs) ? 'sup' : /divine|small/.test(fs) ? 'sc' : f); continue; }
            if (t === 'GRAM' || t === 'GR') { walk(n.children, f); continue; }
            if (t === 'XREF' || t === 'MEDIA') continue;
            walk(n.children, f);
          }
        };
        walk(v.children);
      }
    }
  }
  return bb;
}

/** What kind of Bible file is this text? */
export function sniffBibleText(text) {
  const head = String(text).slice(0, 4000);
  if (/\\id\s+[A-Z0-9]{3}/.test(head)) return 'usfm';
  if (/<usx[\s>]/i.test(head)) return 'usx';
  if (/<usfx[\s>]/i.test(head)) return 'usfx';
  if (/<osis[\s>]/i.test(head)) return 'osis';
  if (/<XMLBIBLE[\s>]/i.test(head)) return 'zefania';
  return null;
}

/** Bible file(s) → {format, books, title, language}. files: [{name, text}] */
export async function readBibleFiles(files) {
  const bb = new BibleBuilder();
  let format = null; let title = null; let language = null;
  for (const f of files) {
    const kind = sniffBibleText(f.text);
    if (!kind) continue;
    format ??= kind;
    if (kind === 'usfm') await readUsfm(f.text, bb);
    else if (kind === 'usx' || kind === 'usfx') readUsx(f.text, bb);
    else if (kind === 'osis') {
      readOsis(f.text, bb);
      const doc = String(f.text).slice(0, 30000);
      const work = doc.match(/osisIDWork="([^"]+)"/)?.[1];
      const w = work && doc.match(new RegExp(`<work[^>]*osisWork="${work.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>([\\s\\S]*?)</work>`))?.[1];
      const t = (w || doc).match(/<title>([^<]+)<\/title>/)?.[1]?.trim();
      // some files name the work after a source file or a part of the Bible: not a title
      if (t && !/[/\\]|\.(usfm|sfm|xml)$|^(old|new) testament$/i.test(t)) title ??= t;
      const lang = doc.match(/xml:lang="([^"]+)"/)?.[1];
      if (lang && lang !== 'und') language ??= lang;
    } else if (kind === 'zefania') {
      readZefania(f.text, bb);
      const head = String(f.text).slice(0, 20000);
      title ??= head.match(/biblename="([^"]+)"/)?.[1] || head.match(/<title>([^<]+)<\/title>/)?.[1]?.trim() || null;
      language ??= head.match(/<language>([^<]+)<\/language>/)?.[1]?.trim() || null;
    }
  }
  if (!format) return null;
  // the name most book files give the translation
  if (!title && bb.labels.size) { const [best, n] = [...bb.labels.entries()].sort((x, y) => y[1] - x[1])[0]; if (n >= Math.min(3, bb.books.length) && best.length <= 80) title = best; }
  return { format, kind: 'bible', title, language, books: bb.finish(), problems: bb.problems };
}
