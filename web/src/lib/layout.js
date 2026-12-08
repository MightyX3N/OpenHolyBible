// Page layout for the reader.
// Lines are measured with a canvas and placed by us, so whole Bible books (or whole ebooks) are laid out at once and
// text runs on from page to page like a printed book. Input is the shared book format (shared/content.js): blocks of runs.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const keyOf = (b, c, v) => `${b}.${c}.${v}`;
export const chapterKey = (b, c) => `${b}.${c}`;

let ctx = null;
const widths = new Map();
function measure(font, text) {
  const k = `${font}|${text}`;
  let w = widths.get(k);
  if (w === undefined) {
    ctx ??= document.createElement('canvas').getContext('2d');
    ctx.font = font; w = ctx.measureText(text).width;
    if (widths.size > 300000) widths.clear();
    widths.set(k, w);
  }
  return w;
}

export function fontFamilies() {
  const cs = getComputedStyle(document.documentElement);
  return { serif: cs.getPropertyValue('--serif').trim() || 'serif', sans: cs.getPropertyValue('--sans').trim() || 'sans-serif' };
}

/** Make sure the fonts are loaded before measuring (canvas would otherwise measure a fallback font). */
export async function fontsReady(fs, serif) {
  const f = fontFamilies(); const body = serif ? f.serif : f.sans;
  try {
    await Promise.all([
      `400 ${fs}px ${body}`, `500 ${fs}px ${body}`, `italic 400 ${fs}px ${body}`, `600 ${fs}px ${body}`, `italic 600 ${fs}px ${body}`,
      `600 11px ${f.sans}`, `600 ${Math.round(fs * 0.72)}px ${f.sans}`,
    ].map((x) => document.fonts.load(x)));
  } catch {}
}

// scripts written without spaces between words
const NOSPACE = /[฀-໿က-႟ក-៿぀-ヿ㐀-鿿豈-﫿가-힯]/;
const segmenters = new Map();
function words(text, lang) {
  const out = [];
  const lead = /^\s/.test(text);
  let first = true;
  for (const w of String(text).split(/\s+/)) {
    if (!w) continue;
    const glueFirst = first && !lead; first = false;
    if (NOSPACE.test(w) && typeof Intl !== 'undefined' && Intl.Segmenter) {
      let seg = segmenters.get(lang);
      if (!seg) { try { seg = new Intl.Segmenter(lang || undefined, { granularity: 'word' }); } catch { seg = new Intl.Segmenter(undefined, { granularity: 'word' }); } segmenters.set(lang, seg); }
      const parts = [];
      for (const s of seg.segment(w)) {
        if (!s.isWordLike && parts.length) parts[parts.length - 1] += s.segment; else parts.push(s.segment);
      }
      parts.forEach((p, i) => out.push({ t: p, glue: i > 0 || glueFirst }));
    } else out.push({ t: w, glue: glueFirst });
  }
  return out;
}

export function metrics(pw, ph, fs) {
  const padX = Math.round(Math.min(40, Math.max(18, pw * 0.06)));
  // the top margin holds the running head
  const padTop = Math.round(Math.min(52, Math.max(34, pw * 0.07)));
  const padBottom = 44;
  const lh = Math.round(fs * 1.6);
  return { padX, padTop, padBottom, lh, width: pw - padX * 2 - 2, height: ph - padTop - padBottom };
}

const runText = (r) => (typeof r === 'string' ? r : r.x || '');

/** Blocks for a chapter that only has verses (older data). */
export function blocksOf(ch) {
  if (ch.blocks) return ch.blocks;
  const blocks = []; let p = null;
  for (const v of ch.verses || []) {
    if (v.heading) { blocks.push({ t: 'h', l: 3, c: [v.heading] }); p = null; }
    if (!p || v.para) { p = { t: 'p', c: [] }; blocks.push(p); }
    if (p.c.length) p.c.push(' ');
    p.c.push({ v: v.verse }, v.text);
  }
  return blocks;
}

function styled(f, t) {
  const x = esc(t);
  return f === 'i' ? `<i>${x}</i>` : f === 'b' ? `<b>${x}</b>` : f === 'bi' ? `<b><i>${x}</i></b>` : f === 'sc' ? `<span class="sc">${x}</span>` : f === 'woj' ? `<span class="woj">${x}</span>` : f === 'sup' ? `<sup>${x}</sup>` : x;
}

