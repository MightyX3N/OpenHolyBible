// The book format used everywhere in OpenHolyBible (server, web app, Android and desktop apps).
//
// A chapter (or a section of a book) is a list of blocks:
//   {t:'h', l:1|2|3, c:runs}            heading (1 = part, 2 = chapter title, 3 = section heading)
//   {t:'p', c:runs, s?:style}           paragraph; style: 'q1'…'q4' poetry line (indent level), 'd' descriptive
//                                       (a psalm title), 'b' block quote, 'li' list item, 'c' centred, 'n' no first-line indent
//   {t:'img', src, w, h, alt?, cap?}    picture (src is an asset name of the book)
//   {t:'hr'}                            section break
// Runs are strings or objects:
//   {x:'text', f:'i'|'b'|'bi'|'sc'|'sup'}   formatted text
//   {v:n}                                    verse n starts here (books: paragraph n, numbers hidden)
//   {n:'id'}                                 footnote mark; the note text is in the chapter's notes {id: {m:mark, c:runs}}
//   {br:1}                                   line break
// A verse can run on over several blocks (poetry); everything after {v:n} belongs to verse n until the next {v:…}.

export const runText = (r) => (typeof r === 'string' ? r : r.x || '');

/** Plain text of runs (footnote marks and verse numbers left out). */
export function plain(runs) {
  return (runs || []).map(runText).join('').replace(/\s+/g, ' ').trim();
}

/**
 * Per-verse plain text of a chapter, for search, the AI, audio and references.
 * Returns [{verse, text, heading, para}] — heading: section heading just before the verse, para: verse starts a paragraph.
 */
export function toVerses(blocks) {
  const out = new Map();
  let cur = null; let heading = null; let blockStart = false;
  const add = (s) => { if (cur && s) cur.text += s; };
  for (const b of blocks || []) {
    if (b.t === 'h') { heading = heading ? `${heading} — ${plain(b.c)}` : plain(b.c); continue; }
    if (b.t !== 'p') continue;
    blockStart = true;
    for (const r of b.c || []) {
      if (typeof r === 'object' && r.v != null) {
        cur = out.get(r.v) || { verse: r.v, text: '', heading, para: blockStart && (!b.s || b.s === 'n' || b.s === 'b') ? 1 : 0 };
        out.set(r.v, cur); heading = null; blockStart = false;
        continue;
      }
      if (typeof r === 'object' && (r.n != null || r.br)) { if (r.br) add(' '); continue; }
      add(runText(r));
    }
    add(' ');
  }
  return [...out.values()].map((v) => ({ ...v, text: v.text.replace(/\s+/g, ' ').trim() })).filter((v) => v.text);
}

/** Blocks from plain verses (uploads split from a PDF, API texts). */
export function fromVerses(verses) {
  const blocks = []; let p = null;
  for (const v of verses) {
    if (v.heading) { blocks.push({ t: 'h', l: 3, c: [v.heading] }); p = null; }
    if (!p || v.para) { p = { t: 'p', c: [] }; blocks.push(p); }
    if (p.c.length) p.c.push(' ');
    p.c.push({ v: v.verse }, v.text);
  }
  return blocks;
}

// ---------- Free Use Bible API (bible.helloao.org) chapter content ----------
const notesText = (t) => String(t || '');
/** {content:[…], footnotes:[…]} of a helloao chapter → {blocks, notes} */
export function fromHelloao(chapter) {
  const blocks = []; const notes = {};
  let cur = null;
  const open = (s) => { cur = { t: 'p', c: [] }; if (s) cur.s = s; blocks.push(cur); return cur; };
  const push = (r) => { if (!cur) open(); if (typeof r === 'string' && cur.c.length && typeof cur.c[cur.c.length - 1] === 'string') cur.c[cur.c.length - 1] += r; else cur.c.push(r); };
  // last piece of text in the current block, ignoring verse numbers and note marks
  const lastText = () => { for (let i = (cur?.c.length || 0) - 1; i >= 0; i--) { const r = cur.c[i]; if (typeof r === 'string') return r; if (r.x) return r.x; } return ''; };
  const text = (s) => { if (!s) return; const lt = lastText(); const needSpace = lt && !/\s$/.test(lt) && !/^[\s.,;:!?’”)]/.test(s); push(needSpace ? ` ${s}` : s); };
  const verse = (n) => { if (cur && lastText() && !/\s$/.test(lastText())) push(' '); push({ v: n }); };
  for (const item of chapter.content || []) {
    if (item.type === 'heading') { blocks.push({ t: 'h', l: 3, c: [(item.content || []).map((x) => (typeof x === 'string' ? x : x.text || '')).join(' ')] }); cur = null; continue; }
    if (item.type === 'hebrew_subtitle') { cur = open('d'); for (const x of item.content || []) text(typeof x === 'string' ? x : x.text || ''); cur = null; continue; }
    if (item.type === 'line_break') { cur = null; continue; }
    if (item.type !== 'verse') continue;
    let first = true;
    for (const part of item.content || []) {
      if (typeof part === 'string') {
        if (!cur || (cur.s && cur.s.startsWith('q'))) open();
        if (first) { verse(item.number); first = false; }
        text(part);
        continue;
      }
      if (part.lineBreak) { cur = cur ? open(cur.s) : open(); continue; }
      if (part.noteId != null) { if (first) { verse(item.number); first = false; } push({ n: String(part.noteId) }); continue; }
      if (part.heading) { blocks.push({ t: 'h', l: 3, c: [part.heading] }); cur = null; continue; }
      if (part.text != null) {
        const style = part.poem ? `q${Math.min(4, part.poem)}` : part.descriptive ? 'd' : null;
        if (style) open(style); else if (!cur || (cur.s && cur.s !== 'n')) open();
        if (first) { verse(item.number); first = false; }
        if (part.wordsOfJesus) push({ x: part.text, f: 'woj' }); else text(part.text);
      }
    }
    if (first) { if (!cur) open(); verse(item.number); }
  }
  for (const f of chapter.footnotes || []) notes[String(f.noteId)] = { m: f.caller && f.caller !== '+' ? f.caller : '', c: [notesText(f.text)] };
  // marks for notes without their own mark: a, b, c …
  let i = 0;
  for (const id of Object.keys(notes)) if (!notes[id].m) notes[id].m = String.fromCharCode(97 + (i++ % 26));
  return { blocks: blocks.filter((b) => b.t !== 'p' || b.c.length), notes };
}

/** A note's text may hold references written "See Revelation 7:17|REV 7:17" (shown text | reference). */
export function noteParts(text) {
  const out = []; const re = /([^|]*?)([^\s|][^|]*?)\|([1-3]?[A-Z]{2,3}) (\d+)(?::(\d+))?(?:[-–]\d+)?/g;
  let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m[1]) out.push({ text: m[1] });
    // only the reference at the end of the shown text is the link ("Cited in Matthew 1:23 and Isaiah 7:14" → "Isaiah 7:14")
    const shown = m[2]; const rm = shown.match(/((?:[1-3] )?\p{Lu}[\p{L}]+(?: of \p{Lu}\p{L}+)? \d+(?::\d+(?:[–-]\d+)?)?)$/u);
    if (rm && rm.index > 0) out.push({ text: shown.slice(0, rm.index) });
    out.push({ text: rm ? rm[1] : shown, book: m[3], chapter: +m[4], verse: m[5] ? +m[5] : 1 });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
