// A PDF that is a book (not laid out as a Bible) → chapters in the shared book format.
// Chapters come from the PDF's own bookmarks (outline) when it has them; headings, paragraphs, italics and footnotes
// come from the text layout: font sizes, font names, positions and indents. Running headers and page numbers are left out.

const ITALIC = /italic|oblique|-it$|-ital/i;
const BOLD = /bold|black|heavy|semibold|demi/i;
const SMALLCAPS = /(^|[-+,])(sc|smallcaps|caps)$|smcp|smallcap|-sc$|sc$/i;

/** Every page as lines of styled runs: {y, x, x2, size, text, runs:[{t, f}], sup:[{at, mark}]} */
export async function readLayout(doc, onPage = () => {}) {
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    let fonts = {};
    try { await page.getOperatorList(); } catch {}
    const fontName = (id) => { if (fonts[id] !== undefined) return fonts[id]; let n = ''; try { n = page.commonObjs.get(id)?.name || ''; } catch {} fonts[id] = n.replace(/^[A-Z]{6}\+/, ''); return fonts[id]; };
    const items = [];
    for (const it of tc.items) {
      if (!('str' in it) || it.str === '') continue;
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 0;
      items.push({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width, size, font: fontName(it.fontName) });
    }
    // group into lines: same baseline (superscripts sit a little higher but belong to the line)
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      // a small mark a little above the baseline (a note number) belongs to the line; other text only when on the same baseline
      const near = (l) => { const small = it.size < l.size * 0.8 && it.s.trim().length <= 3; return Math.abs(l.y - it.y) < (small ? l.size * 0.5 : Math.min(l.size, it.size) * 0.4); };
      const ln = lines.find(near);
      if (ln) { ln.items.push(it); if (it.size > ln.size) { ln.size = it.size; ln.y = it.y; } ln.x2 = Math.max(ln.x2, it.x + it.w); }
      else lines.push({ y: it.y, x: it.x, x2: it.x + it.w, size: it.size, items: [it] });
    }
    // a note number set higher than its line can end up as a line of its own: it belongs to the line just below it
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l.items.every((it) => /^\s*[\d*†‡§]{0,3}\s*$/.test(it.s)) || !l.items.some((it) => /[\d*†‡§]/.test(it.s))) continue;
      const below = lines.find((m) => m !== l && m.y < l.y && l.y - m.y < m.size * 0.9 && m.size > l.size * 1.2 && l.x >= m.x - 2 && l.x <= m.x2 + 2);
      if (below) { below.items.push(...l.items); lines.splice(i, 1); i--; }
    }
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      const main = Math.max(...l.items.map((i) => i.size));
      l.size = main;
      l.runs = []; l.sup = [];
      let prev = null; let text = '';
      // spaces are judged by the gap between words, not by space characters: some files put a space of no width
      // between letters of one word ("prefac" " " "e") and leave out the spaces between words elsewhere
      for (const it of l.items.filter((i) => i.s.trim())) {
        const isSup = it.size < main * 0.8 && it.y > l.y + main * 0.2 && /^\s*[\d*†‡§]{1,3}\s*$/.test(it.s);
        // a space when there is a visible gap; letters of one word are often separate pieces
        const gap = prev ? it.x - (prev.x + prev.w) : 0;
        // small capitals are set with extra space between letters, so a word needs a wider gap there
        const tracked = SMALLCAPS.test(it.font) && SMALLCAPS.test(prev?.font || '');
        const needSpace = prev && !/\s$/.test(text) && !/^\s/.test(it.s) && gap > Math.min(it.size, prev.size) * (tracked ? 0.3 : 0.15);
        if (needSpace) { text += ' '; l.runs.push({ t: ' ', f: null }); }
        if (isSup) { l.sup.push({ at: text.length, mark: it.s.trim() }); prev = it; continue; }
        const f = ITALIC.test(it.font) ? (BOLD.test(it.font) ? 'bi' : 'i') : BOLD.test(it.font) ? 'b' : SMALLCAPS.test(it.font) && /\p{Ll}/u.test(it.s) ? 'sc' : null;
        l.runs.push({ t: it.s, f }); text += it.s; prev = it;
      }
      // "m e r e  c h r i s t i a n i t y": letter-spaced capitals
      if (/^(\S ){3,}\S/.test(text.trim())) text = text.trim().split(/\s{2,}| (?=\S{2,})/).map((w) => w.replace(/ /g, '')).join(' ');
      l.text = text.replace(/\s+/g, ' ').trim();
      l.x = l.items[0].x;
      delete l.items;
    }
    pages.push({ n: p, w: vp.width, h: vp.height, lines: lines.filter((l) => l.text) });
    onPage(p, doc.numPages);
  }
  return pages;
}

