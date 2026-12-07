// Page layout for the reader.
// Lines are measured with a canvas (fast and exact for the loaded fonts) and placed by us, so a whole Bible book
// can be laid out in one go and chapters run on from page to page like a printed Bible.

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
    if (widths.size > 200000) widths.clear();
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
      document.fonts.load(`400 ${fs}px ${body}`), document.fonts.load(`500 ${fs}px ${body}`),
      document.fonts.load(`600 11px ${f.sans}`), document.fonts.load(`600 ${Math.round(fs * 0.72)}px ${f.sans}`),
    ]);
  } catch {}
}

// scripts written without spaces between words
const NOSPACE = /[฀-໿က-႟ក-៿぀-ヿ㐀-鿿豈-﫿가-힯]/;
const segmenters = new Map();
function words(text, lang) {
  const out = [];
  for (const w of String(text).split(/\s+/)) {
    if (!w) continue;
    if (NOSPACE.test(w) && typeof Intl !== 'undefined' && Intl.Segmenter) {
      let seg = segmenters.get(lang);
      if (!seg) { try { seg = new Intl.Segmenter(lang || undefined, { granularity: 'word' }); } catch { seg = new Intl.Segmenter(undefined, { granularity: 'word' }); } segmenters.set(lang, seg); }
      const parts = [];
      for (const s of seg.segment(w)) {
        // punctuation stays with the word before it
        if (!s.isWordLike && parts.length) parts[parts.length - 1].t += s.segment; else parts.push({ t: s.segment, glue: true });
      }
      parts.forEach((p, i) => out.push({ t: p.t, glue: i > 0 }));
    } else out.push({ t: w, glue: false });
  }
  return out;
}

export function metrics(pw, ph, fs) {
  const padX = Math.round(Math.min(40, Math.max(18, pw * 0.06)));
  const padTop = Math.round(Math.min(36, Math.max(18, pw * 0.04)));
  const padBottom = 44;
  const lh = Math.round(fs * 1.6);
  return { padX, padTop, padBottom, lh, width: pw - padX * 2 - 2, height: ph - padTop - padBottom };
}

/**
 * chapters: [{bookId, bookName, chapter, verses:[{verse,text,heading,para}]}] in reading order.
 * Returns pages: [{html, keys:[verse keys in order], start:{key, part}, lines:{chapterKey: count}, first, last}]
 */
