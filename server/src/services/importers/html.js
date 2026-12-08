// (X)HTML → the shared book format (shared/content.js).
// Used for EPUB chapters. Paragraph-like blocks get a hidden paragraph number ({v:n}), so bookmarks, the AI helper
// and read aloud can point at them like at verses.
import { parseDocument, DomUtils } from 'htmlparser2';

export const parseHtml = (src) => parseDocument(src, { recognizeSelfClosing: true, decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: false });

const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hgroup', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'pre', 'hr', 'body', 'html', 'center', 'address', 'details', 'summary']);
const SKIP = new Set(['head', 'script', 'style', 'title', 'meta', 'link', 'svg:title', 'math', 'object', 'iframe', 'audio', 'video', 'button', 'input', 'select', 'textarea', 'template', 'rp', 'rt']);

export const attr = (el, name) => el?.attribs?.[name] ?? null;
export const types = (el) => `${attr(el, 'epub:type') || ''} ${attr(el, 'role') || ''} ${attr(el, 'class') || ''}`.toLowerCase();
const isNoteBody = (el) => /\b(footnote|endnote|rearnote|doc-footnote|doc-endnote|footnotes|endnotes|rearnotes|doc-endnotes)\b/.test(`${attr(el, 'epub:type') || ''} ${attr(el, 'role') || ''}`.toLowerCase());
const isBacklink = (el) => /\b(backlink|doc-backlink)\b/.test(types(el)) || /^\s*[↩↑⤴]\s*$/.test(DomUtils.textContent(el));

/** inline style of an element: i, b, sc, sup, woj; from tags, epub:type and simple inline CSS */
function inlineStyle(el, base) {
  let s = base;
  const tag = el.name; const st = (attr(el, 'style') || '').toLowerCase(); const cls = (attr(el, 'class') || '').toLowerCase();
  if (['i', 'em', 'cite', 'dfn', 'var'].includes(tag) || /font-style:\s*italic/.test(st) || /\b(italic|ital)\b/.test(cls)) s = { ...s, i: true };
  if (['b', 'strong'].includes(tag) || /font-weight:\s*(bold|[6-9]00)/.test(st) || /\bbold\b/.test(cls)) s = { ...s, b: true };
  if (/small-caps/.test(st) || /\b(smcap|smallcaps|small-caps|sc)\b/.test(cls)) s = { ...s, sc: true };
  if (tag === 'sup') s = { ...s, sup: true };
  if (/\b(wj|woj|words-of-jesus)\b/.test(cls)) s = { ...s, woj: true };
  return s;
}
const fOf = (s) => (s.sup ? 'sup' : s.woj ? 'woj' : s.sc ? 'sc' : s.b && s.i ? 'bi' : s.b ? 'b' : s.i ? 'i' : null);

/**
 * Converts the children of a node into blocks.
 * ctx: {resolveImage(src) → {src, w, h} | null, noteFor(aEl) → {id, mark, runs} | null, levelBase, para: {n}}
 */
