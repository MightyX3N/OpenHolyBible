// A PDF that is a printed Bible → books, chapters, verses, headings, poetry and footnotes in the shared book format.
// The pages are read the way a person reads them: book titles and chapter numbers are the large print, verse numbers are
// the small numbers set in their own style, columns are read one after the other, running heads and printer's marks are
// left out, and the lettered notes at the foot of a page are linked to their letters in the text.
// What is found is checked against the number of verses in every chapter of the Bible.
import { BibleBuilder } from './bible.js';
import { bookIdFromName, BOOK_BY_ID, VERSES, OFTEN_LEFT_OUT } from '../../bible/books.js';

const ITALIC = /italic|oblique|-it$|-ital|kursiv/i;
const BOLD = /bold|black|heavy|semibold|demi/i;
// "BibleSerif615-Regular" and "BibleSerif615-Bold" are one family; "BibleSans3-Semibold" is another
const family = (f) => String(f || '').replace(/[-,_ ]?(bold|semibold|demibold|italic|oblique|regular|medium|light|black|heavy|book|roman|it|mt|ps)+$/gi, '').replace(/[-,_ ](bold|italic|regular|semibold)+/gi, '');

/** Every page as text pieces with position, size and font. */
export async function readItems(doc, onPage = () => {}) {
  const pages = [];
  let labels = null; try { labels = await doc.getPageLabels(); } catch {}
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    let ops = null; try { ops = await page.getOperatorList(); } catch {}
    const sc = smallCapsOf(ops);
    const names = {};
    const fontName = (id) => {
      if (names[id] === undefined) { let n = ''; try { n = page.commonObjs.get(id)?.name || ''; } catch {} names[id] = n.replace(/^[A-Z]{6}\+/, ''); }
      return names[id];
    };
    const items = [];
    // the drawn glyphs as one string, to find each text piece in (they come in the same order)
    let S = ''; const owner = [];
    for (let g = 0; g < sc.glyphs.length; g++) for (const ch of sc.glyphs[g].u) { S += ch; owner.push(g); }
    let cursor = 0;
    for (const it of tc.items) {
      if (!('str' in it) || it.str === '') continue;
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 0;
      const item = { s: it.str, x: it.transform[4], y: it.transform[5], w: it.width, size, font: fontName(it.fontName) };
      // which letters are small capitals
      if (sc.any) {
        const t = it.str.replace(/\s/g, '');
        let at = t ? S.indexOf(t, Math.max(0, cursor - 8)) : -1;
        if (at > cursor + 400 || at < 0) { const back = S.lastIndexOf(t, cursor); if (back >= 0 && (at < 0 || cursor - back < at - cursor)) at = back; }
        if (at >= 0) {
          let mask = ''; let k = 0; let any = false;
          for (const ch of it.str) { if (/\s/.test(ch)) { mask += '0'; continue; } const f = sc.glyphs[owner[at + k]]?.sc; mask += f ? '1' : '0'; any ||= !!f; k++; }
          if (any) item.sc = mask;
          cursor = at + t.length;
        }
      }
      items.push(item);
    }
    pages.push({ n: p, label: labels?.[p - 1] || String(p), w: vp.width, h: vp.height, items });
    page.cleanup?.();
    onPage(p, doc.numPages);
  }
  return pages;
}

/**
 * Small capitals drawn with their own glyphs that the file maps back to small letters ("LORD" read as "Lord"): within one font,
 * a small letter drawn now and then with a second, rarer glyph that follows a capital (L·o·r·d) is a small capital.
 * Returns the page's glyphs in drawing order as {u, sc}.
 */
function smallCapsOf(ops) {
  const glyphs = [];
  if (!ops) return { glyphs };
  const SHOW = new Set([44, 45, 46, 47]); const SETFONT = 37; // OPS.showText, showSpacedText, nextLineShowText, nextLineSetSpacingShowText; OPS.setFont
  let font = null; const raw = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === SETFONT) { font = ops.argsArray[i][0]; continue; }
    if (!SHOW.has(fn)) continue;
    const arr = ops.argsArray[i][ops.argsArray[i].length - 1];
    if (!Array.isArray(arr)) continue;
    for (const g of arr) if (g && typeof g === 'object' && g.unicode && !g.isSpace) raw.push({ u: g.unicode, code: g.originalCharCode, font });
  }
  const counts = new Map();
  for (const g of raw) if (/^\p{Ll}$/u.test(g.u)) { const k = `${g.font}|${g.u}`; const m = counts.get(k) || new Map(); m.set(g.code, (m.get(g.code) || 0) + 1); counts.set(k, m); }
  const rare = (g) => { const m = counts.get(`${g.font}|${g.u}`); if (!m || m.size < 2) return false; const n = m.get(g.code); let total = 0; let max = 0; for (const v of m.values()) { total += v; max = Math.max(max, v); } return n < max && n < total * 0.5; };
  for (let i = 0; i < raw.length; i++) {
    const g = raw[i];
    let isSc = false;
    if (rare(g)) {
      // the run of rare glyphs this one is part of starts right after a capital of the same font
      let j = i; while (j > 0 && raw[j - 1].font === g.font && /^\p{Ll}$/u.test(raw[j - 1].u) && rare(raw[j - 1])) j--;
      const before = raw[j - 1];
      isSc = !!before && /^\p{Lu}$/u.test(before.u) && before.font === g.font && i - j < 12;
    }
    glyphs.push({ u: g.u, sc: isSc });
  }
  return { glyphs, any: glyphs.some((g) => g.sc) };
}

