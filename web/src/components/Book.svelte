<script>
  import { onMount, onDestroy, untrack } from 'svelte';
  import { PageFlip } from 'page-flip';
  import { t } from '../lib/i18n.js';
  import { layoutPages, flowHtml, fontsReady, metrics, chapterKey } from '../lib/layout.js';

  /**
   * chapters: [{bookId, bookName, chapter, verses}] laid out one after another (a Bible book starts on a new page).
   * target: {key, atEnd, nonce} — show the page with this verse (or the end of its chapter).
   * selected / playing: verse keys ("GEN.1.3"); marks: {key: colour}; focus: chapter key preferred as "current" while it is visible.
   */
  let {
    chapters = [], target = null, selected = null, playing = null, marks = {}, focus = null,
    fontSize = 19, serif = true, layout = 'auto', fill = false, label = '', turn = 'curl', lang = 'en', dir = 'ltr', numbers = true, assetBase = '', bookTitle = '', titlePage = null,
    onVerseTap, onBlankTap, onPage, onNeed, onEdge, onSwipeUp, onNoteTap,
  } = $props();

  let host; let stage;
  let pages = [];
  let size = $state({ w: 0, h: 0 });
  let two = $state(false);
  let L = 0; // two pages: index of the left page (may be -1 = blank); one page: index of the page
  let off = 0; // two pages: page i is a left page when (i + off) is even
  let flowEl = null; // scroll mode container
  let ro;
  let built = false;
  let lastTargetNonce = null;


  // ---------- sizing ----------
  function measureBox() {
    const r = host.getBoundingClientRect();
    const padX = fill ? 10 : 20; const padY = fill ? 10 : 14;
    const W = Math.max(240, r.width - padX * 2); const H = Math.max(280, r.height - padY * 2);
    const wantTwo = turn !== 'scroll' && (layout === 'two' ? W >= 520 : layout === 'one' ? false : (W >= 760 && W / H > 1.05));
    const pw = Math.floor(Math.min(wantTwo ? W / 2 : W, fill ? 900 : 640));
    // full page mode on a phone: use the whole height; otherwise keep a book-like shape
    const ph = Math.floor(Math.min(H, wantTwo ? pw * 1.55 : fill ? H : Math.max(H * 0.6, Math.min(H, pw * 1.75))));
    return { pw, ph: turn === 'scroll' ? Math.floor(H) : ph, two: wantTwo };
  }

  // ---------- pages ----------
  const isLeft = (i) => ((i + off) % 2 + 2) % 2 === 0;
  const visible = () => (two ? [L, L + 1] : [L]).filter((i) => i >= 0 && i < pages.length);
  function pageNo(i) {
    const b = pages[i]?.book; let n = 0;
    for (let j = i; j >= 0 && pages[j].book === b; j--) n++;
    return n;
  }
  function pageInner(i) {
    if (i < 0 || i >= pages.length) return '';
    const m = metrics(size.w, size.h, fontSize);
    const pg = pages[i];
    // the running head: the book's title on a left page and the chapter's on a right one (a Bible: book and chapter)
    let head = '';
    if (!pg.opener) {
      if (numbers) { const lc = pg.last ? +pg.last.split('.')[1] : pg.chapter; head = lc && lc !== pg.chapter ? `${pg.head}–${lc}` : pg.head; }
      else head = two && isLeft(i) && bookTitle ? bookTitle : pg.head || bookTitle;
    }
    const esc2 = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return `<div class="bk-inner" dir="${dir}" style="--fs:${fontSize}px;font-size:${fontSize}px;padding:${m.padTop}px ${m.padX}px 0;font-family:${serif ? 'var(--serif)' : 'var(--sans)'}">${pg.html}</div>${head ? `<div class="bk-rh" style="left:${m.padX}px;right:${m.padX}px">${esc2(head)}</div>` : ''}${pg.titlePage ? '' : `<span class="bk-num">${pageNo(i)}</span>`}`;
  }
  function pageEl(i, side) {
    const d = document.createElement('div');
    d.className = `bk-page ${side}${i < 0 || i >= pages.length ? ' blank' : ''}`;
    d.style.width = `${size.w}px`; d.style.height = `${size.h}px`;
    d.innerHTML = pageInner(i);
    return d;
  }

  function renderStatic() {
    if (!stage) return;
    if (turn === 'curl') { showFlip(); return; }
    destroyFlip();
    stage.replaceChildren();
    if (turn === 'scroll') return;
    const wrap = document.createElement('div'); wrap.className = 'bk-spread';
    if (two) { const a = pageEl(L, 'left'); a.style.left = '0px'; const b = pageEl(L + 1, 'right'); b.style.left = `${size.w}px`; wrap.append(a, b); }
    else { const a = pageEl(L, 'single'); a.style.left = '0px'; wrap.append(a); }
    stage.append(wrap);
    applyMarks();
  }

  function indexOfKey(key) { return pages.findIndex((p) => p.keys.includes(key)); }
  function lastIndexOfChapter(ck) { for (let i = pages.length - 1; i >= 0; i--) if (pages[i].keys.some((k) => k.startsWith(`${ck}.`))) return i; return -1; }
  function setToPage(i) {
    i = Math.max(0, Math.min(i, pages.length - 1));
    if (two) L = isLeft(i) ? i : i - 1; else L = i;
  }

  async function build() {
    if (!host) return;
    const box = measureBox();
    size = { w: box.pw, h: box.ph }; two = box.two;
    // remember where we are, to stay there after the new layout
    const vis = visible();
    // the place to keep: where the reader was before the first of several new layouts in a row (zooming in steps,
    // dragging the window's edge), so the place does not creep a page at a time
    const anchor = keepAnchor || (vis.length ? pages[vis[0]]?.start : null);
    keepAnchor = anchor;
    const anchorLeft = vis.length ? (two ? isLeft(vis[0]) : true) : true;
    if (!chapters.length) { pages = []; stage?.replaceChildren(); return; }
    await fontsReady(fontSize, serif);
    if (turn === 'scroll') {
      buildFlow(flowEl?.isConnected ? firstFlowKey() : anchor?.key);
      built = true;
      return;
    }
    pages = layoutPages(chapters, { pw: size.w, ph: size.h, fs: fontSize, serif, lang, dir, numbers, assetBase, titlePage });
    if (import.meta.env.DEV || window.__ohbDebug) window.__ohbPages = pages;
    const tgt = target && target.nonce !== lastTargetNonce ? target : null;
    let ti = tgt ? targetIndex(tgt) : -1;
    if (ti >= 0) { lastTargetNonce = tgt.nonce; pinned = tgt; }
    // nothing turned since the last jump: stay on the verse jumped to, even if it moved to another page
    else if (pinned) ti = targetIndex(pinned);
    if (ti >= 0) { if (two && !built) off = 0; setToPage(ti); }
    else if (anchor?.key) {
      let i = pages.findIndex((p) => p.start?.key === anchor.key && p.start?.part === anchor.part);
      if (i < 0) i = indexOfKey(anchor.key);
      if (i < 0) i = 0;
      if (two) { off = anchorLeft ? i % 2 : (i + 1) % 2; L = anchorLeft ? i : i - 1; } else L = i;
    } else { off = 0; L = 0; }
    built = true;
    renderStatic();
    report();
  }

  function targetIndex(tg) { return tg.atEnd ? lastIndexOfChapter(tg.key.split('.').slice(0, 2).join('.')) : indexOfKey(tg.key); }
  /** returns false when the verse is not in the laid-out text yet (it will be used after the next layout) */
  function goTarget(tg, animate) {
    if (turn === 'scroll') return scrollToKey(tg.key, tg.atEnd);
    const i = targetIndex(tg);
    if (i < 0) return false;
    pinned = tg; keepAnchor = null;
    if (animate) { showIndex(i); return true; }
    finishAnim();
    setToPage(i); renderStatic(); report();
    return true;
  }

  // ---------- reporting ----------
  let needTimer;
  function report(byUser = false) {
    if (turn === 'scroll') return;
    const vis = visible();
    const counts = {};
    for (const i of vis) for (const [ck, n] of Object.entries(pages[i].lines)) counts[ck] = (counts[ck] || 0) + n;
    let main = null;
    if (focus && counts[focus]) main = focus;
    else for (const [ck, n] of Object.entries(counts)) if (!main || n >= counts[main]) main = ck;
    if (!main && vis.length) main = pages[vis[0]].keys[0]?.split('.').slice(0, 2).join('.');
    const keys = vis.flatMap((i) => pages[i].keys).filter((k) => main && k.startsWith(`${main}.`));
    const nums = keys.map((k) => +k.split('.')[2]);
    const [bookId, ch] = (main || '').split('.');
    const lastVis = vis.length ? vis[vis.length - 1] : -1;
    const pb = vis.length ? pages[vis[vis.length - 1]].book : null;
    onPage?.({ bookId, chapter: +ch, firstVerse: nums.length ? Math.min(...nums) : 1, lastVerse: nums.length ? Math.max(...nums) : 1,
      visibleKeys: vis.flatMap((i) => pages[i].keys), atStart: (vis[0] ?? 0) <= 0, atEnd: lastVis >= pages.length - 1, byUser, targetNonce: lastTargetNonce,
      page: lastVis >= 0 ? pageNo(lastVis) : 0, pages: pb == null ? 0 : pages.filter((x) => x.book === pb).length });
    clearTimeout(needTimer);
    needTimer = setTimeout(() => {
      if (lastVis >= pages.length - 6) onNeed?.('next');
      if ((vis[0] ?? 0) <= 5) onNeed?.('prev');
    }, 60);
  }

  // ---------- turning ----------
  let anim = null; // {raf, from, to, start, ms, done}
  let turnState = null; // {dirn, p, sheet, ...}

  function canTurn(dirn) {
    if (two) return dirn > 0 ? L + 2 < pages.length : L - 1 >= 0;
    return dirn > 0 ? L + 1 < pages.length : L - 1 >= 0;
  }

  function beginTurn(dirn) {
    finishAnim();
    if (!canTurn(dirn)) { onNeed?.(dirn > 0 ? 'next' : 'prev'); onEdge?.(dirn > 0 ? 'next' : 'prev'); bounce(dirn); return null; }
    const w = size.w;
    const step = two ? 2 : 1;
    const nl = L + dirn * step;
    const cur = stage.firstChild;
    const nxt = document.createElement('div'); nxt.className = 'bk-spread';
    if (two) { const a = pageEl(nl, 'left'); a.style.left = '0px'; const b = pageEl(nl + 1, 'right'); b.style.left = `${w}px`; nxt.append(a, b); } else { const a = pageEl(nl, 'single'); a.style.left = '0px'; nxt.append(a); }
    stage.append(nxt);
    const st = { dirn, p: 0, cur, nxt, newL: nl, slide: true };
    turnState = st;
    applyMarks();
    setP(0);
    return st;
  }

  /** p = how far the slide has gone (0 to 1) */
  function setP(p) {
    const st = turnState; if (!st) return;
    st.p = p;
    const W = two ? size.w * 2 : size.w;
    st.cur.style.transform = `translateX(${-st.dirn * p * W}px)`;
    st.nxt.style.transform = `translateX(${st.dirn * (1 - p) * W}px)`;
  }

  function endTurn(commit) {
    const st = turnState; if (!st) return;
    turnState = null;
    if (commit) { L = st.newL; if (!st.auto) keepAnchor = null; }
    renderStatic();
    if (commit) report(!st.auto);
  }

  const ease = (x) => 1 - Math.pow(1 - x, 3);
  function animateTo(to, ms, commit) {
    const st = turnState; if (!st) return;
    const from = st.p;
    const start = performance.now();
    const dur = Math.max(120, ms * Math.abs(to - from));
    const stepFn = (now) => {
      const k = Math.min(1, (now - start) / dur);
      setP(from + (to - from) * ease(k));
      if (k < 1) anim.raf = requestAnimationFrame(stepFn);
      else { anim = null; endTurn(commit); }
    };
    anim = { raf: requestAnimationFrame(stepFn), to, commit };
  }
  /** Stop a running animation right away, keeping its result. */
  function finishAnim() {
    if (pf) { try { pf.getRender().finishAnimation(); } catch {} }
    if (anim) { cancelAnimationFrame(anim.raf); const a = anim; anim = null; setP(a.to); endTurn(a.commit); }
    else if (turnState) endTurn(false);
  }

  function bounce(dirn) {
    const el = turn === 'curl' ? stage : stage?.firstChild; if (!el || !el.animate) return;
    el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-dirn * 10}px)` }, { transform: 'translateX(0)' }], { duration: 260, easing: 'ease-out' });
  }

  /** byUser false: a turn made to reach a place the reader asked for (contents, a reference), not a turn of the page by hand */
  function turnAnimated(dirn, byUser = true) {
    if (turn === 'curl') { pfAuto = !byUser; flipTurn(dirn); return; }
    const st = beginTurn(dirn); if (!st) return;
    st.auto = !byUser;
    animateTo(1, 380, true);
  }

  // ---------- the page curl (StPageFlip) ----------
  // StPageFlip draws the bending page and its shadows; this component decides when a turn starts and where the finger is,
  // so taps on verses and notes, the edges of loaded text and fast turns all behave the same in every turning mode.
  let keepAnchor = null; let pfAuto = false; let pfQuiet = false; let pf = null; let pfBook = null; let pfShift = 0; let pfNodes = []; let pfFor = null; let pfBusy = false; let pendingBuild = false;
  const pfi = (i) => i + pfShift; // page index -> StPageFlip index
  function destroyFlip() { if (pf) { try { pf.destroy(); } catch {} } pf = null; pfBook = null; pfNodes = []; pfFor = null; pfBusy = false; }
  function fillAround(j) {
    for (let k = 0; k < pfNodes.length; k++) {
      const d = pfNodes[k]; const near = Math.abs(k - j) <= 5;
      if (near && !d._filled) { d.innerHTML = pageInner(k - pfShift); d._filled = true; }
      else if (!near && d._filled && Math.abs(k - j) > 14) { d.innerHTML = ''; d._filled = false; }
    }
    applyMarks();
  }
  function buildFlip() {
    destroyFlip();
    pfBook = document.createElement('div');
    pfBook.className = `bk-pf${dir === 'rtl' ? ' rtl' : ''}`;
    pfBook.style.width = `${two ? size.w * 2 : size.w}px`; pfBook.style.height = `${size.h}px`;
    stage.replaceChildren(pfBook);
    // a spread always starts on an even StPageFlip page: a blank page in front keeps a Bible book starting where it was laid out
    pfShift = two && ((off % 2) + 2) % 2 === 1 ? 1 : 0;
    let n = pages.length + pfShift; if (two && n % 2) n += 1;
    pfNodes = Array.from({ length: n }, (_, k) => {
      const d = document.createElement('div'); const i = k - pfShift;
      d.className = `bk-page pf${i < 0 || i >= pages.length ? ' blank' : ''}`;
      d.dataset.density = 'soft';
      return d;
    });
    const start = Math.max(0, Math.min(n - 1, pfi(L)));
    fillAround(start);
    pf = new PageFlip(pfBook, {
      width: size.w, height: size.h, size: 'fixed', autoSize: false, usePortrait: true, showCover: false,
      drawShadow: true, maxShadowOpacity: 0.3, flippingTime: 700, startPage: start, startZIndex: 1,
      useMouseEvents: false, showPageCorners: false, disableFlipByClick: false, mobileScrollSupport: false,
    });
    pf.loadFromHTML(pfNodes);
    // the window changing size (zoom too) is handled here: a new layout that keeps the reader's place.
    // StPageFlip's own resize handling would show another page first, so it is switched off.
    try { const ui = pf.getUI(); if (ui?.onResize) window.removeEventListener('resize', ui.onResize, false); } catch {}
    pfFor = { pages, w: size.w, h: size.h, two, shift: pfShift };
    pf.on('flip', (e) => {
      const j = +e.data;
      if (pfQuiet) { fillAround(j); return; } // a jump made here, not a turn by the reader
      L = j - pfShift; if (!two) L = Math.max(0, L);
      fillAround(j);
      const auto = pfAuto; pfAuto = false;
      if (!auto) { pinned = null; keepAnchor = null; }
      report(!auto);
    });
    pf.on('changeState', (e) => {
      pfBusy = e.data !== 'read';
      if (!pfBusy && pendingBuild && !down?.drag) { pendingBuild = false; queueMicrotask(() => build()); }
    });
    applyMarks();
  }
  /** show the current page: turn the existing book to it when only the place changed, otherwise lay out a new one */
  function showFlip() {
    const same = pf && pfFor && pfFor.pages === pages && pfFor.w === size.w && pfFor.h === size.h && pfFor.two === two;
    if (!same) { buildFlip(); return; }
    const j = Math.max(0, Math.min(pfNodes.length - 1, pfi(L)));
    fillAround(j);
    if (pf.getCurrentPageIndex() !== j) { pfQuiet = true; try { pf.turnToPage(j); } finally { pfQuiet = false; } }
    applyMarks();
  }
  /** a turn from a key, a button or a tap on the edge */
  function flipTurn(dirn) {
    if (!pf) return;
    if (down?.drag) return;
    finishAnim();
    if (!canTurn(dirn)) { onNeed?.(dirn > 0 ? 'next' : 'prev'); onEdge?.(dirn > 0 ? 'next' : 'prev'); bounce(dirn); return; }
    fillAround(pfi(L) + dirn * (two ? 2 : 1));
    if (dirn > 0) pf.flipNext('bottom'); else pf.flipPrev('bottom');
  }
  // the finger's place for StPageFlip: relative to its page block, mirrored for right-to-left books
  function pfPos(x, y) {
    // StPageFlip measures from its page block; its height can read 0, so the book's own box gives the top
    const pr = pfBook.getBoundingClientRect(); const left = pfBook.querySelector('.stf__block')?.getBoundingClientRect().left ?? pr.left;
    const gx = dir === 'rtl' ? pr.left + pr.right - x : x;
    return { x: gx - left, y: Math.max(2, Math.min(size.h - 2, y - pr.top)) };
  }
  /** the drag starts at the outer edge of the page being turned, and the corner then follows the finger */
  function pfDragStart(dirn, x, y) {
    finishAnim();
    if (!canTurn(dirn)) return null;
    fillAround(pfi(L) + dirn * (two ? 2 : 1));
    const vis = pfNodes.filter((d) => d.style.display !== 'none' && d.getBoundingClientRect().width > 0).map((d) => d.getBoundingClientRect());
    const r = pfBook.getBoundingClientRect();
    let right = Math.max(...vis.map((b) => b.right), r.left); let left = Math.min(...vis.map((b) => b.left), r.right);
    if (dir === 'rtl') [left, right] = [r.left + r.right - right, r.left + r.right - left];
    // backwards on a single page, the page comes in from the left, outside the page
    const cx = dirn > 0 ? right - 3 : two ? left + 3 : left - (right - left) + 3;
    const sx = dir === 'rtl' ? r.left + r.right - x : x;
    const d = { dirn, cx, cy: y, sx, cur: { x: cx, y }, edgeL: left, edgeR: right };
    pf.startUserTouch(pfPos(dir === 'rtl' ? r.left + r.right - cx : cx, y));
    return d;
  }
  function pfDragMove(d, x, y) {
    const r = pfBook.getBoundingClientRect();
    const mx = dir === 'rtl' ? r.left + r.right - x : x;
    d.cur = { x: d.cx + (mx - d.sx), y };
    pf.userMove(pfPos(dir === 'rtl' ? r.left + r.right - d.cur.x : d.cur.x, y), true);
  }
  /** let go: StPageFlip finishes or returns the page from where it is; a flick carries the corner past the middle first */
  function pfDragEnd(d, commit) {
    const r = pfBook.getBoundingClientRect();
    const mid = two ? (d.edgeL + d.edgeR) / 2 : d.edgeL;
    const pastMid = d.dirn > 0 ? d.cur.x < mid : d.cur.x > mid;
    const finish = () => { const gx = dir === 'rtl' ? r.left + r.right - d.cur.x : d.cur.x; pf.userStop(pfPos(gx, d.cur.y)); };
    if (commit === pastMid) { finish(); return; }
    // carry the corner to just past the middle (or back to the edge) over a few frames, then let StPageFlip finish
    const to = commit ? (d.dirn > 0 ? mid - 8 : mid + 8) : d.cx;
    const from = d.cur.x; const t0 = performance.now(); const ms = 90;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      d.cur = { x: from + (to - from) * k, y: d.cur.y };
      const gx = dir === 'rtl' ? r.left + r.right - d.cur.x : d.cur.x;
      pf.userMove(pfPos(gx, d.cur.y), true);
      if (k < 1) requestAnimationFrame(step); else finish();
    };
    requestAnimationFrame(step);
  }

  let pinned = null; // the verse last jumped to, until the reader turns a page
  export function next() {
    pinned = null;
    if (turn === 'scroll') { flowEl?.scrollBy({ top: flowEl.clientHeight * 0.9, behavior: 'smooth' }); return; }
    turnAnimated(1);
  }
  export function prev() {
    pinned = null;
    if (turn === 'scroll') { flowEl?.scrollBy({ top: -flowEl.clientHeight * 0.9, behavior: 'smooth' }); return; }
    turnAnimated(-1);
  }
  function showIndex(i) {
    if (i < 0) return;
    if (visible().includes(i)) return;
    const step = two ? 2 : 1;
    const nl = two ? (isLeft(i) ? i : i - 1) : i;
    if (nl === L + step) { turnAnimated(1, false); return; }
    if (nl === L - step) { turnAnimated(-1, false); return; }
    finishAnim(); L = nl; renderStatic(); report();
  }
  /** Bring a verse into view (used while reading aloud). */
  export function showKey(key) {
    if (turn === 'scroll') { scrollToKey(key, false, true); return; }
    pinned = { key };
    showIndex(indexOfKey(key));
  }

  // ---------- scroll mode ----------
  function buildFlow(anchorKey) {
    const prevTop = flowEl && anchorKey ? keyTop(anchorKey) - flowEl.scrollTop : null;
    stage.replaceChildren();
    flowEl = document.createElement('div');
    flowEl.className = 'bk-flow';
    flowEl.style.height = `${size.h}px`;
    const m = metrics(size.w, size.h, fontSize);
    flowEl.innerHTML = `<div class="bk-page scrollpage" style="width:${size.w}px"><div class="bk-inner flowin" dir="${dir}" style="--fs:${fontSize}px;font-size:${fontSize}px;padding:${m.padTop}px ${m.padX}px 60px;font-family:${serif ? 'var(--serif)' : 'var(--sans)'}">${flowHtml(chapters, numbers, assetBase)}</div></div>`;
    stage.append(flowEl);
    flowEl.addEventListener('scroll', onScroll, { passive: true });
    applyMarks();
    const tgt = target && target.nonce !== lastTargetNonce ? target : null;
    if (tgt && scrollToKey(tgt.key, tgt.atEnd)) lastTargetNonce = tgt.nonce;
    else if (anchorKey && prevTop != null) flowEl.scrollTop = keyTop(anchorKey) - prevTop;
    onScroll();
  }
  function firstFlowKey() {
    const top = flowEl.scrollTop;
    const el = [...flowEl.querySelectorAll('.v')].find((e) => e.offsetTop + e.offsetHeight > top + 10);
    return el?.dataset.k || null;
  }
  function keyTop(key) { const el = flowEl?.querySelector(`.v[data-k="${key}"]`); return el ? el.offsetTop : 0; }
  function scrollToKey(key, atEnd, onlyIfHidden = false) {
    if (!flowEl) return false;
    let el;
    if (atEnd) { const ck = key.split('.').slice(0, 2).join('.'); const all = flowEl.querySelectorAll(`.v[data-k^="${ck}."]`); el = all[all.length - 1]; }
    else el = flowEl.querySelector(`.v[data-k="${key}"]`);
    if (!el) return false;
    if (onlyIfHidden && el.offsetTop > flowEl.scrollTop + 20 && el.offsetTop < flowEl.scrollTop + flowEl.clientHeight - 60) return true;
    const top = atEnd ? el.offsetTop - flowEl.clientHeight + 80 : el.offsetTop - 24;
    if (onlyIfHidden) flowEl.scrollTo({ top, behavior: 'smooth' }); else flowEl.scrollTop = Math.max(0, top);
    return true;
  }
  let scrollTimer;
  function onScroll() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!flowEl) return;
      const top = flowEl.scrollTop; const bottom = top + flowEl.clientHeight;
      const vs = [...flowEl.querySelectorAll('.v')];
      const firstEl = vs.find((el) => el.offsetTop + el.offsetHeight > top + 10) || vs[0];
      if (!firstEl) return;
      const main = firstEl.dataset.k.split('.').slice(0, 2).join('.');
      const inView = vs.filter((el) => el.offsetTop < bottom - 10 && el.offsetTop + el.offsetHeight > top + 10).map((el) => el.dataset.k);
      const nums = inView.filter((k) => k.startsWith(`${main}.`)).map((k) => +k.split('.')[2]);
      const [bookId, ch] = main.split('.');
      onPage?.({ bookId, chapter: +ch, firstVerse: nums.length ? Math.min(...nums) : 1, lastVerse: nums.length ? Math.max(...nums) : 1, visibleKeys: inView,
        atStart: top <= 4, atEnd: bottom >= flowEl.scrollHeight - 4, targetNonce: lastTargetNonce });
      if (bottom > flowEl.scrollHeight - flowEl.clientHeight * 2) onNeed?.('next');
      if (top < flowEl.clientHeight * 1.5) onNeed?.('prev');
    }, 100);
  }

  // ---------- marks ----------
  function applyMarks() {
    if (!host) return;
    for (const el of host.querySelectorAll('.v')) {
      const k = el.dataset.k;
      el.classList.toggle('sel', k === selected);
      el.classList.toggle('play', k === playing);
      el.dataset.mark = marks[k] || '';
    }
  }
  $effect(() => { selected; playing; marks; untrack(applyMarks); });

  // ---------- pointer: taps, drags, swipes ----------
  let down = null;
  function nearestVerse(row, x, y) {
    let best = null; let bestD = Infinity;
    for (const el of row.querySelectorAll('.v')) {
      for (const r of el.getClientRects()) {
        if (y < r.top - 4 || y > r.bottom + 4) continue;
        const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        if (dx < bestD) { bestD = dx; best = el; }
      }
    }
    return best;
  }
  /** how fast the finger moved over the last tenth of a second, up to the moment it let go (a pause before letting go is no flick) */
  function speed(hist, x) {
    const now = Date.now(); const h = [...hist, [x, now]].filter(([, t]) => now - t <= 100);
    if (h.length < 2) return 0;
    const [x0, t0] = h[0]; const [x1, t1] = h[h.length - 1];
    return ((x1 - x0) / Math.max(16, t1 - t0)) * (dir === 'rtl' ? -1 : 1);
  }
  function pd(e) {
    if (e.button > 0) return;
    if (turn === 'scroll') { down = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target, scroll: true }; return; }
    down = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target, drag: null, hist: [[e.clientX, Date.now()]], id: e.pointerId };
  }
  function pm(e) {
    if (!down || down.scroll) return;
    const dx = e.clientX - down.x; const dy = e.clientY - down.y;
    down.hist.push([e.clientX, Date.now()]); if (down.hist.length > 6) down.hist.shift();
    if (!down.drag) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const dirn = (dx < 0 ? 1 : -1) * (dir === 'rtl' ? -1 : 1);
      if (turn === 'curl') {
        const pd_ = pf ? pfDragStart(dirn, down.x, down.y) : null;
        if (!pd_) { onNeed?.(dirn > 0 ? 'next' : 'prev'); onEdge?.(dirn > 0 ? 'next' : 'prev'); bounce(dirn); }
        down.drag = pd_ ? { curl: pd_ } : 'blocked';
      } else down.drag = beginTurn(dirn) || 'blocked';
      if (down.drag !== 'blocked') { try { host.setPointerCapture(down.id); } catch {} }
    }
    if (down.drag?.curl) { pfDragMove(down.drag.curl, e.clientX, e.clientY); return; }
    if (down.drag && down.drag !== 'blocked' && turnState === down.drag) {
      const st = down.drag;
      const dist = two ? size.w * 1.15 : size.w * 0.85;
      const moved = Math.min(1, Math.max(0, (-dx * (dir === 'rtl' ? -1 : 1) * st.dirn) / dist));
      setP(moved);
    }
  }
  function pu(e) {
    if (!down) return;
    const d = down; down = null;
    const dx = e.clientX - d.x; const dy = e.clientY - d.y; const dt = Date.now() - d.t;
    if (d.drag?.curl) {
      const c = d.drag.curl;
      const v = speed(d.hist, e.clientX);
      const fling = c.dirn > 0 ? v < -0.35 : v > 0.35; const back = c.dirn > 0 ? v > 0.35 : v < -0.35;
      const mid = two ? (c.edgeL + c.edgeR) / 2 : c.edgeL;
      const past = c.dirn > 0 ? c.cur.x < mid : c.cur.x > mid;
      // a third of the way, or a flick, turns the page; a flick back returns it
      const third = Math.abs(c.cur.x - c.cx) > (c.edgeR - c.edgeL) / (two ? 2 : 1) / 3;
      const commit = !back && (fling || past || third);
      if (commit) pinned = null;
      pfDragEnd(c, commit);
      return;
    }
    if (d.drag && d.drag !== 'blocked') {
      const st = d.drag; if (turnState !== st) return;
      const v = speed(d.hist, e.clientX); // px per ms, negative = towards the left
      const progress = st.p;
      const fling = st.dirn > 0 ? v < -0.35 : v > 0.35;
      const back = st.dirn > 0 ? v > 0.35 : v < -0.35;
      const commit = !back && (fling || progress > 0.33);
      if (commit) pinned = null;
      animateTo(commit ? 1 : 0, 380, commit);
      return;
    }
    if (d.drag === 'blocked') return;
    if (d.scroll && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) return;
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 700) {
      // note marks are small: on touch, a tap close to one counts
      let fnEl = d.target.closest?.('.fn');
      if (!fnEl && e.pointerType !== 'mouse') {
        let best = 22;
        for (const x of [...host.querySelectorAll('.bk-stage .fn, .flowin .fn')].filter((x) => x.getBoundingClientRect().width > 0)) {
          const r = x.getBoundingClientRect(); const dd = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom));
          if (dd < best) { best = dd; fnEl = x; }
        }
      }
      if (fnEl) {
        const ch = chapters.find((c) => chapterKey(c.bookId, c.chapter) === fnEl.dataset.ck);
        const note = ch?.notes?.[fnEl.dataset.n];
        if (note) { host.querySelectorAll('.fn.on').forEach((x) => x.classList.remove('on')); fnEl.classList.add('on'); const r = fnEl.getBoundingClientRect(); onNoteTap?.({ note, bookId: ch.bookId, chapter: ch.chapter, x: r.left + r.width / 2, y: r.top, bottom: r.bottom }); return; }
      }
      let v = d.target.closest?.('.v');
      if (!v) { const row = d.target.closest?.('.ln, .bk-p'); if (row) v = nearestVerse(row, e.clientX, e.clientY); }
      if (v) { const [b, c, n] = v.dataset.k.split('.'); onVerseTap?.({ key: v.dataset.k, bookId: b, chapter: +c, verse: +n }, e); return; }
      // a tap on the outer edge of the book turns the page
      if (turn !== 'scroll') {
        const r = stage.getBoundingClientRect();
        const edge = Math.min(70, r.width * 0.12);
        if (e.clientX > r.right - edge && e.clientX <= r.right + 20) { next(); return; }
        if (e.clientX < r.left + edge && e.clientX >= r.left - 20) { prev(); return; }
      }
      onBlankTap?.(e);
      return;
    }
    if (dy < -60 && Math.abs(dy) > Math.abs(dx) * 1.5) onSwipeUp?.();
  }
  function pc() {
    if (down?.drag?.curl) pfDragEnd(down.drag.curl, false);
    else if (down?.drag && down.drag !== 'blocked' && turnState === down.drag) animateTo(0, 300, false);
    down = null;
  }

  // ---------- rebuilds ----------
  let lastKey = '';
  $effect(() => {
    const k = `${chapters.map((c) => `${c.bookId}.${c.chapter}.${c.verses.length}.${c.verses[0]?.text?.length}.${c.blocks?.length ?? 'v'}`).join(',')}|${fontSize}|${serif}|${layout}|${fill}|${turn}|${numbers}|${titlePage ? 1 : 0}|${bookTitle}`;
    if (host && k !== lastKey) { lastKey = k; untrack(() => { if (pfBusy || down?.drag) { pendingBuild = true; return; } finishAnim(); build(); }); }
  });
  $effect(() => {
    const tg = target;
    if (tg && built && tg.nonce !== lastTargetNonce) untrack(() => { if (goTarget(tg, !!tg.animate)) lastTargetNonce = tg.nonce; });
  });
  $effect(() => { focus; if (built && turn !== 'scroll') untrack(report); });

  onMount(() => {
    let tmr; let lastW = 0; let lastH = 0;
    ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      if (Math.abs(r.width - lastW) < 2 && Math.abs(r.height - lastH) < 2) return;
      lastW = r.width; lastH = r.height;
      clearTimeout(tmr);
      tmr = setTimeout(() => { if (down?.drag) { pendingBuild = true; return; } finishAnim(); build(); }, 120);
    });
    ro.observe(host);
  });
  onDestroy(() => { ro?.disconnect(); if (anim) cancelAnimationFrame(anim.raf); clearTimeout(needTimer); clearTimeout(scrollTimer); destroyFlip(); });
</script>

<div class="bk-host" class:fill class:scroll={turn === 'scroll'} bind:this={host} onpointerdown={pd} onpointermove={pm} onpointerup={pu} onpointercancel={pc}
  ondragstart={(e) => e.preventDefault()} role="region" aria-label={label || t('Book')}>
  <div class="bk-stage" class:clip={turn === 'slide'} class:two bind:this={stage} style="width:{two ? size.w * 2 : size.w}px;height:{size.h}px;perspective:{Math.round(Math.max(2400, size.w * 6))}px"></div>
</div>

<style>
  .bk-host { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; position: relative; touch-action: none; user-select: none; -webkit-user-select: none; cursor: default; }
  .bk-host.scroll { touch-action: pan-y; }
  .bk-stage { position: relative; }
  .bk-stage.clip { overflow: hidden; border-radius: 4px; }
  :global(.bk-spread) { position: absolute; inset: 0; filter: drop-shadow(0 18px 28px rgba(0,0,0,.38)); }
  :global(.bk-page) { position: absolute; top: 0; background: var(--page); color: var(--ink); overflow: hidden; }
  :global(.bk-page.blank) { background: var(--page-edge); }
  :global(.bk-page.left) { border-radius: 4px 0 0 4px; }
  :global(.bk-page.right) { border-radius: 0 4px 4px 0; }
  :global(.bk-page.single) { border-radius: 4px; }
  :global(.bk-page.left::after), :global(.bk-page.right::after) { content: ''; position: absolute; top: 0; bottom: 0; width: 34px; pointer-events: none; }
  :global(.bk-page.left::after) { right: 0; background: linear-gradient(to left, rgba(60,40,20,.22), rgba(60,40,20,0)); }
  :global(.bk-page.right::after) { left: 0; background: linear-gradient(to right, rgba(60,40,20,.22), rgba(60,40,20,0)); }
  :global(.bk-pf) { position: relative; filter: drop-shadow(0 14px 24px rgba(0,0,0,.2)); }
  :global(.bk-pf.rtl) { transform: scaleX(-1); }
  :global(.bk-pf.rtl .bk-inner), :global(.bk-pf.rtl .bk-num) { transform: scaleX(-1); }
  :global(.bk-page.pf) { overflow: hidden; }
  :global(.bk-page.pf.--left) { border-radius: 4px 0 0 4px; }
  :global(.bk-page.pf.--right) { border-radius: 0 4px 4px 0; }
  .two :global(.bk-page.pf.--left::after), .two :global(.bk-page.pf.--right::after) { content: ''; position: absolute; top: 0; bottom: 0; width: 40px; pointer-events: none; }
  .two :global(.bk-page.pf.--left::after) { right: 0; background: linear-gradient(to left, rgba(60,40,20,.16), rgba(60,40,20,0)); }
  .two :global(.bk-page.pf.--right::after) { left: 0; background: linear-gradient(to right, rgba(60,40,20,.16), rgba(60,40,20,0)); }
  :global(.bk-inner) { position: absolute; inset: 0; overflow: hidden; line-height: 1.6; }
  :global(.bk-inner .ln) { white-space: nowrap; overflow: visible; }
  :global(.bk-inner .ln sup) { line-height: 0; }
  :global(.bk-title) { font-weight: 500; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  :global(.bk-title span) { color: var(--accent); }
  :global(.bk-h) { font-family: var(--sans); font-weight: 600; letter-spacing: .04em; color: var(--muted2); }
  :global(.bk-page .v) { border-radius: 3px; cursor: pointer; transition: background .15s; }
  :global(.bk-page .v sup) { font-family: var(--sans); font-size: 11px; font-weight: 600; color: var(--accent); margin-right: 3px; vertical-align: super; }
  :global(.bk-page .v[data-mark='yellow']) { background: rgba(243, 223, 168, .8); }
  :global(.bk-page .v[data-mark='green']) { background: rgba(190, 224, 190, .8); }
  :global(.bk-page .v[data-mark='blue']) { background: rgba(190, 210, 236, .8); }
  :global(.bk-page .v.sel), :global(.bk-page .v.play) { background: var(--hl); box-shadow: 0 0 0 2px var(--hl); }
  :global(.bk-rh) { position: absolute; top: 16px; text-align: center; font: 600 10.5px var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--muted2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  :global(.bk-kick) { text-align: center; font-family: var(--sans); font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--accent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  :global(.bk-open) { text-align: center; font-weight: 500; position: relative; }
  :global(.bk-rule) { display: block; width: 44px; height: 1px; background: var(--accent); opacity: .6; margin-left: auto; margin-right: auto; }
  :global(.bk-cap) { position: absolute; top: 2px; font-weight: 500; color: var(--accent); font-family: inherit; }
  :global(.bk-tp) { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; text-align: center; }
  :global(.bk-tp img) { box-shadow: 0 8px 24px rgba(0,0,0,.25); border-radius: 2px; margin-bottom: 10px; }
  :global(.bk-tp .t) { font-weight: 500; line-height: 1.15; }
  :global(.bk-tp .a) { font-family: var(--sans); letter-spacing: .14em; text-transform: uppercase; color: var(--muted2); }
  :global(.bk-orn) { font-size: 40px; color: var(--accent); opacity: .7; }
  :global(.bk-num) { position: absolute; bottom: 14px; left: 0; right: 0; text-align: center; font: 12px var(--sans); color: var(--muted2); }
  :global(.bk-flow) { overflow-y: auto; border-radius: 6px; background: var(--page); touch-action: pan-y; filter: drop-shadow(0 18px 28px rgba(0,0,0,.38)); }
  :global(.bk-page.scrollpage) { position: relative; overflow: visible; }
  :global(.bk-inner.flowin) { position: static; overflow: visible; line-height: 1.6; }
  :global(.bk-title.flow) { margin: 18px 0 10px; font-size: calc(var(--fs) * 1.4); white-space: normal; }
  :global(.bk-title.flow.big) { font-size: calc(var(--fs) * 1.8); }
  :global(.bk-title.flow:first-child) { margin-top: 0; }
  :global(.bk-h.flow) { margin: 10px 0 4px; font-size: calc(var(--fs) * .72); }
  :global(.bk-p) { margin: 0 0 .4em; text-indent: 1.2em; }
  :global(.bk-p.first) { text-indent: 0; }
  /* richer books: formatting, poetry, notes, pictures */
  :global(.bk-page .v sup.fn), :global(.bk-page sup.fn) { font-family: var(--sans); font-size: 10px; font-weight: 600; font-style: normal; color: var(--accent); margin: 0 1px 0 1px; vertical-align: super; line-height: 0; cursor: pointer; padding: 0 1px; border-radius: 3px; }
  :global(.bk-page sup.fn:hover), :global(.bk-page sup.fn.on) { background: var(--hl); }
  :global(.bk-page .sc) { font-size: .8em; text-transform: uppercase; letter-spacing: .04em; }
  :global(.bk-page .woj) { color: var(--woj, inherit); }
  :global(.bk-page b) { font-weight: 600; }
  :global(.bk-inner .ln.d) { font-style: italic; color: var(--muted); }
  :global(.bk-inner .ln.c) { text-align: center; }
  :global(.bk-hh) { font-weight: 500; overflow: hidden; }
  :global(.bk-hh.l1) { text-align: center; }
  :global(.bk-hr) { text-align: center; color: var(--muted2); letter-spacing: .3em; }
  :global(.bk-fig) { display: flex; flex-direction: column; align-items: center; overflow: hidden; }
  :global(.bk-fig img) { display: block; object-fit: contain; border-radius: 2px; }
  :global(.bk-fig figcaption) { font-style: italic; color: var(--muted); text-align: center; margin-top: 4px; line-height: 1.4; }
  :global(.bk-hh.flow) { margin: 1.2em 0 .6em; font-size: calc(var(--fs) * 1.35); line-height: 1.2; }
  :global(.bk-hh.flow.l1) { font-size: calc(var(--fs) * 1.7); }
  :global(.bk-hr.flow) { margin: .6em 0; }
  :global(.bk-fig.flow) { margin: .8em 0; }
  :global(.bk-fig.flow img) { max-width: 100%; height: auto; }
  :global(.bk-p.q) { text-indent: -1.6em; padding-left: calc(1.6em + .4em); margin: 0; }
  :global(.bk-p.q2) { padding-left: calc(1.6em + 1.6em); }
  :global(.bk-p.q3) { padding-left: calc(1.6em + 2.8em); }
  :global(.bk-p.q4) { padding-left: calc(1.6em + 4em); }
  :global(.bk-p.d) { text-indent: 0; font-style: italic; color: var(--muted); font-size: .92em; }
  :global(.bk-p.bq) { text-indent: 0; margin-left: 1.4em; margin-right: .8em; }
  :global(.bk-p.li) { text-indent: -1.2em; padding-left: 1.4em; }
  :global(.bk-p.c) { text-indent: 0; text-align: center; }
</style>