/** The outline as a flat list {title, page (1-based), level} */
export async function readOutline(doc) {
  const out = [];
  let ol = null; try { ol = await doc.getOutline(); } catch {}
  const walk = async (items, level) => {
    for (const it of items || []) {
      let page = null;
      try { const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest; if (dest?.[0]) page = (await doc.getPageIndex(dest[0])) + 1; } catch {}
      if (page) out.push({ title: String(it.title || '').replace(/\s+/g, ' ').trim(), page, level });
      await walk(it.items, level + 1);
    }
  };
  await walk(ol, 1);
  return out;
}

const mode = (arr) => { const m = new Map(); for (const a of arr) m.set(a, (m.get(a) || 0) + 1); let best = null; let n = 0; for (const [k, v] of m) if (v > n) { best = k; n = v; } return best; };
const norm = (s) => s.toLowerCase().replace(/[^\p{L}]/gu, '');
// "the law of human nature" (written in a small-caps font) → "The Law of Human Nature".
// Short joining words stay small when the title is English; other words get a capital.
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'so', 'the', 'to', 'up', 'yet', 'with', 'from', 'into']);
function titleCase(s) {
  if (/\p{Lu}/u.test(s)) return s;
  // the first letter of each word, also after an opening quote or bracket ("‘cardinal virtues’")
  return s.split(' ').map((w, i) => (i === 0 || !MINOR.has(w) ? w.replace(/\p{L}/u, (c) => c.toUpperCase()) : w)).join(' ');
}

/**
 * pages from readLayout + outline → {chapters:[{number, title, level, blocks, notes}]}
 */