const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'so', 'the', 'to', 'up', 'yet', 'with', 'from', 'into', 'over']);
/** "MAN AND WOMAN IN THE GARDEN" → "Man and Woman in the Garden"; text that is not all capitals is kept */
export function titleCase(s) {
  s = s.replace(/\s+/g, ' ').trim();
  if (/\p{Ll}/u.test(s) || !/\p{Lu}{2}/u.test(s)) return s;
  return s.toLowerCase().split(' ').map((w, i) => (i === 0 || !MINOR.has(w) ? w.replace(/\p{L}/u, (c) => c.toUpperCase()) : w)).join(' ');
}

/** A book's printed name as a name: "GENESIS", "leviTicus" (letters of a display font read oddly) → "Genesis", "Leviticus" */
function nameCase(s) {
  s = s.replace(/\s+/g, ' ').trim();
  const proper = s.split(' ').every((w) => !/\p{L}/u.test(w) || /^\p{Lu}?[^\p{Lu}]*$/u.test(w));
  if (proper && /\p{Lu}/u.test(s)) return s;
  return s.toLowerCase().split(' ').map((w, i) => (i === 0 || !MINOR.has(w) ? w.replace(/\p{L}/u, (c) => c.toUpperCase()) : w)).join(' ');
}

const mode = (arr) => { const m = new Map(); let best = null; let n = 0; for (const a of arr) { const v = (m.get(a) || 0) + 1; m.set(a, v); if (v > n) { n = v; best = a; } } return best; };
const bookId = (text) => {
  const t = text.replace(/\s+/g, ' ').trim().replace(/^(the\s+)?(book\s+of\s+(the\s+)?|gospel\s+(according\s+)?(to\s+)?(saint\s+|st\.?\s+)?|(first|second|third)\s+book\s+of\s+|letter\s+(of\s+paul\s+)?to\s+the\s+|epistle\s+(of\s+paul\s+)?to\s+the\s+)/i, '').replace(/[:.]$/, '');
  if (!t || t.length > 40) return null;
  return bookIdFromName(t);
};

/**
 * pages from readItems → { books, problems, stats }. Books are in the format of BibleBuilder (blocks and notes).
 */