/**
 * chapters: [{bookId, bookName, chapter, title, blocks, notes}] in reading order.
 * numbers: show verse numbers and "Book N" titles (Bibles). Without numbers (other books) every chapter starts a new page.
 * Returns pages: [{html, keys, start:{key, part}, lines:{chapterKey: n}, book, chapter}]
 */
export function layoutPages(chapters, { pw, ph, fs, serif, lang = 'en', dir = 'ltr', numbers = true, assetBase = '', titlePage = null }) {
  const f = fontFamilies();
  const body = serif ? f.serif : f.sans;
  const m = metrics(pw, ph, fs);
  const startSide = dir === 'rtl' ? 'right' : 'left';
  const fontFor = (style, size) => `${/i/.test(style || '') ? 'italic ' : ''}${/b/.test(style || '') ? 600 : 400} ${size}px ${body}`;
  const fontSup = `600 11px ${f.sans}`;
  const hs = Math.round(fs * 0.72);
  const fontHead = `600 ${hs}px ${f.sans}`;

  const pages = [];
  let page = null;
  let curBook = null; let curCh = null;
  let curHead = null;
  const newPage = () => { page = { parts: [], used: 0, keys: [], start: null, lines: {}, book: curBook, chapter: curCh, head: curHead, opener: false }; pages.push(page); };
  const room = () => m.height - page.used;
  const addKey = (k) => { if (k && page.keys[page.keys.length - 1] !== k) page.keys.push(k); };

  const wordW = (it, fsz) => {
    if (it.sup) return measure(fontSup, it.t) + 3;
    if (it.fn) return measure(fontSup, it.t) + 2;
    if (it.f === 'sc') return measure(fontFor('', Math.round(fsz * 0.8)), it.t.toUpperCase());
    return measure(fontFor(it.f, fsz), it.t);
  };
  /** wrap styled items into lines; items glued to the one before (verse number + word, note marks) stay together */
  function wrap(items, firstW, restW, fsz, capN = 0, capW = 0) {
    const space = measure(fontFor('', fsz), ' ');
    // join glued items into unbreakable groups
    const groups = [];
    for (const it of items) {
      if (groups.length && (it.glue || it.fn || groups[groups.length - 1].endsWithSup)) groups[groups.length - 1].items.push(it);
      else groups.push({ items: [it] });
      groups[groups.length - 1].endsWithSup = !!it.sup;
    }
    const gw = (g) => g.items.reduce((s, it) => s + wordW(it, fsz), 0);
    const lines = []; let line = []; let w = 0;
    const maxW = () => (lines.length < capN ? firstW - capW : lines.length ? restW : firstW);
    for (const g of groups) {
      const width = gw(g);
      const gap = line.length ? space : 0;
      if (line.length && w + gap + width > maxW()) { lines.push(line); line = []; w = 0; }
      if (!line.length && width > maxW()) {
        // one word wider than the line: split it by characters
        const it = g.items[g.items.length - 1];
        const head = g.items.slice(0, -1);
        let rest = it.t;
        while (rest) {
          let n = rest.length;
          const pre = head.reduce((s, x) => s + wordW(x, fsz), 0);
          while (n > 1 && pre + measure(fontFor(it.f, fsz), rest.slice(0, n)) > maxW()) n--;
          const piece = { ...it, t: rest.slice(0, n) }; rest = rest.slice(n);
          const ln = [...head.splice(0), piece];
          if (rest) lines.push(ln); else { line = ln; w = ln.reduce((s, x) => s + wordW(x, fsz), 0); }
        }
        continue;
      }
      line.push(...g.items.map((it, i) => (i === 0 ? { ...it, glue: false } : it))); w += gap + width;
    }
    if (line.length) lines.push(line);
    return lines;
  }

  function lineHtml(line) {
    let html = ''; let i = 0;
    while (i < line.length) {
      const k = line[i].key; let inner = '';
      let j = i;
      while (j < line.length && line[j].key === k) {
        const it = line[j];
        const sp = j > i && !it.glue && !it.fn ? ' ' : '';
        if (it.sup) inner += `${sp}<sup>${esc(it.t)}</sup>`;
        else if (it.fn) inner += `<sup class="fn" data-n="${esc(it.fn)}" data-ck="${it.ck}">${esc(it.t)}</sup>`;
        else inner += sp + styled(it.f, it.t);
        j++;
      }
      const tail = j < line.length && !line[j].glue && !line[j].fn ? ' ' : '';
      html += k ? `<span class="v" data-k="${k}">${inner}${tail}</span>` : `<span>${inner}${tail}</span>`;
      if (k) { addKey(k); if (!page.start) page.start = { key: k, part: line[i].part }; }
      i = j;
    }
    return html;
  }

  const titleSize = (big) => Math.round(fs * (big ? 1.8 : 1.4));

  newPage();
  // a title page in front of a book: its cover, title and author
  if (titlePage) {
    const coverH = titlePage.cover ? Math.round(m.height * 0.5) : 0;
    const tfs = Math.round(fs * 1.9);
    page.parts.push(`<div class="bk-tp" style="height:${m.height}px">${titlePage.cover ? `<img src="${esc(titlePage.cover)}" alt="" style="max-height:${coverH}px;max-width:${Math.round(m.width * 0.7)}px">` : '<span class="bk-orn">❦</span>'}<div class="t" style="font-size:${tfs}px">${esc(titlePage.title || '')}</div>${titlePage.author ? `<div class="a" style="font-size:${Math.round(fs * 0.9)}px">${esc(titlePage.author)}</div>` : ''}</div>`);
    page.opener = true; page.titlePage = true;
    newPage();
  }
  let prevBook = null;
  for (const ch of chapters) {
    const ck = chapterKey(ch.bookId, ch.chapter);
    curBook = ch.bookId; curCh = ch.chapter;
    const bookStart = ch.bookId !== prevBook && ch.chapter === 1;
    // a Bible book starts on a new page; in other books every chapter does
    // the running head: the chapter's own title in a book, "Genesis 6" in a Bible
    curHead = numbers ? `${ch.bookName} ${ch.chapter}` : (blocksOf(ch).find((b) => b.t === 'h' && b.l <= 2 && b.s !== 'k')?.c || []).map(runText).join('').trim() || String(ch.title || '').replace(/^.*?:\s*/, '');
    if ((ch.bookId !== prevBook || !numbers) && page.parts.length) newPage();
    page.book ??= ch.bookId; page.chapter ??= ch.chapter;
    if (!page.parts.length) page.head = curHead;
    // a book's chapter opens lower on its own page, like a printed book; a part with only a title sits lower still
    let opening = !numbers && !page.parts.length;
    if (opening) {
      const textless = !blocksOf(ch).some((b) => b.t === 'p' || b.t === 'img');
      const drop = Math.round(m.height * (textless ? 0.28 : 0.1));
      page.parts.push(`<div style="height:${drop}px"></div>`); page.used += drop; page.opener = true;
    }
    if (numbers && bookStart && !page.parts.length) page.opener = true;
    prevBook = ch.bookId;
    const countLine = () => { page.lines[ck] = (page.lines[ck] || 0) + 1; };
    let afterHead = true;

    // chapter title of a Bible ("Genesis 1"), kept with at least one line of text
    if (numbers) {
      const gap = page.parts.length ? Math.round(fs * 0.5) : 0;
      const th = Math.round(titleSize(bookStart) * 1.15) + (bookStart ? 14 : 10);
      if (room() < th + gap + m.lh) newPage();
      const g = page.parts.length ? gap : 0;
      page.parts.push(`<div class="bk-title${bookStart ? ' big' : ''}" style="margin-top:${g}px;height:${th - (bookStart ? 14 : 10)}px;margin-bottom:${bookStart ? 14 : 10}px;font-size:${titleSize(bookStart)}px" data-ck="${ck}">${esc(ch.bookName)} <span>${ch.chapter}</span></div>`);
      page.used += th + g;
      countLine();
    }

    let key = null; // current verse (or paragraph) key
    const partOf = {}; // how many lines of each verse are already placed
    const blocks = blocksOf(ch);
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      if (b.t === 'h') {
        const lvl = b.l || 3;
        const txt = (b.c || []).map(runText).join('').trim();
        if (!txt) continue;
        if (b.s === 'k') {
          // the small line over a chapter's title ("Chapter One", "4")
          const kfs = Math.round(fs * 0.7); const kh = Math.round(kfs * 2.2);
          if (room() < kh + m.lh * 3) newPage();
          page.parts.push(`<div class="bk-kick" style="height:${kh}px;line-height:${kh}px;font-size:${kfs}px">${esc(txt)}</div>`);
          page.used += kh; countLine(); afterHead = true; continue;
        }
        if (opening && lvl <= 2) {
          const size = Math.round(fs * 1.75); const font = `500 ${size}px ${body}`; const hl = Math.round(size * 1.2);
          const out = []; let line = '';
          for (const w of txt.split(/\s+/)) { const t2 = line ? `${line} ${w}` : w; if (line && measure(font, t2) > m.width * 0.9) { out.push(line); line = w; } else line = t2; }
          if (line) out.push(line);
          const after = Math.round(fs * 1.4); const rule = Math.round(fs * 0.9);
          page.parts.push(`<div class="bk-open" style="line-height:${hl}px;font-size:${size}px;margin-bottom:${after}px">${out.map(esc).join('<br>')}<span class="bk-rule" style="margin-top:${rule}px"></span></div>`);
          page.used += out.length * hl + rule + 1 + after; countLine(); afterHead = true; continue;
        }
        const nextIsText = () => m.lh;
        if (lvl >= 3) {
          const ls = hs * 0.04; const out = []; let line = '';
          for (const w of txt.split(/\s+/)) { const t2 = line ? `${line} ${w}` : w; if (line && measure(fontHead, t2) + ls * t2.length > m.width) { out.push(line); line = w; } else line = t2; }
          if (line) out.push(line);
          const hl = Math.round(hs * 1.45);
          if (room() < (page.parts.length ? 10 : 0) + out.length * hl + 4 + nextIsText()) newPage();
          const t0 = page.parts.length ? 10 : 0;
          page.parts.push(`<div class="bk-h" style="margin-top:${t0}px;margin-bottom:4px;line-height:${hl}px;font-size:${hs}px">${out.map(esc).join('<br>')}</div>`);
          page.used += t0 + out.length * hl + 4;
        } else {
          const size = Math.round(fs * (lvl === 1 ? 1.7 : 1.35));
          const font = `500 ${size}px ${body}`; const hl = Math.round(size * 1.2);
          const out = []; let line = '';
          for (const w of txt.split(/\s+/)) { const t2 = line ? `${line} ${w}` : w; if (line && measure(font, t2) > m.width) { out.push(line); line = w; } else line = t2; }
          if (line) out.push(line);
          const top = Math.round(fs * (lvl === 1 ? 1.4 : 0.8)); const bottom = Math.round(fs * (lvl === 1 ? 1 : 0.6));
          if (room() < (page.parts.length ? top : 0) + out.length * hl + bottom + nextIsText()) newPage();
          const t0 = page.parts.length ? top : 0;
          page.parts.push(`<div class="bk-hh l${lvl}" style="margin-top:${t0}px;margin-bottom:${bottom}px;line-height:${hl}px;font-size:${size}px">${out.map(esc).join('<br>')}</div>`);
          page.used += t0 + out.length * hl + bottom;
        }
        countLine(); afterHead = true;
        continue;
      }
      if (b.t === 'hr') {
        if (room() < m.lh * 2) newPage();
        else { page.parts.push(`<div class="bk-hr" style="height:${m.lh}px;line-height:${m.lh}px">⁂</div>`); page.used += m.lh; }
        afterHead = true; continue;
      }
      if (b.t === 'img') {
        const iw0 = b.w || 600; const ih0 = b.h || 400;
        let w = Math.min(m.width, iw0); let h = Math.round(w * ih0 / iw0);
        const maxH = Math.round(m.height * 0.8);
        if (h > maxH) { h = maxH; w = Math.round(h * iw0 / ih0); }
        const cfs = Math.round(fs * 0.85);
        const capLines = b.cap ? Math.max(1, Math.ceil(measure(`italic 400 ${cfs}px ${body}`, b.cap) / m.width)) : 0;
        const capH = capLines * Math.round(cfs * 1.4) + (capLines ? 4 : 0);
        const total = h + capH;
        if (room() < total + 10 && page.parts.length) newPage();
        page.parts.push(`<figure class="bk-fig" style="height:${total}px;margin:0 0 10px"><img src="${esc(assetBase + b.src)}" alt="${esc(b.alt || '')}" style="width:${w}px;height:${h}px">${b.cap ? `<figcaption style="font-size:${cfs}px">${esc(b.cap)}</figcaption>` : ''}</figure>`);
        page.used += total + 10; countLine();
        afterHead = false; continue;
      }
      if (b.t !== 'p') continue;

      // ---- paragraph ----
      const s = b.s || '';
      const poetry = /^q\d/.test(s) ? +s.slice(1) : 0;
      const fsz = s === 'd' ? Math.round(fs * 0.92) : fs;
      const lh = s === 'd' ? Math.round(fsz * 1.5) : m.lh;
      const em = fsz;
      let firstIndent = 0; let restIndent = 0; let rightIndent = 0;
      if (poetry) { firstIndent = em * (0.4 + (poetry - 1) * 1.2); restIndent = firstIndent + em * 1.6; }
      else if (s === 'b') { firstIndent = restIndent = em * 1.4; rightIndent = em * 0.8; }
      else if (s === 'li') { firstIndent = em * 0.2; restIndent = em * 1.4; }
      else if (s !== 'd' && s !== 'n' && s !== 'c' && !afterHead) firstIndent = em * 1.2;
      const items = [];
      if (s === 'li') items.push({ key, t: '•', f: '', part: 0 });
      let pendingSup = null;
      let prevTrail = true; // did the text before end with a space?
      for (const r of b.c || []) {
        if (typeof r === 'object' && r.v != null) {
          key = keyOf(ch.bookId, ch.chapter, r.v); partOf[key] = partOf[key] || 0;
          if (numbers) pendingSup = String(r.v);
          prevTrail = true;
          continue;
        }
        if (typeof r === 'object' && r.n != null) {
          const note = ch.notes?.[r.n];
          if (note) items.push({ key, t: note.m || '*', fn: r.n, ck, glue: true });
          continue;
        }
        if (typeof r === 'object' && r.br) { items.push({ key, br: true }); continue; }
        const style = typeof r === 'string' ? (s === 'd' ? 'i' : '') : (r.f || (s === 'd' ? 'i' : ''));
        const txt = runText(r);
        const list = words(txt, lang);
        const joinPrev = !prevTrail && !/^\s/.test(txt);
        prevTrail = /\s$/.test(txt);
        list.forEach((w, wi) => {
          const glue = (wi === 0 ? joinPrev : w.glue) && items.length > 0 && !items[items.length - 1].br;
          if (pendingSup) { items.push({ key, t: pendingSup, sup: true, glue: false, part: partOf[key] }); pendingSup = null; items.push({ key, t: w.t, f: style, glue: true, part: partOf[key] }); }
          else items.push({ key, t: w.t, f: style, glue, part: partOf[key] });
        });
      }
      if (pendingSup) items.push({ key, t: pendingSup, sup: true, part: partOf[key] });
      // the first paragraph of a book's chapter starts with a large first letter over three lines
      let cap = null;
      if (opening && !numbers && !s && items.length && items[0].t && /\p{L}/u.test(items[0].t)) {
        const t0 = items[0].t; const n = (t0.match(/^[‘“'"(]*\p{L}/u) || [''])[0].length;
        if (n && t0.length > n) {
          const capN = 3; const capSize = Math.round(m.lh * capN * 0.82);
          const capFont = `500 ${capSize}px ${body}`;
          cap = { letter: t0.slice(0, n), n: capN, w: Math.ceil(measure(capFont, t0.slice(0, n))) + Math.round(fs * 0.35), size: capSize };
          items[0] = { ...items[0], t: t0.slice(n) };
          firstIndent = 0; restIndent = 0;
        }
      }
      opening = false;
      // explicit line breaks: wrap the pieces separately
      const pieces = [[]];
      for (const it of items) { if (it.br) pieces.push([]); else pieces[pieces.length - 1].push(it); }
      const avail = m.width - rightIndent;
      const lines = [];
      pieces.forEach((pc, pi) => { if (pc.length) for (const l of wrap(pc, avail - (pi === 0 ? firstIndent : restIndent), avail - restIndent, fsz, pi === 0 && cap ? cap.n : 0, cap ? cap.w : 0)) lines.push({ items: l, first: pi === 0 && !lines.length }); });
      const nextB = blocks[bi + 1];
      const gapAfter = poetry ? (nextB && /^q\d/.test(nextB.s || '') ? 0 : Math.round(fs * 0.4)) : s === 'li' ? Math.round(fs * 0.15) : Math.round(fs * 0.4);
      const cls = s === 'd' ? 'ln d' : s === 'c' ? 'ln c' : poetry ? 'ln q' : 'ln';
      lines.forEach((ln, li) => {
        if (room() < lh) newPage();
        const ind = cap && li < cap.n ? cap.w : ln.first ? firstIndent : restIndent;
        const ga = li === lines.length - 1 ? gapAfter : 0;
        let html = lineHtml(ln.items);
        if (cap && li === 0) html = `<span class="bk-cap" style="font-size:${cap.size}px;line-height:${cap.size}px;${startSide}:0">${esc(cap.letter)}</span>${html}`;
        page.parts.push(`<div class="${cls}" style="height:${lh}px;line-height:${lh}px${cap && li === 0 ? ';position:relative' : ''}${s === 'd' ? `;font-size:${fsz}px` : ''}${ind ? `;padding-${startSide}:${Math.round(ind)}px` : ''}${ga ? `;margin-bottom:${ga}px` : ''}">${html}</div>`);
        page.used += lh + ga; countLine();
        // the next line of a verse is the next "part" of it (to find the same place after a new layout)
        const seen = new Set();
        for (const it of ln.items) if (it.key && !seen.has(it.key)) { seen.add(it.key); partOf[it.key] = (partOf[it.key] || 0) + 1; }
        for (const later of lines.slice(li + 1)) for (const it of later.items) if (it.key && seen.has(it.key)) it.part = partOf[it.key];
      });
      afterHead = false;
    }
  }

  const out = pages.filter((pg) => pg.parts.length).map((pg) => ({
    html: pg.parts.join(''), keys: pg.keys, start: pg.start || { key: pg.keys[0], part: 0 }, lines: pg.lines, book: pg.book, chapter: pg.chapter,
    first: pg.keys[0] || null, last: pg.keys[pg.keys.length - 1] || null, head: pg.head, opener: pg.opener, titlePage: !!pg.titlePage,
  }));
  // the title page stands for the start of the book
  if (out[0]?.titlePage && out[1]) { out[0].start = out[1].start; out[0].book = out[1].book; out[0].chapter = out[1].chapter; }
  return out;
}

/** One long flowing text (scroll mode). */
export function flowHtml(chapters, numbers = true, assetBase = '') {
  let out = ''; let prevBook = null;
  for (const ch of chapters) {
    const ck = chapterKey(ch.bookId, ch.chapter);
    const big = ch.bookId !== prevBook && ch.chapter === 1; prevBook = ch.bookId;
    if (numbers) out += `<div class="bk-title flow${big ? ' big' : ''}" data-ck="${ck}">${esc(ch.bookName)} <span>${ch.chapter}</span></div>`;
    let key = null; let afterHead = true;
    for (const b of blocksOf(ch)) {
      if (b.t === 'h') { const t = esc((b.c || []).map(runText).join('')); out += (b.l || 3) >= 3 ? `<div class="bk-h flow">${t}</div>` : `<div class="bk-hh flow l${b.l}">${t}</div>`; afterHead = true; continue; }
      if (b.t === 'hr') { out += '<div class="bk-hr flow">⁂</div>'; continue; }
      if (b.t === 'img') { out += `<figure class="bk-fig flow"><img src="${esc(assetBase + b.src)}" alt="${esc(b.alt || '')}">${b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : ''}</figure>`; continue; }
      if (b.t !== 'p') continue;
      const s = b.s || '';
      const cls = /^q\d/.test(s) ? `bk-p q q${s.slice(1)}` : s === 'd' ? 'bk-p d' : s === 'b' ? 'bk-p bq' : s === 'li' ? 'bk-p li' : s === 'c' ? 'bk-p c' : `bk-p${afterHead || s === 'n' ? ' first' : ''}`;
      let h = ''; let open = false;
      const openSpan = () => { if (!open && key) { h += `<span class="v" data-k="${key}">`; open = true; } };
      for (const r of b.c || []) {
        if (typeof r === 'object' && r.v != null) { if (open) h += '</span>'; open = false; key = keyOf(ch.bookId, ch.chapter, r.v); openSpan(); if (numbers) h += `<sup>${r.v}</sup>`; continue; }
        if (typeof r === 'object' && r.n != null) { const n = ch.notes?.[r.n]; if (n) { openSpan(); h += `<sup class="fn" data-n="${esc(r.n)}" data-ck="${ck}">${esc(n.m || '*')}</sup>`; } continue; }
        if (typeof r === 'object' && r.br) { h += '<br>'; continue; }
        openSpan();
        h += styled(typeof r === 'string' ? (s === 'd' ? 'i' : '') : r.f, runText(r));
      }
      if (open) h += '</span>';
      out += `<p class="${cls}">${s === 'li' ? '• ' : ''}${h}</p>`;
      afterHead = false;
    }
  }
  return out;
}
