<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import { PageFlip } from 'page-flip';
  import { t } from '../lib/i18n.js';

  /** verses: [{verse, text, heading, para}], marks: {verse: color}, alt: optional [{verse,text}] shown as the right-hand AI version */
  let {
    verses = [], bookName = '', chapter = 1, startVerse = null, startAtEnd = false, selected = null, playing = null, marks = {},
    fontSize = 19, serif = true, layout = 'auto', fill = false, label = '', turn = 'curl',
    onVerseTap, onBlankTap, onEdge, onPage, onSwipeUp,
  } = $props();

  let host; // measured container
  let bookEl; // page-flip root
  let flip = null;
  let pages = $state([]); // [{html, firstVerse, lastVerse}]
  let current = $state(0);
  let size = $state({ w: 0, h: 0 });
  let two = $state(false);
  let ro;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function blocks() {
    const out = [{ type: 'title' }];
    let para = null;
    for (const v of verses) {
      if (v.heading) { out.push({ type: 'heading', text: v.heading }); para = null; }
      if (!para || v.para) { para = { type: 'para', verses: [] }; out.push(para); }
      para.verses.push(v);
    }
    return out;
  }

  function paginate(pw, ph) {
    const m = document.createElement('div');
    m.className = 'bk-page bk-measure';
    m.style.cssText = `width:${pw}px;height:${ph}px;position:absolute;visibility:hidden;left:-99999px;top:0;--fs:${fontSize}px;font-family:${serif ? 'var(--serif)' : 'var(--sans)'}`;
    const inner = document.createElement('div'); inner.className = 'bk-inner'; inner.style.cssText = `--fs:${fontSize}px;font-family:${serif ? 'var(--serif)' : 'var(--sans)'}`; m.appendChild(inner);
    document.body.appendChild(m);
    const over = () => inner.scrollHeight > inner.clientHeight + 1;
    const result = [];
    let first = null; let last = null;
    const flush = () => { result.push({ html: inner.innerHTML, firstVerse: first, lastVerse: last }); inner.innerHTML = ''; first = null; last = null; };
    const verseHtml = (v, text, withNum) => `<span class="v" data-verse="${v.verse}">${withNum ? `<sup>${v.verse}</sup>` : ''}${esc(text)} </span>`;

    for (const b of blocks()) {
      if (b.type === 'title') {
        inner.insertAdjacentHTML('beforeend', `<h2 class="bk-title">${esc(bookName)} <span>${chapter}</span></h2>`);
        continue;
      }
      if (b.type === 'heading') {
        inner.insertAdjacentHTML('beforeend', `<h3 class="bk-h">${esc(b.text)}</h3>`);
        if (over()) { inner.lastElementChild.remove(); flush(); inner.insertAdjacentHTML('beforeend', `<h3 class="bk-h">${esc(b.text)}</h3>`); }
        continue;
      }
      let p = document.createElement('p'); p.className = 'bk-p'; inner.appendChild(p);
      for (const v of b.verses) {
        p.insertAdjacentHTML('beforeend', verseHtml(v, v.text, true));
        if (!over()) { first ??= v.verse; last = v.verse; continue; }
        p.lastElementChild.remove();
        // try to fit part of the verse on this page, word by word
        const words = v.text.split(' ');
        let lo = 0; let hi = words.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          p.insertAdjacentHTML('beforeend', verseHtml(v, words.slice(0, mid).join(' '), true));
          const o = over(); p.lastElementChild.remove();
          if (o) hi = mid - 1; else lo = mid;
        }
        let rest = words;
        let num = true;
        if (lo > 2) { p.insertAdjacentHTML('beforeend', verseHtml(v, words.slice(0, lo).join(' '), true)); first ??= v.verse; last = v.verse; rest = words.slice(lo); num = false; }
        if (!p.childNodes.length) p.remove();
        flush();
        p = document.createElement('p'); p.className = 'bk-p cont'; inner.appendChild(p);
        // the rest may itself need several pages (very long verses on tiny screens)
        while (rest.length) {
          p.insertAdjacentHTML('beforeend', verseHtml(v, rest.join(' '), num));
          if (!over()) { first ??= v.verse; last = v.verse; rest = []; break; }
          p.lastElementChild.remove();
          let lo2 = 1; let hi2 = rest.length;
          while (lo2 < hi2) {
            const mid = Math.ceil((lo2 + hi2) / 2);
            p.insertAdjacentHTML('beforeend', verseHtml(v, rest.slice(0, mid).join(' '), num));
            const o = over(); p.lastElementChild.remove();
            if (o) hi2 = mid - 1; else lo2 = mid;
          }
          p.insertAdjacentHTML('beforeend', verseHtml(v, rest.slice(0, lo2).join(' '), num));
          first ??= v.verse; last = v.verse; rest = rest.slice(lo2); num = false;
          flush(); p = document.createElement('p'); p.className = 'bk-p cont'; inner.appendChild(p);
        }
      }
    }
    if (inner.textContent.trim()) flush();
    m.remove();
    return result;
  }

  function measure() {
    const r = host.getBoundingClientRect();
    const padX = fill ? 12 : 24; const padY = fill ? 12 : 20;
    const W = Math.max(240, r.width - padX * 2); const H = Math.max(300, r.height - padY * 2);
    const wantTwo = layout === 'two' ? W >= 520 : layout === 'one' ? false : (W >= 760 && W / H > 1.05);
    const pw = Math.floor(Math.min(wantTwo ? W / 2 : W, fill ? 900 : 620));
    return { pw, ph: Math.floor(Math.min(H, wantTwo ? pw * 1.6 : H)), two: wantTwo };
  }

  let track = null; // slide / scroll container
  async function build(targetVerse = null, atEnd = false) {
    if (!host || !verses.length) return;
    const m0 = measure();
    const { pw } = m0; let { ph } = m0; const tw = turn === 'scroll' ? false : m0.two;
    size = { w: pw, h: ph };
    two = tw;
    pages = turn === 'scroll' ? paginate(pw, 1e7) : paginate(pw, ph);
    await tick();
    if (flip) { try { flip.destroy(); } catch {} flip = null; }
    track = null;
    const stage = host.querySelector('.bk-stage');
    const makePage = (pg, i, cls = '') => {
      const d = document.createElement('div');
      d.className = `bk-page ${tw ? (i % 2 ? 'right' : 'left') : 'right'} ${cls}`;
      // page-flip rewrites the page element's style, so text settings live on the inner block
      d.innerHTML = `<div class="bk-inner" style="--fs:${fontSize}px;font-family:${serif ? 'var(--serif)' : 'var(--sans)'}">${pg.html}</div>${turn === 'scroll' ? '' : `<span class="bk-num">${i + 1}</span>`}`;
      return d;
    };
    let start = 0;
    if (atEnd) start = pages.length - 1;
    else if (targetVerse) { const i = pages.findIndex((p) => p.lastVerse != null && p.lastVerse >= targetVerse); start = i < 0 ? 0 : i; }
    if (tw && start % 2 === 1) start -= 1;
    if (turn === 'curl') {
      bookEl = document.createElement('div');
      bookEl.className = 'bk-flip';
      stage.replaceChildren(bookEl);
      const nodes = pages.map((pg, i) => { const d = makePage(pg, i); d.dataset.density = 'soft'; return d; });
      flip = new PageFlip(bookEl, {
        width: pw, height: ph, size: 'fixed', showCover: false, usePortrait: !tw, autoSize: false,
        maxShadowOpacity: 0.35, drawShadow: true, flippingTime: 650, mobileScrollSupport: false,
        disableFlipByClick: true, startPage: start, swipeDistance: 30, showPageCorners: true,
      });
      flip.loadFromHTML(nodes);
      current = start;
      flip.on('flip', (e) => { current = e.data; report(); });
    } else if (turn === 'slide') {
      track = document.createElement('div');
      track.className = 'bk-track';
      track.style.setProperty('--pw', `${pw}px`);
      for (let i = 0; i < pages.length; i++) track.appendChild(makePage(pages[i], i));
      stage.replaceChildren(track);
      current = start; slideTo(start, false);
    } else {
      // scroll: one long page
      const r = host.getBoundingClientRect();
      size = { w: pw, h: Math.max(300, r.height - (fill ? 24 : 40)) };
      track = document.createElement('div');
      track.className = 'bk-scroll';
      track.style.height = `${size.h}px`;
      const pg = makePage(pages[0] || { html: '' }, 0, 'scrollpage');
      track.appendChild(pg);
      stage.replaceChildren(track);
      current = 0;
      track.addEventListener('scroll', onScroll, { passive: true });
      await tick();
      if (atEnd) track.scrollTop = track.scrollHeight;
      else if (targetVerse) { const el = track.querySelector(`.v[data-verse="${targetVerse}"]`); if (el) track.scrollTop = el.offsetTop - 20; }
    }
    applyMarks();
    report();
  }

  function slideTo(i, animate = true) {
    if (!track) return;
    current = Math.max(0, Math.min(i, pages.length - 1));
    track.style.transition = animate ? 'transform .35s ease' : 'none';
    track.style.transform = `translateX(${-current * size.w}px)`;
    report();
  }
  let scrollTimer;
  function onScroll() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const top = track.scrollTop;
      const vs = [...track.querySelectorAll('.v')];
      const first = vs.find((el) => el.offsetTop + el.offsetHeight > top + 10);
      const lastVisible = [...vs].reverse().find((el) => el.offsetTop < top + track.clientHeight - 10);
      onPage?.({ index: 0, count: 1, firstVerse: first ? +first.dataset.verse : 1, lastVerse: lastVisible ? +lastVisible.dataset.verse : 1,
        atEnd: top + track.clientHeight >= track.scrollHeight - 4, atStart: top <= 4 });
    }, 120);
  }

  function report() {
    const idx = [current, two ? current + 1 : current].filter((i) => i < pages.length);
    const f = pages[idx[0]]?.firstVerse; const l = pages[idx[idx.length - 1]]?.lastVerse;
    onPage?.({ index: current, count: pages.length, firstVerse: f ?? 1, lastVerse: l ?? f ?? 1, atEnd: idx[idx.length - 1] >= pages.length - 1, atStart: current === 0 });
  }

  export function next() {
    if (turn === 'scroll' && track) { if (track.scrollTop + track.clientHeight >= track.scrollHeight - 4) onEdge?.('next'); else track.scrollBy({ top: track.clientHeight * 0.9, behavior: 'smooth' }); return; }
    const lastVisible = two ? current + 1 : current;
    if (lastVisible >= pages.length - 1) { onEdge?.('next'); return; }
    if (turn === 'slide') slideTo(current + (two ? 2 : 1)); else flip?.flipNext();
  }
  export function prev() {
    if (turn === 'scroll' && track) { if (track.scrollTop <= 4) onEdge?.('prev'); else track.scrollBy({ top: -track.clientHeight * 0.9, behavior: 'smooth' }); return; }
    if (current === 0) { onEdge?.('prev'); return; }
    if (turn === 'slide') slideTo(current - (two ? 2 : 1)); else flip?.flipPrev();
  }
  export function showVerse(v) {
    if (turn === 'scroll' && track) {
      const el = track.querySelector(`.v[data-verse="${v}"]`);
      if (el && (el.offsetTop < track.scrollTop || el.offsetTop > track.scrollTop + track.clientHeight - 40)) track.scrollTo({ top: el.offsetTop - 20, behavior: 'smooth' });
      return;
    }
    if (turn === 'slide') { const i = pages.findIndex((p) => p.lastVerse != null && p.lastVerse >= v); if (i >= 0 && i !== current) slideTo(i); return; }
    if (!flip) return;
    const i = pages.findIndex((p) => p.lastVerse != null && p.lastVerse >= v);
    if (i < 0) return;
    const visible = two ? [current, current + 1] : [current];
    if (visible.includes(i)) return;
    if (i === current + (two ? 2 : 1)) flip.flipNext(); else flip.turnToPage(two ? i - (i % 2) : i);
    current = two ? i - (i % 2) : i; report();
  }

  function applyMarks() {
    if (!host) return;
    for (const el of host.querySelectorAll('.v')) {
      const n = +el.dataset.verse;
      el.classList.toggle('sel', n === selected);
      el.classList.toggle('play', n === playing);
      el.dataset.mark = marks[n] || '';
    }
  }
  $effect(() => { selected; playing; marks; applyMarks(); });

  // taps: detect our own taps before page-flip handles the drag
  let down = null;
  /** A tap inside a paragraph but not on words (indent, line end): pick the closest verse on that line. */
  function nearestVerse(p, x, y) {
    let best = null; let bestD = Infinity;
    for (const el of p.querySelectorAll('.v')) {
      for (const r of el.getClientRects()) {
        if (y < r.top - 4 || y > r.bottom + 4) continue;
        const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        if (dx < bestD) { bestD = dx; best = el; }
      }
    }
    return best;
  }
  function pd(e) { down = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target }; }
  function pu(e) {
    if (!down) return;
    const dx = e.clientX - down.x; const dy = e.clientY - down.y; const dt = Date.now() - down.t;
    const d = down; down = null;
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 600) {
      let v = d.target.closest?.('.v');
      if (!v && d.target.closest?.('.bk-p')) v = nearestVerse(d.target.closest('.bk-p'), e.clientX, e.clientY);
      if (v) onVerseTap?.(+v.dataset.verse, e); else onBlankTap?.(e);
      return;
    }
    // swipe beyond the first/last page moves to the next/previous chapter
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (turn === 'slide') { if (dx < 0) next(); else prev(); return; }
      const lastVisible = two ? current + 1 : current;
      if (dx < 0 && (turn === 'scroll' || lastVisible >= pages.length - 1)) onEdge?.('next');
      if (dx > 0 && (turn === 'scroll' || current === 0)) onEdge?.('prev');
    }
    if (turn !== 'scroll' && dy < -60 && Math.abs(dy) > Math.abs(dx) * 1.5) onSwipeUp?.();
  }

  let lastKey = '';
  $effect(() => { const k = `${bookName}|${chapter}|${verses.length}|${verses[0]?.text?.length}|${fontSize}|${serif}|${layout}|${fill}|${turn}`; if (k !== lastKey && host) { lastKey = k; build(startVerse, startAtEnd); } });

  onMount(() => {
    let tmr;
    let lastW = 0; let lastH = 0;
    ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      if (Math.abs(r.width - lastW) < 2 && Math.abs(r.height - lastH) < 2) return;
      lastW = r.width; lastH = r.height;
      clearTimeout(tmr);
      tmr = setTimeout(() => { const v = pages[current]?.firstVerse; build(v); }, 150);
    });
    ro.observe(host);
  });
  onDestroy(() => { ro?.disconnect(); try { flip?.destroy(); } catch {} });