export function toBlocks(root, ctx) {
  const blocks = [];
  const notes = {};
  let cur = null; // current paragraph block
  const para = ctx.para || { n: 0 };

  const startP = (s) => { cur = { t: 'p', c: [{ v: ++para.n }] }; if (s) cur.s = s; blocks.push(cur); return cur; };
  const endP = () => { if (cur && cur.c.length <= 1) { blocks.splice(blocks.indexOf(cur), 1); para.n--; } cur = null; };
  const pushText = (txt, style, pstyle) => {
    if (!txt) return;
    txt = txt.replace(/[\s­]+/g, (m) => (/\s/.test(m) ? ' ' : ''));
    if (!cur) { if (!txt.trim()) return; startP(pstyle); txt = txt.replace(/^\s+/, ''); }
    const f = fOf(style);
    const last = cur.c[cur.c.length - 1];
    const lastText = typeof last === 'string' ? last : last?.x;
    if (lastText != null && /\s$/.test(lastText)) txt = txt.replace(/^\s+/, '');
    if (!txt) return;
    if (!f && typeof last === 'string') cur.c[cur.c.length - 1] += txt;
    else if (f && last && typeof last === 'object' && last.f === f && last.x != null) last.x += txt;
    else cur.c.push(f ? { x: txt, f } : txt);
  };
  const trimEnd = () => {
    if (!cur) return;
    const last = cur.c[cur.c.length - 1];
    if (typeof last === 'string') cur.c[cur.c.length - 1] = last.replace(/\s+$/, '');
    else if (last?.x != null) last.x = last.x.replace(/\s+$/, '');
  };
  const heading = (el, level) => {
    const txt = DomUtils.textContent(el).replace(/\s+/g, ' ').trim();
    if (txt) { endP(); blocks.push({ t: 'h', l: level, c: [txt] }); }
  };

  function walk(node, style, pstyle, poem) {
    for (const n of node.children || []) {
      if (n.type === 'text') { pushText(n.data, style, pstyle); continue; }
      if (n.type !== 'tag' && n.type !== 'script' && n.type !== 'style') continue;
      const tag = n.name;
      if (SKIP.has(tag) || n.type !== 'tag') continue;
      if (attr(n, 'hidden') != null || /display:\s*none/.test(attr(n, 'style') || '')) continue;
      if (isNoteBody(n)) continue; // the notes themselves are shown where they are referred to
      // a link to a note: becomes a note mark
      if (tag === 'a' || (tag === 'sup' && n.children?.length === 1 && n.children[0].name === 'a')) {
        const a = tag === 'a' ? n : n.children[0];
        const note = ctx.noteFor?.(a);
        if (note) {
          if (!cur) startP(pstyle);
          trimEnd();
          notes[note.id] = { m: note.mark, c: note.runs };
          cur.c.push({ n: note.id });
          continue;
        }
        if (isBacklink(a)) continue;
      }
      if (tag === 'br') {
        if (poem) { endP(); continue; }
        if (cur) { trimEnd(); cur.c.push({ br: 1 }); }
        continue;
      }
      if (tag === 'img' || tag === 'image') {
        const img = ctx.resolveImage?.(attr(n, 'src') || attr(n, 'xlink:href') || attr(n, 'href'));
        if (img) { endP(); blocks.push({ t: 'img', ...img, ...(attr(n, 'alt') ? { alt: attr(n, 'alt') } : {}) }); }
        continue;
      }
      if (tag === 'svg') { walk(n, style, pstyle, poem); continue; }
      // headings keep their tag rank (1–6) here; the caller turns ranks into levels for the whole chapter. 9 = small label
      if (/^h[1-6]$/.test(tag)) { heading(n, +tag[1]); continue; }
      if (tag === 'hgroup' || (tag === 'header' && (n.children || []).some((c) => /^h[1-6]$/.test(c.name)))) {
        // "I" + "The Man in the Cave": a small label above the title
        const parts = (n.children || []).filter((c) => c.type === 'tag' && DomUtils.textContent(c).trim());
        const hs = parts.filter((c) => /^h[1-6]$/.test(c.name));
        const top = hs.length ? +hs[0].name[1] : 2;
        if (parts.length >= 2) { heading(parts[0], 9); for (const p of parts.slice(1)) heading(p, top); }
        else if (parts.length) heading(parts[0], top);
        continue;
      }
      if (tag === 'hr') { endP(); blocks.push({ t: 'hr' }); continue; }
      if (tag === 'figure') {
        endP();
        const start = blocks.length;
        const cap = (n.children || []).find((c) => c.name === 'figcaption');
        walk({ children: (n.children || []).filter((c) => c !== cap) }, style, pstyle, poem);
        endP();
        const img = blocks.slice(start).find((b) => b.t === 'img');
        if (img && cap) img.cap = DomUtils.textContent(cap).replace(/\s+/g, ' ').trim();
        else if (cap) { startP('c'); walk(cap, { ...style, i: true }, 'c', false); endP(); }
        continue;
      }
      if (BLOCK.has(tag)) {
        const t = types(n);
        let ps = pstyle; let isPoem = poem;
        if (/z3998:(poem|verse|song|hymn)|\b(poem|poetry|stanza|verse|linegroup|lg)\b/.test(t)) isPoem = true;
        if (tag === 'blockquote') ps = isPoem ? ps : 'b';
        if (tag === 'li' || tag === 'dd') ps = 'li';
        if (tag === 'center' || /text-align:\s*center/.test(attr(n, 'style') || '') || /\b(center|centered|centre)\b/.test(attr(n, 'class') || '')) ps = 'c';
        if (isPoem && (tag === 'p' || tag === 'div' || tag === 'span')) {
          // a stanza: each line its own poetry line; indented lines (class i1, i2…) go further in
          endP();
          const lines = (n.children || []).some((c) => c.name === 'span' || c.name === 'br') ? n.children : [n];
          for (const line of lines) {
            if (line.name === 'br') continue;
            const m = /\bi(\d)\b|indent(\d)/.exec(attr(line, 'class') || '');
            const q = `q${Math.min(4, 1 + (m ? +(m[1] || m[2]) : 0))}`;
            if (line.type === 'text') { if (!line.data.trim()) continue; startP(q); pushText(line.data, style, q); endP(); continue; }
            startP(q); walk(line.name === n.name ? line : { children: [line] }, line === n ? style : style, q, true); trimEnd(); endP();
          }
          if (blocks.length && blocks[blocks.length - 1].t === 'p') blocks[blocks.length - 1].end = 1;
          continue;
        }
        endP();
        walk(n, inlineStyle(n, style), ps, isPoem);
        trimEnd(); endP();
        continue;
      }
      // inline
      walk(n, inlineStyle(n, style), pstyle, poem);
    }
  }
  walk(root, {}, null, false);
  endP();
  // drop empty paragraphs and the trailing helper flag
  for (const b of blocks) delete b.end;
  return { blocks: blocks.filter((b) => b.t !== 'p' || b.c.some((r) => (typeof r === 'string' ? r.trim() : r.x?.trim() || r.n))), notes };
}

/** Plain runs of a note body, without its back link. */
export function noteRuns(el) {
  const out = [];
  const walk = (n, style) => {
    for (const c of n.children || []) {
      if (c.type === 'text') { const f = fOf(style); const t = c.data.replace(/\s+/g, ' '); if (f) out.push({ x: t, f }); else out.push(t); continue; }
      if (c.type !== 'tag' || SKIP.has(c.name)) continue;
      if (c.name === 'a' && isBacklink(c)) continue;
      if (BLOCK.has(c.name) && out.length) out.push(' ');
      walk(c, inlineStyle(c, style));
    }
  };
  walk(el, {});
  // merge plain strings, trim
  const merged = [];
  for (const r of out) { if (typeof r === 'string' && typeof merged[merged.length - 1] === 'string') merged[merged.length - 1] += r; else merged.push(r); }
  if (typeof merged[0] === 'string') merged[0] = merged[0].replace(/^\s*(\d+|[*†‡§])[.)]?\s+/, '').replace(/^\s+/, '');
  const last = merged.length - 1;
  if (typeof merged[last] === 'string') merged[last] = merged[last].replace(/\s+$/, '');
  return merged.filter((r) => (typeof r === 'string' ? r : r.x));
}