export function layoutPages(chapters, { pw, ph, fs, serif, lang = 'en', dir = 'ltr', numbers = true }) {
  const f = fontFamilies();
  const body = serif ? f.serif : f.sans;
  const fontBody = `400 ${fs}px ${body}`;
  const fontSup = `600 11px ${f.sans}`;
  const hs = Math.round(fs * 0.72);
  const fontHead = `600 ${hs}px ${f.sans}`;
  const m = metrics(pw, ph, fs);
  const space = measure(fontBody, ' ');
  const indent = fs * 1.2;

  const pages = [];
  let page = null;
  let curBook = null;
  const newPage = () => {
    page = { parts: [], used: 0, keys: [], start: null, lines: {}, book: curBook };
    pages.push(page);
  };
  const room = () => m.height - page.used;
  const addKey = (k) => { if (page.keys[page.keys.length - 1] !== k) page.keys.push(k); };
  const countLine = (ck) => { page.lines[ck] = (page.lines[ck] || 0) + 1; };

  const titleSize = (big) => Math.round(fs * (big ? 1.8 : 1.4));
  const titleH = (big) => Math.round(titleSize(big) * 1.15) + (big ? 14 : 10);
  const headLines = (text) => {
    // headings can wrap; letter spacing .04em
    const ls = hs * 0.04;
    const out = []; let line = '';
    for (const w of String(text).split(/\s+/)) {
      const tryL = line ? `${line} ${w}` : w;
      if (line && measure(fontHead, tryL) + ls * tryL.length > m.width) { out.push(line); line = w; } else line = tryL;
    }
    if (line) out.push(line);
    return out;
  };
  const headLH = Math.round(hs * 1.45);

  newPage();
  let prevBook = null;
  for (const ch of chapters) {
    const ck = chapterKey(ch.bookId, ch.chapter);
    const bookStart = ch.bookId !== prevBook && ch.chapter === 1;
    // every Bible book starts on a new page
    curBook = ch.bookId;
    if (ch.bookId !== prevBook && page.parts.length) newPage();
    page.book ??= ch.bookId;
    prevBook = ch.bookId;

    // chapter title, kept together with at least one line of text (books that are not Bibles: only the book title)
    let afterTitle = true;
    if (numbers || bookStart) {
      const gapBefore = page.parts.length ? Math.round(fs * 0.5) : 0;
      const th = titleH(bookStart) + gapBefore;
      if (room() < th + m.lh) newPage();
      const g = page.parts.length ? gapBefore : 0;
      page.parts.push(`<div class="bk-title${bookStart ? ' big' : ''}" style="margin-top:${g}px;height:${titleH(bookStart) - (bookStart ? 14 : 10)}px;margin-bottom:${bookStart ? 14 : 10}px;font-size:${titleSize(bookStart)}px" data-ck="${ck}">${esc(ch.bookName)}${numbers ? ` <span>${ch.chapter}</span>` : ''}</div>`);
      page.used += titleH(bookStart) + g;
    } else if (page.parts.length) { page.used += Math.round(fs * 0.8); page.parts.push(`<div style="height:${Math.round(fs * 0.8)}px"></div>`); }

    // group verses into paragraphs
    const paras = [];
    let para = null;
    for (const v of ch.verses) {
      if (v.heading) { paras.push({ heading: v.heading }); para = null; }
      if (!para || v.para) { para = { verses: [] }; paras.push(para); }
      para.verses.push(v);
    }

    for (const p of paras) {
      if (p.heading) {
        const hl = headLines(p.heading);
        const h = 10 + hl.length * headLH + 4;
        if (room() < h + m.lh) newPage();
        const top = page.parts.length ? 10 : 0;
        page.parts.push(`<div class="bk-h" style="margin-top:${top}px;margin-bottom:4px;line-height:${headLH}px;font-size:${hs}px">${hl.map(esc).join('<br>')}</div>`);
        page.used += top + hl.length * headLH + 4;
        afterTitle = true;
        continue;
      }
      // lay the paragraph out in lines
      let lineItems = []; let lineW = 0; let firstLine = true; let lineCount = 0;
      const maxW = () => m.width - (firstLine && !afterTitle ? indent : 0);
      const flushLine = (last) => {
        if (room() < m.lh) { newPage(); firstLine = false; }
        // merge consecutive pieces of the same verse
        let html = '';
        let i = 0;
        while (i < lineItems.length) {
          const k = lineItems[i].key; let txt = ''; let sup = '';
          let j = i;
          while (j < lineItems.length && lineItems[j].key === k) { const it = lineItems[j]; if (it.sup) sup = `<sup>${esc(it.sup)}</sup>`; else txt += (txt && !it.glue ? ' ' : '') + esc(it.t); j++; }
          const nextIsOther = j < lineItems.length;
          html += `<span class="v" data-k="${k}">${sup}${txt}${nextIsOther ? ' ' : ''}</span>`;
          addKey(k);
          if (!page.start) page.start = { key: k, part: lineItems[i].part };
          i = j;
        }
        const ind = firstLine && !afterTitle ? indent : 0;
        const gapAfter = last ? Math.round(fs * 0.4) : 0;
        page.parts.push(`<div class="ln" style="height:${m.lh}px;line-height:${m.lh}px${ind ? `;padding-${dir === 'rtl' ? 'right' : 'left'}:${ind}px` : ''}${gapAfter ? `;margin-bottom:${gapAfter}px` : ''}">${html}</div>`);
        page.used += m.lh + gapAfter;
        countLine(ck);
        lineCount++;
        lineItems = []; lineW = 0; firstLine = false;
      };
      for (const v of p.verses) {
        const k = keyOf(ch.bookId, ch.chapter, v.verse);
        const supW = numbers ? measure(fontSup, String(v.verse)) + 3 : 0;
        const ws = words(v.text, lang);
        let part = 0;
        let pendingSup = numbers;
        for (let wi = 0; wi < ws.length; wi++) {
          const w = ws[wi];
          let ww = measure(fontBody, w.t);
          const lead = pendingSup ? supW : 0;
          const gap = lineItems.length && !w.glue ? space : 0;
          if (lineItems.length && lineW + gap + lead + ww > maxW()) { flushLine(false); part++; }
          // a single word wider than the line: split it by characters
          if (!lineItems.length && lead + ww > maxW()) {
            let rest = w.t;
            while (rest) {
              let n = rest.length;
              while (n > 1 && (pendingSup ? supW : 0) + measure(fontBody, rest.slice(0, n)) > maxW()) n--;
              const piece = rest.slice(0, n); rest = rest.slice(n);
              if (pendingSup) { lineItems.push({ key: k, sup: String(v.verse), part }); pendingSup = false; }
              lineItems.push({ key: k, t: piece, glue: false, part });
              lineW = measure(fontBody, piece) + supW;
              if (rest) { flushLine(false); part++; }
            }
            continue;
          }
          const g2 = lineItems.length && !w.glue ? space : 0;
          if (pendingSup) { lineItems.push({ key: k, sup: String(v.verse), part }); lineW += (lineItems.length > 1 ? space : 0) + supW; pendingSup = false; lineItems.push({ key: k, t: w.t, glue: true, part }); lineW += ww; }
          else { lineItems.push({ key: k, t: w.t, glue: w.glue, part }); lineW += g2 + ww; }
        }
        if (!ws.length && numbers) { lineItems.push({ key: k, sup: String(v.verse), part }); lineW += supW; }
      }
      if (lineItems.length) flushLine(true);
      else page.used += Math.round(fs * 0.4);
      afterTitle = false;
      void lineCount;
    }
  }

  return pages.filter((pg) => pg.parts.length).map((pg) => ({
    html: pg.parts.join(''), keys: pg.keys, start: pg.start || { key: pg.keys[0], part: 0 }, lines: pg.lines, book: pg.book,
    first: pg.keys[0] || null, last: pg.keys[pg.keys.length - 1] || null,
  }));
}

/** One long flowing text (scroll mode). */
export function flowHtml(chapters, numbers = true) {
  let out = ''; let prevBook = null;
  for (const ch of chapters) {
    const ck = chapterKey(ch.bookId, ch.chapter);
    const big = ch.bookId !== prevBook && ch.chapter === 1; prevBook = ch.bookId;
    if (numbers || big) out += `<div class="bk-title flow${big ? ' big' : ''}" data-ck="${ck}">${esc(ch.bookName)}${numbers ? ` <span>${ch.chapter}</span>` : ''}</div>`;
    let open = false; let first = true;
    for (const v of ch.verses) {
      if (v.heading) { if (open) { out += '</p>'; open = false; } out += `<div class="bk-h flow">${esc(v.heading)}</div>`; first = true; }
      if (!open || v.para) { if (open) out += '</p>'; out += `<p class="bk-p${first ? ' first' : ''}">`; open = true; first = false; }
      out += `<span class="v" data-k="${keyOf(ch.bookId, ch.chapter, v.verse)}">${numbers ? `<sup>${v.verse}</sup>` : ''}${esc(v.text)} </span>`;
    }
    if (open) out += '</p>';
  }
  return out;
}