</script>

<div class="bk-host" class:fill bind:this={host} onpointerdowncapture={pd} onpointerupcapture={pu} role="region" aria-label={label || t('Book')}>
  <div class="bk-stage" class:clip={turn === 'slide'} style="width:{two ? size.w * 2 : size.w}px;height:{size.h}px"></div>
</div>

<style>
  .bk-host { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; position: relative; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  .bk-stage { position: relative; filter: drop-shadow(0 18px 30px rgba(0,0,0,.4)); }
  :global(.bk-page) { background: var(--page); color: var(--ink); overflow: hidden; position: relative; }
  .bk-stage.clip { overflow: hidden; border-radius: 4px; }
  :global(.bk-track) { display: flex; height: 100%; will-change: transform; }
  :global(.bk-track .bk-page) { flex: none; width: var(--pw); height: 100%; }
  :global(.bk-scroll) { overflow-y: auto; touch-action: pan-y; border-radius: 6px; background: var(--page); }
  :global(.bk-page.scrollpage) { overflow: visible; }
  :global(.bk-page.scrollpage .bk-inner) { position: static; overflow: visible; padding-bottom: 60px; }
  :global(.bk-inner) { position: absolute; inset: 0; padding: clamp(18px, 4%, 36px) clamp(18px, 6%, 40px) 44px; overflow: hidden; font-size: var(--fs); line-height: 1.6; }
  :global(.bk-page.left .bk-inner) { box-shadow: inset -18px 0 24px -16px rgba(60,40,20,.35); }
  :global(.bk-page.right .bk-inner) { box-shadow: inset 18px 0 24px -16px rgba(60,40,20,.35); }
  :global(.bk-title) { margin: 0 0 12px; font-weight: 500; font-size: calc(var(--fs) * 1.8); line-height: 1.1; }
  :global(.bk-title span) { color: var(--accent); }
  :global(.bk-h) { margin: 10px 0 6px; font-family: var(--sans); font-size: calc(var(--fs) * .72); font-weight: 600; letter-spacing: .04em; color: var(--muted2); }
  :global(.bk-p) { margin: 0 0 .4em; text-indent: 1.2em; }
  :global(.bk-p.cont), :global(.bk-title + .bk-p) { text-indent: 0; }
  :global(.bk-page .v) { border-radius: 3px; cursor: pointer; transition: background .15s; }
  :global(.bk-page .v sup) { font-family: var(--sans); font-size: 11px; font-weight: 600; color: var(--accent); margin-right: 3px; }
  :global(.bk-page .v[data-mark='yellow']) { background: rgba(243, 223, 168, .8); }
  :global(.bk-page .v[data-mark='green']) { background: rgba(190, 224, 190, .8); }
  :global(.bk-page .v[data-mark='blue']) { background: rgba(190, 210, 236, .8); }
  :global(.bk-page .v.sel) { background: var(--hl); box-shadow: 0 0 0 3px var(--hl); }
  :global(.bk-page .v.play) { background: var(--hl); box-shadow: 0 0 0 3px var(--hl); }
  :global(.bk-num) { position: absolute; bottom: 14px; left: 0; right: 0; text-align: center; font: 12px var(--sans); color: var(--muted2); }
</style>