export function parseBible(pages) {
  const all = pages.flatMap((p) => p.items.filter((i) => i.s.trim()));
  if (all.length < 200) return null;
  // the size and family of the running text: what most of the letters are set in
  const chars = new Map();
  for (const i of all) { const k = Math.round(i.size * 4) / 4; chars.set(k, (chars.get(k) || 0) + i.s.length); }
  const body = [...chars.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const isBody = (i) => Math.abs(i.size - body) <= body * 0.07;
  const fams = new Map();
  for (const i of all) if (isBody(i) && /\p{L}{2}/u.test(i.s) && !ITALIC.test(i.font)) fams.set(family(i.font), (fams.get(family(i.font)) || 0) + i.s.length);
  const bodyFam = [...fams.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const key = (i) => `${i.font}|${Math.round(i.size * 2) / 2}`;
  // verse numbers: the style most of the small plain numbers are set in
  const verseKey = mode(all.filter((i) => /^\s*\d{1,3}\s*$/.test(i.s) && i.size < body * 1.3).map(key));
  const [vFont, vSize] = verseKey ? [verseKey.split('|')[0], +verseKey.split('|')[1]] : [null, 0];
  // the same numbers sometimes come in a bolder cut of the same type (the first verse of a psalm)
  const isVerseNum = (i) => verseKey && /^\s*\d{1,3}\s*$/.test(i.s) && family(i.font) === family(vFont) && Math.abs(Math.round(i.size * 2) / 2 - vSize) < 0.3;
  const verseInBody = verseKey && family(verseKey.split('|')[0]) === bodyFam && Math.abs(+verseKey.split('|')[1] - body) < 0.6 && !BOLD.test(verseKey);

  // running heads, page numbers and printer's marks: small print at the same place on many pages
  const spots = new Map();
  for (const p of pages) { const seen = new Set(); for (const i of p.items) if (i.s.trim()) seen.add(`${Math.round(i.y / 2)}|${Math.round(i.size * 2)}`); for (const k of seen) spots.set(k, (spots.get(k) || 0) + 1); }
  const frequent = (i) => (spots.get(`${Math.round(i.y / 2)}|${Math.round(i.size * 2)}`) || 0) >= pages.length * 0.15;
  const STAMP = /\.(indd|indb|pdf|qxd|qxp|docx?)\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\d{1,2}:\d{2}\s*[AP]M/i;

  // footnote references at the foot of a page: "2:12"
  const REF = /^\s*\d{1,3}:\d{1,3}[a-z]?(?:\s?[-–,;]\s?\d{1,3}(?::\d{1,3})?[a-z]?)*\s*$/;
  // in the notes, once their style is known: also "Ps 43", "27:16; 28:6"
  const REF_LOOSE = /^\s*(?:[1-3]?\s?\p{L}{1,5}\.?\s)?\d{1,3}(?::\d{1,3})?[a-z]?(?:\s?[-–,;]\s?(?:[1-3]?\s?\p{L}{1,5}\.?\s)?\d{1,3}(?::\d{1,3})?[a-z]?)*\s*$/u;

  // where the gap between two columns usually is, on left-hand and right-hand pages
  const findGutter = (text) => {
    if (text.length < 40) return null;
    const minX = Math.min(...text.map((i) => i.x)); const maxX = Math.max(...text.map((i) => i.x + i.w));
    const W = Math.ceil(maxX - minX) + 2; const cov = new Int32Array(W + 2);
    for (const i of text) { cov[Math.max(0, Math.floor(i.x - minX))]++; cov[Math.min(W, Math.ceil(i.x + i.w - minX))]--; }
    let run = 0; let best = null; let start = 0;
    for (let x = 0, c = 0; x < W; x++) {
      c += cov[x];
      if (c <= 0) { if (!run) start = x; run++; } else { if (run && start > W * 0.25 && x < W * 0.75 && (!best || run > best.w)) best = { at: start, w: run }; run = 0; }
    }
    if (!best || best.w < 2) return null;
    const g = minX + best.at + best.w / 2;
    // both sides hold a fair share of the text (measured by width: some lines are one piece, others many)
    const sum = (a) => a.reduce((n, i) => n + i.w, 0);
    const left = sum(text.filter((i) => i.x + i.w / 2 < g)); const totalW = sum(text);
    return left > totalW * 0.2 && left < totalW * 0.8 ? g : null;
  };
  const gutters = new Map();
  for (const par of [0, 1]) {
    const gs = pages.filter((p) => p.n % 2 === par).map((p) => findGutter(p.items.filter((i) => isBody(i) && i.s.trim()))).filter((g) => g != null);
    if (gs.length >= 5) gutters.set(par, gs.sort((a, b) => a - b)[Math.floor(gs.length / 2)]);
  }

  // the style the references at the start of each note are set in ("1:26")
  const noteKey = mode(all.filter((i) => REF.test(i.s) && i.size < body * 0.9).map(key));

  const notesBy = new Map(); // page → Map(mark → runs)
  const pageLines = []; // lines in reading order: {page, col, cols, kind, …}
  const stat = { pages: pages.length, notes: 0, marksMissing: 0 };

  for (const p of pages) {
    const items = p.items;
    const bodyItems = items.filter((i) => isBody(i) && i.s.trim());
    if (!bodyItems.length && !items.some((i) => i.size > body * 1.5)) continue;
    const top = bodyItems.length ? Math.max(...bodyItems.map((i) => i.y)) : p.h;
    const bottom = bodyItems.length ? Math.min(...bodyItems.map((i) => i.y)) : 0;
    // rows of a page: for "is this row only a page number"
    const rowText = new Map();
    for (const i of items) { const k = Math.round(i.y); rowText.set(k, (rowText.get(k) || '') + i.s); }
    const drop = new Set();
    for (const i of items) {
      if (!i.s.trim()) continue;
      if (STAMP.test(i.s) || (i.y < p.h * 0.03 && frequent(i))) { drop.add(i); continue; }
      if (!frequent(i) || isBody(i)) continue;
      if (i.y > top + body * 0.9 && i.size < body) drop.add(i); // a running head above the text
      else if ((i.y > top || i.y < bottom) && !isVerseNum(i)) { const r = (rowText.get(Math.round(i.y)) || '').trim(); if (/^\d+$/.test(r) || r === p.label) drop.add(i); } // a page number alone on its row, above or below the text
    }
    // everything at the same height as something dropped goes too ("GENESIS 2-3 … 2")
    for (const d of [...drop]) for (const i of items) if (!drop.has(i) && Math.abs(i.y - d.y) < 1 && i.size < body * 0.95 && (d.y > top || d.y < p.h * 0.06)) drop.add(i);
    let live = items.filter((i) => !drop.has(i));

    // the notes at the foot of the page
    const refs = noteKey ? live.filter((i) => key(i) === noteKey && REF_LOOSE.test(i.s)) : [];
    const notes = new Map();
    if (refs.length) {
      const refSize = mode(refs.map((r) => Math.round(r.size * 2) / 2));
      const refFont = mode(refs.map((r) => r.font));
      const topRef = Math.max(...refs.map((r) => r.y));
      const lowestBody = Math.min(...live.filter((i) => isBody(i) && i.y > topRef).map((i) => i.y), Infinity);
      const region = live.filter((i) => i.y <= topRef + refSize * 0.75 && i.y < lowestBody - 1 && i.size < body * 0.9);
      const inRegion = new Set(region);
      live = live.filter((i) => !inRegion.has(i));
      const marks = region.filter((i) => i.s.trim() && i.size < refSize * 0.85 && /^\s*[\p{L}*†‡§¶#]{1,2}\s*$/u.test(i.s));
      const isMark = new Set(marks);
      const rows = [];
      for (const i of region.filter((x) => !isMark.has(x)).sort((a, b) => b.y - a.y || a.x - b.x)) {
        const r = rows.find((row) => Math.abs(row.y - i.y) < refSize * 0.4);
        if (r) r.items.push(i); else rows.push({ y: i.y, items: [i] });
      }
      rows.sort((a, b) => b.y - a.y);
      let cur = null; const list = [];
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let prev = null; let space = !!cur;
        for (const i of row.items) {
          if (!i.s.trim()) { space = true; prev = i; continue; }
          if (prev && i.x - (prev.x + prev.w) > Math.min(i.size, prev.size) * 0.15) space = true;
          if (REF_LOOSE.test(i.s) && i.font === refFont && Math.abs(i.size - refSize) < 0.6) {
            const mk = marks.filter((m) => m.x <= i.x + 1 && m.x >= i.x - i.size * 1.4 && m.y >= i.y - 1 && m.y - i.y < i.size * 1.2)
              .sort((a, b) => (i.x - a.x) - (i.x - b.x))[0];
            cur = { ref: i.s.trim(), mark: mk ? mk.s.trim().toLowerCase() : null, runs: [] }; list.push(cur);
            space = false; prev = i; continue;
          }
          if (!cur) { prev = i; continue; }
          const f = ITALIC.test(i.font) ? 'i' : null;
          const t = (space && cur.runs.length ? ' ' : '') + i.s;
          const last = cur.runs[cur.runs.length - 1];
          if (last && (last.f || null) === f) last.t += t; else cur.runs.push({ t, f });
          space = false; prev = i;
        }
      }
      for (const n of list) {
        if (!n.mark) continue;
        const runs = n.runs.map((r) => ({ t: r.t.replace(/\s+/g, ' '), f: r.f })).filter((r) => r.t.trim());
        if (runs.length) { runs[0].t = runs[0].t.replace(/^\s+/, ''); runs[runs.length - 1].t = runs[runs.length - 1].t.replace(/\s+$/, ''); }
        notes.set(n.mark, { ref: n.ref, runs: runs.map((r) => (r.f ? { x: r.t, f: r.f } : r.t)) });
      }
      notesBy.set(p.n, notes);
      stat.notes += notes.size;
    }

    // columns: a clear gap in the running text, near the middle (on a page with little text: where the other pages have it)
    const text = live.filter((i) => isBody(i) && i.s.trim());
    let gx = findGutter(text);
    const usual = gutters.get(p.n % 2);
    if (gx == null && usual != null && text.some((i) => i.x + i.w < usual) && text.some((i) => i.x > usual)
      && !live.some((i) => i.s.trim() && i.size < body * 1.5 && i.x < usual - 1 && i.x + i.w > usual + 1)) gx = usual;
    const colOf = (i) => (gx == null ? 0 : i.x < gx - 1 && i.x + i.w > gx + 1 && i.s.trim() ? -1 : i.x + i.w / 2 < gx ? 0 : 1);
    const cols = gx == null ? 1 : 2;
    const groups = new Map([[-1, []], [0, []], [1, []]]);
    for (const i of live) groups.get(colOf(i)).push(i);

    const linesOf = (its, col) => {
      const big = its.filter((i) => i.size > body * 1.5 && i.s.trim());
      const small = its.filter((i) => i.size < body * 0.8 && i.s.trim());
      const reg = its.filter((i) => i.size >= body * 0.8 && i.size <= body * 1.5);
      const lines = [];
      for (const i of reg.sort((a, b) => b.y - a.y || a.x - b.x)) {
        const l = lines.find((x) => Math.abs(x.y - i.y) < body * 0.3);
        if (l) l.items.push(i); else lines.push({ y: i.y, items: [i] });
      }
      for (const l of lines) l.items = l.items.filter((i) => i.s.trim() || l.items.length > 1);
      const span = (l) => { const t = l.items.filter((i) => i.s.trim()); return [Math.min(...t.map((i) => i.x)), Math.max(...t.map((i) => i.x + i.w))]; };
      // a small raised mark belongs to the line just below it
      for (const i of small) {
        let bestL = null; let bd = Infinity;
        for (const l of lines) {
          const dy = i.y - l.y; if (dy < -body * 0.25 || dy > body * 0.85) continue;
          const [a, b] = span(l); if (i.x < a - body * 2 || i.x > b + body) continue;
          if (Math.abs(dy - body * 0.3) < bd) { bd = Math.abs(dy - body * 0.3); bestL = l; }
        }
        if (bestL) bestL.items.push({ ...i, sup: i.y - bestL.y > body * 0.12 });
        else lines.push({ y: i.y, items: [i] });
      }
      // large print: a chapter number beside the first lines of a chapter, or a title
      const bigLines = [];
      for (const i of big.sort((a, b) => b.y - a.y || a.x - b.x)) {
        const l = bigLines.find((x) => Math.abs(x.y - i.y) < i.size * 0.3);
        if (l) l.items.push(i); else bigLines.push({ y: i.y, items: [i] });
      }
      for (const bl of bigLines) {
        bl.items.sort((a, b) => a.x - b.x);
        let t = ''; let prev = null;
        for (const i of bl.items) { if (prev && !/\s$/.test(t) && !/^\s/.test(i.s) && i.x - (prev.x + prev.w) > i.size * 0.12) t += ' '; t += i.s; prev = i; }
        t = t.replace(/\s+/g, ' ').trim();
        const size = Math.max(...bl.items.map((i) => i.size));
        const capRight = Math.max(...bl.items.map((i) => i.x + i.w));
        const beside = () => lines.filter((l) => l.y >= bl.y - body * 0.5 && l.y <= bl.y + size * 0.85 && span(l)[0] >= capRight - 2).sort((a, b) => b.y - a.y);
        if (/^\d{1,3}$/.test(t)) {
          const bs = beside();
          if (bs.length) { bs[0].cap = +t; for (const l of bs) l.besideCap = true; continue; }
          lines.push({ y: bl.y, items: [], cap: +t });
          continue;
        }
        // a large first letter (a book of one chapter starts so): it is the first letter of the text beside it
        if (/^\p{L}$/u.test(t)) {
          const bs = beside();
          if (bs.length) { bs[0].initial = t; for (const l of bs) l.besideCap = true; continue; }
        }
        lines.push({ y: bl.y, items: [], title: t, size });
      }
      lines.sort((a, b) => b.y - a.y);
      for (const l of lines) { l.col = col; l.items.sort((a, b) => a.x - b.x); }
      return lines;
    };
    const full = linesOf(groups.get(-1), -1);
    const c0 = linesOf(groups.get(0), 0); const c1 = linesOf(groups.get(1), 1);
    // full-width lines (a title across both columns) split the page into bands read one after the other
    const ordered = [];
    const cuts = full.map((l) => l.y);
    let hi = Infinity;
    for (const cut of [...cuts, -Infinity]) {
      ordered.push(...c0.filter((l) => l.y < hi && l.y >= cut && !full.includes(l)), ...c1.filter((l) => l.y < hi && l.y >= cut));
      const f = full.find((l) => l.y === cut); if (f) ordered.push(f);
      hi = cut;
    }
    for (const l of ordered) { l.page = p.n; l.parity = p.n % 2; l.cols = cols; pageLines.push(l); }
  }

  // ---- each line → tokens: verse numbers, note marks and styled text ----
  const hyphenated = new Set(); // "god-fearing" seen inside a line: kept when a line breaks at its hyphen
  for (const l of pageLines) {
    const toks = []; let prev = null; let space = false;
    for (const i of l.items) {
      if (!i.s.trim()) { space = true; prev = i; continue; }
      if (prev && i.x - (prev.x + prev.w) > Math.min(i.size, prev.size) * 0.15) space = true;
      const s = i.s.replace(/\s+/g, ' ');
      if (isVerseNum(i) && (!verseInBody || !toks.length || space)) {
        toks.push({ k: 'v', n: +s.trim(), x: i.x, x2: i.x + i.w, sp: space }); space = false; prev = i; continue;
      }
      if (i.size < body * 0.8 && (i.sup || i.y > l.y + body * 0.12) && /^\s*[\p{L}*†‡§¶#]{1,2}\s*$/u.test(s)) {
        toks.push({ k: 'm', m: s.trim().toLowerCase(), x: i.x }); prev = i; continue;
      }
      const f = ITALIC.test(i.font) ? (BOLD.test(i.font) && family(i.font) === bodyFam ? 'bi' : 'i') : BOLD.test(i.font) && family(i.font) === bodyFam ? 'b' : null;
      // pieces in small capitals ("Lord" drawn as LORD) get their own style, with the capital that starts the word
      const segs = [];
      if (i.sc) { let k = 0; while (k < s.length) { const on = i.sc[k] === '1'; let e = k; while (e < s.length && (i.sc[e] === '1') === on) e++; segs.push({ t: s.slice(k, e), sc: on }); k = e; } } else segs.push({ t: s, sc: false });
      for (let si = 0; si < segs.length; si++) {
        const seg = segs[si]; let t = seg.t; const ff = seg.sc ? 'sc' : f;
        let sp = si === 0 ? space : false;
        const lastTok = toks[toks.length - 1];
        if (seg.sc && !sp && lastTok?.k === 't') {
          const m = lastTok.t.match(/(^|[^\p{L}])(\p{Lu})$/u);
          if (m) { lastTok.t = lastTok.t.slice(0, -1); t = m[2] + t; if (!lastTok.t) { sp = lastTok.sp; toks.pop(); } }
        }
        const lt = toks[toks.length - 1];
        if (lt?.k === 't' && lt.f === ff) lt.t += (sp ? ' ' : '') + t;
        else toks.push({ k: 't', t, f: ff, sp, x: i.x });
      }
      space = false; prev = i;
    }
    // an opening bracket or quote set just before a verse number opens that verse: "[ 53 Then" → "53 [Then"
    for (let k = 0; k < toks.length - 1; k++) {
      const a = toks[k]; const b = toks[k + 1];
      if (a.k !== 't' || b.k !== 'v') continue;
      const m = a.t.match(/\s?([[(“‘"]+)$/); if (!m) continue;
      a.t = a.t.slice(0, -m[0].length);
      const nt = toks.slice(k + 2).find((t) => t.k === 't');
      if (nt) { nt.t = m[1] + nt.t.replace(/^\s+/, ''); }
      if (!a.t.trim()) { toks.splice(k, 1); k--; }
    }
    if (l.initial) { const ft = toks.find((t) => t.k === 't'); if (ft) ft.t = l.initial + ft.t.replace(/^\s+/, ''); else toks.push({ k: 't', t: l.initial, f: null, sp: false, x: l.items[0]?.x ?? 0 }); }
    l.toks = toks;
    const firstT = toks.find((t) => t.k === 't');
    const textItems = l.items.filter((i) => i.s.trim() && i.size >= body * 0.8);
    l.firstX = textItems.length ? textItems[0].x : null;
    l.textX = firstT ? firstT.x : null;
    l.endX = textItems.length ? Math.max(...textItems.map((i) => i.x + i.w)) : null;
    l.width = l.textX != null ? l.endX - l.textX : 0;
    const plain = toks.filter((t) => t.k === 't').map((t) => t.t).join(' ');
    for (const w of plain.toLowerCase().match(/\p{L}+(?:-\p{L}+)+/gu) || []) hyphenated.add(w);
    const ts = textItems.filter((i) => !isVerseNum(i));
    l.heading = !l.title && !toks.some((t) => t.k === 'v') && ts.length > 0 && ts.every((i) => family(i.font) !== bodyFam && !ITALIC.test(i.font) && i.size < body * 1.5);
    l.italic = !l.title && !l.heading && !toks.some((t) => t.k === 'v') && ts.length > 0 && ts.every((i) => ITALIC.test(i.font));
  }

  // where each column's lines start and end: the most common edges over all pages laid out alike
  const edges = new Map();
  const ek = (l) => `${l.parity}|${l.cols}|${l.col}`;
  for (const l of pageLines) if (l.firstX != null && !l.heading && !l.title && !l.besideCap) {
    const e = edges.get(ek(l)) || { L: [], R: [] }; e.L.push(Math.round(l.firstX)); e.R.push(Math.round(l.endX)); edges.set(ek(l), e);
  }
  for (const [k, e] of edges) edges.set(k, { L: mode(e.L), R: mode(e.R) });

  // ---- the walk: books, chapters, verses ----
  const bb = new BibleBuilder();
  let book = null; let chap = 0; let expectV = 1; let pendingV1 = false; let skipping = true;
  let last = null; // 'prose' | 'poetry' | null (after a heading or a chapter start)
  let lastLine = null;
  let pend = [];
  let dOpen = false;
  let capNext = 0;
  const problems = [];
  const vcount = (b, c) => VERSES[b]?.[c - 1] || null;

  const startChapter = (n) => { bb.chapter(n); chap = n; expectV = 1; pendingV1 = true; last = null; lastLine = null; dOpen = false; };
  const emitRuns = (toks, l, lineStart, noVerse = false) => {
    let first = true;
    for (const t of toks) {
      if (t.k === 'v') {
        let n = t.n;
        const total = vcount(book, chap);
        if (pendingV1 && n !== 1) { bb.verse(1); pendingV1 = false; expectV = 2; }
        if (n === 1 && !pendingV1 && chap && expectV > 2 && (!total || expectV > total - 2) && chap < (BOOK_BY_ID[book]?.chapters || 999)) {
          startChapter(chap + 1); // a chapter that starts without a large number
        }
        if (n === expectV || (n > expectV && n <= expectV + 3) || (pendingV1 && n === 1)) {
          const lr = bb.cur?.c[bb.cur.c.length - 1]; if (lr?.n != null) bb.text(' ');
          if (n > expectV) {
            const known = Array.from({ length: n - expectV }, (_, k) => expectV + k).every((v) => OFTEN_LEFT_OUT.has(`${book}.${chap}.${v}`));
            problems.push({ book, omitted: known, message: `${bb.book?.name || book} ${chap}:${expectV}${n - 1 > expectV ? `–${n - 1}` : ''}${known ? '' : ' not found'}` });
          }
          bb.verse(n); expectV = n + 1; pendingV1 = false; first = false;
        } else if (verseInBody) {
          bb.text(`${t.sp || first ? ' ' : ''}${n}`); first = false;
        }
        continue;
      }
      if (t.k === 'm') {
        const note = notesBy.get(l.page)?.get(t.m);
        if (note) {
          bb.note('+', note.runs);
          // the reference printed with the note says which verse it belongs to: count the ones that land elsewhere
          const m = note.ref.match(/(?:(\d+):)?(\d+)/);
          if (m) { const rc = m[1] ? +m[1] : chap; const rv = +m[2]; if (rc !== chap || rv > expectV - 1 || rv < expectV - 3) { stat.notesElsewhere = (stat.notesElsewhere || 0) + 1; } }
        } else { stat.marksMissing++; }
        continue;
      }
      if (pendingV1 && !noVerse) { bb.verse(1); pendingV1 = false; expectV = 2; }
      bb.text(`${(first && lineStart) || t.sp ? ' ' : ''}${t.t}`, t.f);
      first = false;
    }
  };
  // a word broken at the end of a line: "cov-" + "erings" → "coverings"; "God-" + "fearing" keeps its hyphen when the book writes it so
  const joinHyphen = (l) => {
    const c = bb.cur?.c; if (!c?.length) return false;
    const lastRun = c[c.length - 1]; const lt = typeof lastRun === 'string' ? lastRun : lastRun?.x;
    if (lt == null || !/\p{L}-$/u.test(lt)) return false;
    const next = l.toks.find((t) => t.k === 't'); if (!next || !/^\p{Ll}/u.test(next.t) || l.toks[0].k === 'v') return false;
    const a = lt.match(/(\p{L}+)-$/u)[1].toLowerCase(); const b = next.t.match(/^\p{L}+/u)[0].toLowerCase();
    if (!hyphenated.has(`${a}-${b}`)) {
      if (typeof lastRun === 'string') c[c.length - 1] = lastRun.slice(0, -1); else lastRun.x = lastRun.x.slice(0, -1);
    }
    next.sp = false;
    return true;
  };

  const classify = (l, i) => {
    const e = edges.get(ek(l)); const s = body;
    if (!e || l.firstX == null || l.toks.every((t) => t.k !== 't')) return { c: 'cont' }; // a number on its own: the text follows
    if (l.besideCap) {
      // the lines beside a large chapter number are indented by it: they are poetry when the lines after them are
      for (let j = i + 1; j < Math.min(pageLines.length, i + 5); j++) {
        const m = pageLines[j]; if (m.besideCap || m.heading || m.title) continue;
        if (m.col !== l.col || m.page !== l.page) break;
        const c = classify(m, j); return { c: c.c === 'poetry' ? 'poetry' : 'cont', lvl: 1 };
      }
      return { c: 'cont' };
    }
    const off = l.firstX - e.L; const toff = (l.textX ?? l.firstX) - e.L;
    const lvl = toff < s * 2.1 ? 1 : toff < s * 2.9 ? 2 : 3;
    // a verse number hanging in the margin with its line set in: poetry; set in a little: a new paragraph
    if (l.toks[0]?.k === 'v') {
      // poetry hangs its numbers in the margin, set to end where the text of a paragraph would start
      const hangs = l.toks[0].x2 - e.L < s * 1.05;
      if (hangs && toff >= s * 1.3) return { c: 'poetry', lvl };
      if (off >= s * 1.3) return { c: 'poetry', lvl: off < s * 2.1 ? 1 : 2 };
      return { c: off >= s * 0.5 ? 'para' : 'cont' };
    }
    if (toff >= s * 1.3) return { c: 'poetry', lvl };
    if (off >= s * 0.5) return { c: 'para' };
    return { c: 'cont' };
  };

  for (let i = 0; i < pageLines.length; i++) {
    const l = pageLines[i];
    if (l.title) {
      const id = bookId(l.title);
      if (id && BOOK_BY_ID[id]) {
        if (id !== book) { bb.startBook(id, nameCase(l.title)); book = id; chap = 0; expectV = 1; pendingV1 = false; }
        skipping = false; pend = []; last = null; lastLine = null;
      } else if (!/testament|covenant|testamente/i.test(l.title)) { skipping = true; pend = []; }
      continue;
    }
    if (!book) continue;
    if (skipping) {
      if (l.cap && l.cap === chap + 1) skipping = false; else continue;
    }
    if (l.heading) {
      // a heading that names the chapter ("PSALM 23", "Chapter 4") starts it, like a large number would
      const ht = l.toks.filter((t) => t.k === 't').map((t) => t.t).join(' ').trim();
      const hm = ht.match(/^\p{L}[\p{L}’' ]*\s(\d{1,3})$/u);
      if (hm && +hm[1] > chap && +hm[1] <= chap + 2 && chap < (BOOK_BY_ID[book]?.chapters || 999)) { capNext = +hm[1]; continue; }
      pend.push({ k: 'h', l }); continue;
    }
    if (capNext && !l.cap && (l.toks.length || l.italic)) { l.cap = capNext; }
    if (l.cap) capNext = 0;
    // a short line in italics standing over a stanza (the Hebrew letters of Psalm 119): set as a centred line of its own
    if (l.italic && !l.cap && chap) {
      const e = edges.get(ek(l)); const nx = pageLines.slice(i + 1, i + 4).find((m) => !m.heading);
      const plainT = l.toks.filter((t) => t.k === 't').map((t) => t.t).join(' ').trim();
      if (e && l.width < (e.R - e.L) * 0.45 && !/[.,;:!?]$/.test(plainT) && nx && (nx.toks[0]?.k === 'v' || nx.cap) && !nx.italic) {
        if (nx.cap) { pend.push({ k: 'c', l }); continue; }
        bb.para('c'); emitRuns(l.toks.filter((t) => t.k !== 'v'), l, true, true); bb.cur = null; last = null; lastLine = null;
        continue;
      }
    }
    if (l.italic && !l.cap) {
      // a psalm's title above its number belongs to that psalm
      const next = pageLines.slice(i + 1, i + 6).find((m) => !m.heading && !m.italic);
      if (next?.cap || pendingV1 || pend.some((p) => p.k === 'd')) { pend.push({ k: 'd', l }); continue; }
    }
    if (!l.toks.length && !l.cap) continue;
    if (l.cap) {
      // the chapter can start inside the first line beside its number ("…his house. 1 But Jesus"): what comes before goes to the last chapter
      const k = l.toks.findIndex((t, j) => j > 0 && t.k === 'v' && t.n === 1);
      if (k > 0 && chap) {
        const before = l.toks.slice(0, k); l.toks = l.toks.slice(k);
        if (last === 'poetry') bb.para('n'); else joinHyphen({ toks: before });
        emitRuns(before, l, true);
      }
      const n = l.cap;
      if (n === chap + 1 || (n > chap && n <= chap + 2)) {
        if (n > chap + 1) problems.push({ book, message: `${BOOK_BY_ID[book].name}: chapter ${chap + 1} not found` });
        startChapter(n);
      }
    } else if (!chap) startChapter(1); // a book of one chapter: no chapter number is printed
    // headings and a psalm's title waiting for this line
    let inD = false;
    for (const p of pend) {
      if (p.k === 'h') { bb.heading(titleCase(p.l.toks.map((t) => (t.k === 't' ? (t.sp ? ' ' : '') + t.t : '')).join('')), 3); inD = false; last = null; lastLine = null; continue; }
      if (p.k === 'c') { bb.para('c'); emitRuns(p.l.toks.filter((t) => t.k !== 'v'), p.l, true, true); bb.cur = null; inD = false; continue; }
      if (!inD) { bb.para('d'); inD = true; }
      emitRuns(p.l.toks.filter((t) => t.k !== 'v'), p.l, true, true);
    }
    if (pend.length) { last = null; lastLine = null; }
    pend = [];
    if (!l.toks.length) { if (inD) bb.cur = null; continue; }
    // a psalm's title beside its number, or the rest of it: before the first verse
    if (l.italic && pendingV1) {
      if (!inD && !dOpen) bb.para('d');
      emitRuns(l.toks.filter((t) => t.k !== 'v'), l, true, true);
      dOpen = true; last = null; lastLine = null;
      continue;
    }
    if (inD || dOpen) { bb.cur = null; dOpen = false; }

    const cl = classify(l, i);
    let joined = false;
    if (cl.c === 'poetry') {
      // a line set deeper than the one before, that would not have fitted on it, is that line carried over
      const e = edges.get(ek(l));
      const le = lastLine ? edges.get(ek(lastLine)) || e : e;
      const turnover = cl.lvl > 1 && last === 'poetry' && lastLine && lastLine.width + l.width + body * 0.3 > le.R - (lastLine.textX ?? le.L);
      if (turnover) joined = joinHyphen(l);
      else { bb.para(`q${Math.min(cl.lvl, 4)}`); joined = false; }
      last = 'poetry';
    } else if (cl.c === 'para') { bb.para(''); last = 'prose'; } else {
      if (last === 'poetry') bb.para('n');
      else joined = joinHyphen(l);
      last = 'prose';
    }
    emitRuns(l.toks, l, !joined);
    lastLine = l;
  }
  const books = bb.finish();
  // a thin space typeset between a question mark and a closing quote ("garden’? ”") is not a space between words
  const tidy = (t) => t.replace(/([?!.,;:’'])\s+([”’"])(?=$|[\s\p{P}])/gu, '$1$2').replace(/(\p{L}|[’”])\s+([,;:!?)\]])/gu, '$1$2').replace(/ {2,}/g, ' ');
  for (const b of books) for (const c of b.chapters) for (const bl of c.blocks) if (bl.c) bl.c = bl.c.map((r) => (typeof r === 'string' ? tidy(r) : r?.x != null ? { ...r, x: tidy(r.x) } : r));

  // ---- check against the number of verses in every chapter ----
  let good = 0; let total = 0;
  for (const b of books) {
    const exp = BOOK_BY_ID[b.id]?.chapters;
    if (exp && b.chapters.length !== exp) problems.push({ book: b.id, message: `${b.name}: found ${b.chapters.length} of ${exp} chapters` });
    for (const c of b.chapters) {
      const want = vcount(b.id, c.number); if (!want) continue;
      let max = 0; for (const bl of c.blocks) for (const r of bl.c || []) if (r?.v) max = Math.max(max, r.v);
      total++;
      if (Math.abs(max - want) <= 1) good++;
      else problems.push({ book: b.id, message: `${b.name} ${c.number}: found ${max} verses, this chapter has ${want}` });
    }
  }
  return { books, problems, stats: { ...stat, body, verseKey, chapters: total, chaptersRight: good } };
}