export function buildBook(pages, outline = []) {
  const all = pages.flatMap((p) => p.lines);
  if (!all.length) return { chapters: [] };
  const charsBy = new Map();
  for (const l of all) { const k = Math.round(l.size * 2) / 2; charsBy.set(k, (charsBy.get(k) || 0) + l.text.length); }
  const body = [...charsBy.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const lineGap = mode(pages.flatMap((p) => p.lines.slice(1).map((l, i) => Math.round((p.lines[i].y - l.y) * 2) / 2)).filter((g) => g > body * 0.8 && g < body * 2.5)) || body * 1.3;

  // words split by the typesetter's letter spacing in small capitals ("par ts", "vir tues"): joined again when the whole
  // word is used in the book's own text and the loose piece is not
  const vocab = new Set();
  for (const l of all) if (Math.abs(l.size - body) < 0.6) for (const w of l.text.toLowerCase().match(/\p{L}+/gu) || []) vocab.add(w);
  const rejoin = (t) => t.split(' ').reduce((out, w) => {
    const prev = out[out.length - 1]; const bare = (x) => x.toLowerCase().replace(/[^\p{L}]/gu, '');
    if (prev && bare(w) && !vocab.has(bare(w)) && vocab.has(bare(prev) + bare(w))) out[out.length - 1] = prev + w; else out.push(w);
    return out;
  }, []).join(' ');
  for (const l of all) if (l.runs?.some((r) => r.f === 'sc') || l.size > body * 1.1) { l.text = rejoin(l.text); }

  // running headers and footers: lines at the very top or bottom of a page, printed at the same place and size on many pages
  // (the book's title, the chapter's title, the page number), or the same short text on many pages
  const edge = (p, l) => l.y > p.h * 0.86 || l.y < p.h * 0.14;
  const edgeKey = (l) => norm(l.text).replace(/\d+/g, '');
  const counts = new Map(); const spots = new Map();
  const spotKey = (l) => `${Math.round(l.y / 2)}|${Math.round(l.size * 2)}`;
  for (const p of pages) {
    const seen = new Set();
    for (const l of p.lines) {
      if (!edge(p, l)) continue;
      const k = edgeKey(l); if (k) counts.set(k, (counts.get(k) || 0) + 1);
      const sk = spotKey(l); if (!seen.has(sk)) { seen.add(sk); spots.set(sk, (spots.get(sk) || 0) + 1); }
    }
  }
  const many = Math.max(3, pages.length * 0.15);
  for (const p of pages) {
    p.lines = p.lines.filter((l) => {
      if (!edge(p, l)) return true;
      if (/^[\divxlc\s.\-–—]+$/i.test(l.text) && l.text.length <= 12) return false; // a page number ("2 1", "xii")
      if (l.text.length < 90 && Math.abs(l.size - body) > 0.3 && (spots.get(spotKey(l)) || 0) >= many) return false;
      const k = edgeKey(l);
      return !(k && counts.get(k) >= Math.max(3, pages.length * 0.05) && l.text.length < 90);
    });
  }

  // footnotes: smaller lines at the bottom of a page that start with a mark ("1 See …") and the lines that follow them
  for (const p of pages) {
    p.notes = {};
    const ls = p.lines; let i = ls.length - 1;
    // walk up from the bottom while lines are small
    while (i >= 0 && ls[i].size < body * 0.92 && ls[i].y < p.h * 0.5) i--;
    const foot = ls.slice(i + 1);
    if (foot.length && /^[\d*†‡§]{1,3}\s?\S/.test(foot[0].text)) {
      let cur = null;
      for (const l of foot) {
        const m = l.text.match(/^([\d*†‡§]{1,3})\s?(.*)$/);
        if (m && (!cur || /^\d+$/.test(m[1]))) { cur = m[1]; p.notes[cur] = m[2]; } else if (cur) p.notes[cur] += ` ${l.text}`;
      }
      p.lines = ls.slice(0, i + 1);
    }
  }

  // ---- where chapters start ----
  const starts = []; // {page, lineIdx, title, level}
  const headingLines = (p) => {
    // the large lines at the top of a page (a chapter's number and title)
    const out = [];
    for (const [i, l] of p.lines.entries()) {
      if (l.size >= body * 1.12 || (i < 3 && l.size >= body * 1.04 && l.runs.every((r) => r.f === 'sc' || !/\p{L}/u.test(r.t)))) out.push(i); else if (l.size < body * 1.04) break;
    }
    return out;
  };
  // the PDF's own title page, contents and publisher pages are not part of the reading: the reader makes its own.
  // Their children move up one level ("Contents" often holds every chapter in its bookmarks).
  const SKIP = /^(title( page)?|half[- ]title|contents|table of contents|cover|copyright( page| notice)?|credits|about the publisher|(other )?books by .*|also by .*|also available.*|indhold(sfortegnelse)?|titelblad|omslag|kolofon|inhalt|inhaltsverzeichnis)$/i;
  const ols = [];
  { const drop = []; // levels of dropped entries still open
    for (const o of outline.filter((x) => x.page >= 1 && x.page <= pages.length)) {
      while (drop.length && o.level <= drop[drop.length - 1]) drop.pop();
      if (SKIP.test(o.title.trim())) { drop.push(o.level); continue; }
      ols.push({ ...o, level: Math.max(1, o.level - drop.length) });
    } }
  // pages that belong to a left-out entry are not read at all
  const skipPages = new Set();
  { const all = outline.filter((x) => x.page >= 1 && x.page <= pages.length).sort((a, b) => a.page - b.page);
    all.forEach((o, i) => { if (!SKIP.test(o.title.trim())) return; const next = all.slice(i + 1).find((x) => x.page > o.page); const end = next ? next.page - 1 : pages.length; for (let pn = o.page; pn <= end; pn++) if (!all.some((x) => x.page === pn && !SKIP.test(x.title.trim()))) skipPages.add(pn); }); }
  if (ols.length >= 2) {
    for (const o of ols) {
      const p = pages[o.page - 1];
      const hs = headingLines(p).map((i) => p.lines[i]).filter((l) => !/^[\divxlc]{1,4}$/i.test(l.text) && norm(l.text) !== norm(o.title));
      // the outline often says "Chapter One" while the page has the real title
      const pageTitle = hs.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();
      let title = o.title; let kicker = null;
      // "Chapter One" in the bookmarks and the real title on the page: the contents get both, the page shows "Chapter One" over the title
      if (pageTitle && norm(pageTitle) !== norm(o.title) && pageTitle.length <= 120 && /^(chapter|book|part|kapitel|del|bog)\b/i.test(o.title)) { kicker = o.title; title = `${o.title}: ${titleCase(pageTitle)}`; }
      starts.push({ page: o.page, line: 0, title, level: o.level, kicker });
    }
  } else {
    // no bookmarks: a page that begins with big text begins a chapter
    const sizes = [...new Set(all.filter((l) => l.size >= body * 1.25 && l.text.length <= 90).map((l) => Math.round(l.size)))].sort((a, b) => b - a);
    for (const p of pages) {
      const hs = headingLines(p);
      if (!hs.length || p.lines[hs[0]].size < body * 1.25) continue;
      const big = hs.map((i) => p.lines[i]);
      const lvl = Math.min(3, 1 + sizes.indexOf(Math.round(Math.max(...big.map((l) => l.size)))));
      starts.push({ page: p.n, line: 0, title: titleCase(big.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim()).slice(0, 120), level: Math.max(1, lvl) });
    }
    if (!starts.length || starts[0].page > 1) starts.unshift({ page: 1, line: 0, title: null, level: 1 });
  }
  // several bookmarks on one page: keep the last (they point at the same text)
  const uniq = [];
  for (const s of starts) { if (uniq.length && uniq[uniq.length - 1].page === s.page) uniq[uniq.length - 1] = { ...s, level: Math.min(s.level, uniq[uniq.length - 1].level) }; else uniq.push(s); }
  if (uniq[0]?.page > 1 && ![...Array(uniq[0].page - 1).keys()].every((i) => skipPages.has(i + 1))) uniq.unshift({ page: 1, line: 0, title: null, level: 1 });

  // ---- chapters ----
  const chapters = [];
  uniq.forEach((s, si) => {
    const end = si + 1 < uniq.length ? uniq[si + 1].page - 1 : pages.length;
    const blocks = []; const notes = {}; const pend = {}; let nn = 0; let cur = null; let para = 0;
    let prevLine = null; let prevPage = null;
    for (let pn = s.page; pn <= end; pn++) {
      if (skipPages.has(pn)) continue;
      const p = pages[pn - 1];
      // margins differ between left and right hand pages
      const bl = p.lines.filter((l) => Math.abs(l.size - body) < 0.6);
      const left = mode(bl.map((l) => Math.round(l.x))) ?? 0;
      const right = Math.max(...bl.map((l) => Math.round(l.x2)), 0);
      const heads = pn === s.page ? new Set(headingLines(p)) : new Set();
      p.lines.forEach((l, li) => {
        if (heads.has(li)) {
          const t = titleCase(l.text);
          // the chapter's number over its title: kept as the small line over the title, not as text
          if (/^[\divxlc]{1,4}$/i.test(l.text)) { if (!s.kicker) s.kicker = l.text; cur = null; return; }
          const last = blocks[blocks.length - 1];
          if (last?.t === 'h' && last.l <= 2 && prevLine && heads.has(li - 1)) last.c[0] += ` ${t}`; // a title over two lines
          else blocks.push({ t: 'h', l: s.level >= 2 ? 2 : 1, c: [t] });
          cur = null; prevLine = l; return;
        }
        // a heading inside the chapter
        if (l.size >= body * 1.15 && l.text.length <= 100) { blocks.push({ t: 'h', l: 3, c: [titleCase(l.text)] }); cur = null; prevLine = l; prevPage = pn; return; }
        const indent = l.x - left;
        const gap = prevLine && prevPage === pn ? prevLine.y - l.y : lineGap;
        const prevShort = prevLine && prevLine.x2 < right - body * 2;
        const quote = indent > body * 1.6 && l.x2 < right - body * 1.2;
        const startNew = !cur || (indent > body * 0.6 && indent < body * 3 && !quote) || gap > lineGap * 1.45 || (prevShort && /[.!?:"”’)]$/.test(prevLine.text)) || (quote !== (cur?.s === 'b'));
        if (startNew) { cur = { t: 'p', c: [{ v: ++para }] }; if (quote) cur.s = 'b'; blocks.push(cur); }
        else {
          // join with the line before: drop the hyphen of a word split over two lines
          const lastI = cur.c.length - 1; const last = cur.c[lastI];
          const lt = typeof last === 'string' ? last : last?.x;
          if (lt != null && /[-‐]$/.test(lt) && /^\p{Ll}/u.test(l.text)) { if (typeof last === 'string') cur.c[lastI] = lt.slice(0, -1); else last.x = lt.slice(0, -1); }
          else if (lt != null && !/[\s—–]$/.test(lt)) cur.c.push(' ');
        }
        // runs, with note marks where the superscripts were
        let at = 0; const sups = [...l.sup];
        for (const r of l.runs) {
          while (sups.length && sups[0].at <= at + r.t.length && sups[0].at >= at) {
            const s0 = sups.shift(); const cut = s0.at - at;
            push(cur, r.t.slice(0, cut), r.f);
            const text = p.notes[s0.mark];
            if (text) { const id = String(++nn); notes[id] = { m: s0.mark, c: [text] }; cur.c.push({ n: id }); }
            else { const id = String(++nn); notes[id] = { m: s0.mark, c: [] }; cur.c.push({ n: id }); (pend[s0.mark] ||= []).push(id); } // an endnote, found further down
            r.t = r.t.slice(cut); at = s0.at;
          }
          // a note sign set in the text at full size ("view.*") with its note at the foot of the page
          const sym = Object.keys(p.notes).find((k) => /^[*†‡§]$/.test(k) && r.t.includes(k));
          if (sym && !p.notes[sym]._used) {
            const cut = r.t.indexOf(sym); push(cur, r.t.slice(0, cut), r.f);
            const id = String(++nn); notes[id] = { m: sym, c: [p.notes[sym]] }; cur.c.push({ n: id });
            p.notes = { ...p.notes }; Object.defineProperty(p.notes, sym, { value: p.notes[sym], enumerable: false }); // used once
            push(cur, r.t.slice(cut + 1), r.f); at += r.t.length; continue;
          }
          push(cur, r.t, r.f); at += r.t.length;
        }
        prevLine = l; prevPage = pn;
      });
    }
    // the chapter's title is its first heading
    let title = s.title;
    if (!title) title = blocks.find((b) => b.t === 'h' && b.l <= 2)?.c[0] || null;
    // endnotes at the end of the chapter: a line with only the note's number, then its text
    const plain = (b) => (b.c || []).map((r) => (typeof r === 'string' ? r : r.x || '')).join('').replace(/\s+/g, ' ').trim();
    if (Object.keys(pend).length) {
      let open = null; const drop = new Set();
      blocks.forEach((b, i) => {
        if (b.t !== 'p') { open = null; return; }
        const t = plain(b); const m = t.match(/^([\d*†‡§]{1,3})(?:\s+(.*))?$/);
        if (m && pend[m[1]]?.length) { open = pend[m[1]].shift(); drop.add(i); if (m[2]) notes[open].c.push(m[2]); return; }
        if (open && (notes[open].c.join(' ').length < 400)) { notes[open].c.push(t); drop.add(i); return; }
        open = null;
      });
      for (const i of [...drop].sort((x, y) => y - x)) blocks.splice(i, 1);
      for (const [id, n] of Object.entries(notes)) if (!n.c.length) { delete notes[id]; for (const b of blocks) if (b.c) b.c = b.c.filter((r) => r?.n !== id); }
      for (const n of Object.values(notes)) n.c = [n.c.join(' ')];
    }
    // the small line over the chapter's first heading ("Chapter One", "4")
    if (s.kicker) {
      const hi = blocks.findIndex((b) => b.t === 'h' && b.l <= 2);
      if (hi >= 0 && hi <= 1) {
        // "Book One Right and Wrong …" on the page: the title without the words already in the small line
        const h = blocks[hi]; const words = s.kicker.split(/\s+/).length; const ws = String(h.c[0]).split(/\s+/);
        if (norm(ws.slice(0, words).join(' ')) === norm(s.kicker)) { const rest = ws.slice(words).join(' ').trim(); if (rest) h.c[0] = rest; else blocks.splice(hi, 1); }
        blocks.splice(hi, 0, { t: 'h', l: 1, s: 'k', c: [s.kicker] });
      }
    }
    if (blocks.some((b) => b.t === 'p' || b.t === 'h')) chapters.push({ title, level: s.level, blocks: blocks.map(tidyBlock), notes });
  });
  chapters.forEach((c, i) => { c.number = i + 1; });
  return { chapters };
}

function push(p, t, f) {
  if (!t) return;
  const c = p.c; const last = c[c.length - 1];
  if (!f && typeof last === 'string') c[c.length - 1] = last + t;
  else if (f && last?.f === f && last.x != null) last.x += t;
  else c.push(f ? { x: t, f } : t);
}
function tidyBlock(b) {
  if (b.t !== 'p') return b;
  const out = [];
  for (const r of b.c) {
    if (typeof r === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += r;
    else out.push(r);
  }
  b.c = out.map((r) => (typeof r === 'string' ? r.replace(/\s+/g, ' ') : r.x != null ? { ...r, x: r.x.replace(/\s+/g, ' ') } : r));
  return b;
}
