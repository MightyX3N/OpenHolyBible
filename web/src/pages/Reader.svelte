<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import Book from '../components/Book.svelte';
  import AiPanel from '../components/AiPanel.svelte';
  import Player from '../components/Player.svelte';
  import VoicePicker from '../components/VoicePicker.svelte';
  import SearchDialog from '../components/SearchDialog.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../lib/Icon.svelte';
  import NotePop from '../components/NotePop.svelte';
  import TocPanel from '../components/TocPanel.svelte';
  import { get, post, put, del } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';
  import { toVerses } from '$shared/content.js';

  let translations = $state([]);
  let tr = $state(null);
  let books = $state([]);
  let error = $state('');
  let loading = $state(true);

  // The book shows a run of chapters laid out one after another (whole Bible books for stored translations).
  let segChapters = $state([]); // [{bookId, bookName, chapter, verses}]
  let pos = $state({ bookId: null, chapter: 1, firstVerse: 1, lastVerse: 1, visibleKeys: [] });
  let target = $state(null); // {key, atEnd, nonce, animate}
  let focus = $state(null); // chapter key the reader asked for, preferred as "current" while visible
  let selected = $state(null); // {key, bookId, chapter, verse}
  let playingKey = $state(null);
  let marks = $state({});
  let allMarks = $state([]);
  let bookRef = $state(); let aiBookRef = $state();
  let nonce = 0;

  const aiState = $state({ result: null, error: '', busy: false, about: '', askedKey: null, seq: 0 });

  const settings = $derived(session.settings || {});
  let fontSize = $state(19);
  let serif = $state(true);
  $effect(() => { fontSize = settings.textSize || (session.user?.isChild ? 24 : 19); serif = settings.font !== 'sans'; });

  const book = $derived(pos.bookId);
  const chapterN = $derived(pos.chapter);
  const bookObj = $derived(books.find((b) => b.id === book));
  const bookName = $derived(bookObj?.name || segChapters.find((c) => c.bookId === book)?.bookName || book || '');
  const nameOf = (id) => books.find((b) => b.id === id)?.name || id;
  const chapterData = (bk, ch) => segChapters.find((c) => c.bookId === bk && c.chapter === ch);
  const verses = $derived(chapterData(book, chapterN)?.verses || []);

  // ---- layout ----
  let winW = $state(innerWidth);
  const coarse = matchMedia('(pointer: coarse)').matches;
  // the bars above and below the page: always there on a computer, and on touch screens they come and go with a tap
  const barsSetting = $derived(settings.fullPage || 'touch');
  const autoHide = $derived(barsSetting === 'always' || (barsSetting === 'touch' && coarse));
  let bars = $state(true);
  // touch screens: the bars show for a moment when the book opens, then the page has the screen
  let barsTimer;
  $effect(() => { if (autoHide && segChapters.length && !barsTimer) barsTimer = setTimeout(() => { if (!tocDrawer && !aiOpen && !showSize && !showSearch && !showMark) bars = false; }, 2500); });
  let footH = $state(0);
  let aiOpen = $state(false);
  let aiTab = $state('explain');
  let aiOpenedAt = 0;
  const wide = $derived(winW >= 1000);

  // ---- dialogs ----
  let showBooks = $state(false); let showSearch = $state(false); let showSize = $state(false); let showMark = $state(false); let showVoices = $state(false);

  // ---- rewrite (one chapter at a time) ----
  let rewrite = $state(null); // {verses, label, show, bookId, chapter}
  const rwChapter = $derived(rewrite ? chapterData(rewrite.bookId, rewrite.chapter) : null);
  const aiVerses = $derived(rewrite && rwChapter ? rwChapter.verses.map((v) => ({ ...v, text: rewrite.verses.find((x) => x.verse === v.verse)?.text || '' })).filter((v) => v.text) : []);
  const rwOriginal = $derived(rwChapter ? [rwChapter] : []);
  const rwAi = $derived(rwChapter ? [{ ...rwChapter, blocks: null, notes: {}, verses: aiVerses }] : []);

  // ---- audio ----
  let playerOn = $state(false);
  let audioOptions = $state(null);
  let source = $state(null);
  let autoTurn = $state(true);
  let speed = $state(1);
  let playCh = $state(null); // {bookId, chapter} being read aloud
  let playStart = $state(1);
  let playVerses = $state([]);

  let downloading = $state(0);
  async function loadTranslations() {
    const all = await get('/api/translations');
    translations = all.filter((x) => x.status === 'ready' && x.readable);
    downloading = all.filter((x) => x.status === 'downloading').length;
  }

  // ---------- loading text ----------
  const isApi = () => tr?.source === 'apibible';
  // verses as plain text (AI, read aloud, bookmarks); the page shows the blocks
  const withVerses = (c) => ({ ...c, verses: c.verses?.length ? c.verses : toVerses(c.blocks) });
  const bookIdx = (id) => books.findIndex((b) => b.id === id);
  async function fetchBook(id) {
    const d = await get(`/api/translations/${encodeURIComponent(tr.id)}/text/${id}`);
    return d.chapters.map((c) => withVerses({ bookId: id, bookName: d.bookName || nameOf(id), chapter: c.chapter, title: c.title, level: c.level, blocks: c.blocks, notes: c.notes || {} })).filter((c) => c.verses.length);
  }
  async function fetchChapter(id, ch) {
    const d = await get(`/api/translations/${encodeURIComponent(tr.id)}/chapters/${id}/${ch}`);
    return withVerses({ bookId: id, bookName: d.bookName || nameOf(id), chapter: ch, title: d.title, level: d.level, blocks: d.blocks, notes: d.notes || {}, verses: d.verses });
  }
  function nextRef(id, ch) { const b = books[bookIdx(id)]; if (!b) return null; if (ch < b.chapters) return { bookId: id, chapter: ch + 1 }; const nb = books[bookIdx(id) + 1]; return nb ? { bookId: nb.id, chapter: 1 } : null; }
  function prevRef(id, ch) { const i = bookIdx(id); if (ch > 1) return { bookId: id, chapter: ch - 1 }; const pb = books[i - 1]; return pb ? { bookId: pb.id, chapter: pb.chapters } : null; }

  async function openTranslation(id, bk, ch, verse) {
    const d = await get(`/api/translations/${encodeURIComponent(id)}/books`);
    tr = d.translation; books = d.books; segChapters = [];
    if (!books.length) { error = t('This translation has no books yet.'); return; }
    const b = books.find((x) => x.id === bk) || books.find((x) => x.id === book) || books[0];
    await openAt(b.id, Math.min(ch || chapterN || 1, b.chapters), verse);
    loadAudioOptions(); loadMarks(); loadToc();
  }

  /** Show a chapter (and verse). Loads its Bible book (or the chapter, for API translations) when needed. */
  async function openAt(bk, ch, verse = null, { atEnd = false, animate = false } = {}) {
    error = '';
    if (rewrite) rewrite = null;
    try {
      if (!chapterData(bk, ch)) {
        if (isApi()) segChapters = [await fetchChapter(bk, ch)];
        else segChapters = await fetchBook(bk);
      }
      const c = chapterData(bk, ch);
      if (!c) { error = t('This chapter is empty in this translation.'); return; }
      const v = verse && c.verses.some((x) => x.verse === verse) ? verse : c.verses[0].verse;
      focus = `${bk}.${ch}`;
      pos = { ...pos, bookId: bk, chapter: ch, firstVerse: v, lastVerse: v };
      target = { key: `${bk}.${ch}.${v}`, atEnd, nonce: ++nonce, animate };
    } catch (e) { error = e.message; }
  }

  // load more text before the reader gets to the end (or start) of what is loaded
  let needBusy = false;
  async function onNeed(dirn) {
    if (needBusy || !tr || !segChapters.length || rewrite) return;
    needBusy = true;
    try {
      if (dirn === 'next') {
        const last = segChapters[segChapters.length - 1];
        const n = nextRef(last.bookId, last.chapter); if (!n) return;
        let add;
        if (isApi()) add = [await fetchChapter(n.bookId, n.chapter)];
        else { if (n.chapter !== 1) return; add = await fetchBook(n.bookId); }
        let next = [...segChapters, ...add];
        next = trim(next, 'start');
        segChapters = next;
      } else {
        const first = segChapters[0];
        const pr = prevRef(first.bookId, first.chapter); if (!pr) return;
        let add;
        if (isApi()) add = [await fetchChapter(pr.bookId, pr.chapter)];
        else add = await fetchBook(pr.bookId);
        segChapters = trim([...add, ...segChapters], 'end');
      }
    } catch {} finally { needBusy = false; }
  }
  /**
   * keep at most 3 Bible books (or 10 API chapters) loaded, dropping the far side, but never the book (or chapters) being read
   * or the ones right next to it: around short books (2 John, 3 John, Jude) the reader needs both neighbours at once, and dropping
   * one only to load it again straight away made the pages jump back and forth
   */
  function trim(list, side) {
    const here = pos?.bookId;
    if (isApi()) {
      const hereKey = `${pos?.bookId}.${pos?.chapter}`;
      while (list.length > 10) {
        const at = list.findIndex((c) => `${c.bookId}.${c.chapter}` === hereKey);
        if (at >= 0 && (side === 'start' ? at <= 2 : list.length - 1 - at <= 2)) break;
        list = side === 'start' ? list.slice(1) : list.slice(0, -1);
      }
      return list;
    }
    const ids = [...new Set(list.map((c) => c.bookId))];
    while (ids.length > 3) {
      const i = side === 'start' ? 0 : ids.length - 1;
      const at = ids.indexOf(here);
      if (at >= 0 && Math.abs(i - at) <= 1) break;
      const drop = side === 'start' ? ids.shift() : ids.pop();
      list = list.filter((c) => c.bookId !== drop);
    }
    return list;
  }

  let toc = $state([]);
  async function loadToc() { const id = tr?.id; toc = []; try { const r = await get(`/api/translations/${encodeURIComponent(id)}/toc`); if (tr?.id === id) toc = r; } catch {} }
  let tocDrawer = $state(false);
  function pickToc(b, c, v) { tocDrawer = false; if (autoHide) bars = false; openAt(b, c, v || null, { animate: true }); }

  async function loadMarks() {
    try {
      allMarks = (await get('/api/bookmarks')).filter((b) => b.translation_id === tr.id);
      marks = Object.fromEntries(allMarks.filter((b) => b.color).map((b) => [`${b.book_id}.${b.chapter}.${b.verse}`, b.color]));
    } catch {}
  }

  async function nextChapter() { const n = nextRef(book, chapterN); if (n) await openAt(n.bookId, n.chapter); }
  async function prevChapter() { const pr = prevRef(book, chapterN); if (pr) await openAt(pr.bookId, pr.chapter); }

  let saveTimer;
  function onPage(p) {
    if (!p.bookId) return;
    // the chapter asked for stops being "current" once the reader turns away from it (a report from before the jump does not count)
    if (focus && (p.byUser || (p.targetNonce === target?.nonce && !p.visibleKeys.some((k) => k.startsWith(`${focus}.`))))) focus = null;
    if (p.byUser && autoHide) bars = false;
    pos = p;
    // keep the target on the current place (same nonce, so nothing moves): a book that is shown again (full page, rewrite off) opens here
    // (only once the book has used the current target, so a new one that is still waiting for its text is not lost)
    if (p.visibleKeys[0] && (!target || target.nonce === p.targetNonce)) target = { key: p.visibleKeys[0], nonce: target?.nonce ?? 0 };
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => put('/api/progress', { translationId: tr.id, book: p.bookId, chapter: p.chapter, verse: p.firstVerse }).catch(() => {}), 800);
    if (rewrite?.show === 'side' && aiBookRef) aiBookRef.showKey?.(`${p.bookId}.${p.chapter}.${p.firstVerse}`);
  }
  function onEdge(dirn) {
    // in AI rewrite mode only one chapter is shown: turning past it goes back to the normal book
    if (!rewrite) return;
    const r = dirn === 'next' ? nextRef(rewrite.bookId, rewrite.chapter) : prevRef(rewrite.bookId, rewrite.chapter);
    rewrite = null;
    if (r) openAt(r.bookId, r.chapter, null, { atEnd: dirn === 'prev' });
  }

  // tapping a verse selects it and shows what can be done with it; the AI only runs when asked to explain
  function tapVerse(ref) {
    selected = selected?.key === ref.key ? null : ref;
  }
  const aiOn = $derived(!!session.user?.effective?.features?.aiHelper && session.status?.ai !== false);
  let askNow = $state(0);
  function explainSelected() {
    if (aiTab === 'rewrite') aiTab = 'explain';
    if (!aiOpen) aiOpenedAt = Date.now();
    aiOpen = true; askNow++;
  }
  let copied = $state(false);
  async function copySelected() {
    if (!selected) return;
    const ch = chapterData(selected.bookId, selected.chapter);
    const v = ch?.verses.find((x) => x.verse === selected.verse);
    const ref = tr?.kind === 'document' ? docTitle(selected.bookId, selected.chapter) : `${nameOf(selected.bookId)} ${selected.chapter}:${selected.verse}`;
    try { await navigator.clipboard.writeText(`${v?.text || ''}\n— ${ref} (${tr?.shortName || tr?.name})`); copied = true; setTimeout(() => (copied = false), 1500); } catch {}
  }
  function tapBlank() { if (selected) selected = null; else if (autoHide) bars = !bars; }

  let noteOpen = $state(null);
  function closeNote() { noteOpen = null; document.querySelectorAll('.fn.on').forEach((x) => x.classList.remove('on')); }
  async function jumpTo(r) {
    if (autoHide) bars = false;
    const target_ = books.find((b) => b.id === r.book) ? tr.id : r.translationId;
    if (target_ !== tr.id) await openTranslation(target_, r.book, r.chapter, r.verse);
    else await openAt(r.book, r.chapter, r.verse);
    await tick(); selected = { key: `${r.book}.${r.chapter}.${r.verse}`, bookId: r.book, chapter: r.chapter, verse: r.verse };
    aiState.askedKey = selected.key; // just show where it is; don't ask the AI again
  }

  async function changeTranslation(id) { await openTranslation(id, book, chapterN, pos.firstVerse); }

  async function saveSetting(patch) {
    if (session.user?.isChild) { session.settings = { ...session.settings, ...patch }; return; }
    session.settings = await put('/api/me/settings', patch);
  }

  // ---- audio ----
  async function loadAudioOptions() {
    audioOptions = null;
    try { audioOptions = await get(`/api/audio/options/${encodeURIComponent(tr.id)}`); } catch { audioOptions = { enabled: false, recordings: [], voices: [] }; }
    source = pickSource();
  }
  function pickSource() {
    if (!audioOptions?.enabled) return null;
    const saved = settings.voices?.[tr.id];
    const preferHuman = settings.preferHuman !== false;
    if (saved) {
      if (saved.type === 'recording' && audioOptions.recordings.some((r) => r.id === saved.id) && preferHuman) return saved;
      if (saved.type === 'ai' && audioOptions.voices.some((v) => v.id === saved.id) && !(preferHuman && audioOptions.recordings.length)) return saved;
    }
    if (preferHuman && audioOptions.recordings.length) return { type: 'recording', id: audioOptions.recordings[0].id };
    if (audioOptions.voices.length) return { type: 'ai', id: audioOptions.voices[0].id };
    if (audioOptions.recordings.length) return { type: 'recording', id: audioOptions.recordings[0].id };
    return null;
  }
  $effect(() => { speed = settings.audioSpeed || 1; autoTurn = settings.autoTurn !== false; });
  async function setPlay(bk, ch, start) {
    let c = chapterData(bk, ch);
    if (!c) { try { c = await fetchChapter(bk, ch); } catch { return; } }
    playVerses = c.verses; playStart = start; playCh = { bookId: bk, chapter: ch, bookName: c.bookName };
  }
  async function listen() {
    if (!source) { error = audioOptions?.enabled === false ? t('Read aloud is turned off for you.') : t('No voice is available for this translation.'); return; }
    await setPlay(selected?.bookId || book, selected?.chapter || chapterN, selected?.verse || pos.firstVerse);
    playerOn = true;
  }
  function onVerseAudio(v) {
    playingKey = v && playCh ? `${playCh.bookId}.${playCh.chapter}.${v}` : null;
    if (playingKey && autoTurn) { focus = `${playCh.bookId}.${playCh.chapter}`; bookRef?.showKey?.(playingKey); }
  }
  /** returns true when reading carries on with the next chapter */
  function onChapterEnd() {
    if (!autoTurn || !playCh) return false;
    const n = nextRef(playCh.bookId, playCh.chapter); if (!n) return false;
    focus = null;
    continueReading(n);
    return true;
  }
  async function continueReading(n) {
    await setPlay(n.bookId, n.chapter, 1);
    const k = `${n.bookId}.${n.chapter}.${playVerses[0]?.verse || 1}`;
    if (chapterData(n.bookId, n.chapter)) bookRef?.showKey?.(k); else openAt(n.bookId, n.chapter);
  }

  // ---- bookmarks / highlights ----
  const markRef = $derived(selected || { key: `${book}.${chapterN}.${pos.firstVerse}`, bookId: book, chapter: chapterN, verse: pos.firstVerse });
  let markNote = $state(''); let markColor = $state(null); let markExisting = $state(null);
  const markedHere = $derived(allMarks.some((b) => `${b.book_id}.${b.chapter}.${b.verse}` === markRef.key));
  function openMark() {
    markExisting = allMarks.find((b) => `${b.book_id}.${b.chapter}.${b.verse}` === markRef.key) || null;
    markNote = markExisting?.note || ''; markColor = markExisting?.color || null;
    showMark = true;
  }
  async function saveMark() {
    const r = markRef;
    if (markExisting) await put(`/api/bookmarks/${markExisting.id}`, { note: markNote, color: markColor });
    else await post('/api/bookmarks', { translationId: tr.id, book: r.bookId, chapter: r.chapter, verse: r.verse, note: markNote, color: markColor });
    showMark = false; loadMarks();
  }
  async function removeMark() { if (markExisting) await del(`/api/bookmarks/${markExisting.id}`); showMark = false; loadMarks(); }

  // ---- keys & gestures ----
  function onKey(e) {
    if (e.target.closest?.('input,textarea,select,[contenteditable]') || document.querySelector('.dlg-back')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); bookRef?.next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); bookRef?.prev(); }
    else if (e.key === 'Escape' && autoHide) bars = !bars;
  }
  function onMove(e) { if (autoHide && !bars && !coarse && (e.clientY <= 8 || e.clientY >= innerHeight - 8)) bars = true; }

  onMount(async () => {
    addEventListener('resize', onResize);
    try {
      await loadTranslations();
      while (!translations.length && downloading) { loading = true; await new Promise((r) => setTimeout(r, 2000)); await loadTranslations(); }
      if (!translations.length) { loading = false; error = session.user?.role === 'admin' ? t('No translations are ready yet. Add some under Translations.') : t('No translations are ready yet. Ask an admin to add some.'); return; }
      const qt = route.query.get('t');
      // a book opened from the library without a place goes back to where this reader was in it
      const goto = qt ? (route.query.get('b') ? { translationId: qt, book: route.query.get('b'), chapter: +route.query.get('c') || 1, verse: +route.query.get('v') || null } : ((await get(`/api/progress?t=${encodeURIComponent(qt)}`)) || { translationId: qt, book: null, chapter: 1, verse: null })) : await get('/api/progress');
      // a book asked for by link opens even when it is not on the list yet (an upload being checked)
      const ok = goto && (translations.some((x) => x.id === goto.translationId) || !!route.query.get('t'));
      const def = translations.find((x) => x.id === settings.defaultTranslation) || translations.find((x) => x.coverage === 'Full Bible' && x.source !== 'upload') || translations[0];
      await openTranslation(ok ? goto.translationId : def.id, ok ? goto.book : null, ok ? goto.chapter : 1, ok ? goto.verse : null);
    } catch (e) { error = e.message; }
    loading = false;
  });
  function onResize() { winW = innerWidth; }
  onDestroy(() => { removeEventListener('resize', onResize); clearTimeout(saveTimer); clearTimeout(barsTimer); });

  // books that are not Bibles are labelled by their section heading
  // in a book (not a Bible) a chapter is named by its title
  const docTitle = (bk, ch) => { const c = chapterData(bk, ch); return c?.title || toc.find((e) => e.book === bk && e.chapter === ch)?.title || c?.verses.find((v) => v.heading)?.heading || t('Section {n}', { n: ch }); };
  // "Book II · 3. The Shocking Alternative": the part the chapter is in, then the chapter
  const chapterPath = $derived.by(() => {
    if (!book) return '';
    const i = toc.findIndex((e) => e.book === book && e.chapter === chapterN);
    if (i < 0) return docTitle(book, chapterN);
    const me = toc[i]; let part = null;
    for (let j = i - 1; j >= 0; j--) if (toc[j].level < me.level) { part = toc[j]; break; }
    return part ? `${part.title} · ${me.title}` : me.title;
  });
  const chapterLabel = $derived(!book ? '' : tr?.kind === 'document' ? docTitle(book, chapterN) : `${bookName} ${chapterN}`);
  const sideBySide = $derived(rewrite?.show === 'side' && aiVerses.length);
  const turnMode = $derived(settings.turn || 'curl');
  const assetBase = $derived(tr ? `/api/translations/${encodeURIComponent(tr.id)}/assets/` : '');
  const trLang = $derived((tr?.language || 'en').slice(0, 3));
</script>

<svelte:window onkeydown={onKey} onmousemove={onMove} />

{#snippet tocPanel()}
  <TocPanel {books} {toc} isDoc={tr?.kind === 'document'} bookId={book} chapter={chapterN} bookmarks={allMarks} {nameOf} drawer={true}
    onPick={pickToc} onClose={() => (tocDrawer = false)} />
{/snippet}

{#snippet ai(mode)}
  <AiPanel {tr} book={selected?.bookId || book} bookName={selected ? nameOf(selected.bookId) : bookName} chapter={selected?.chapter || chapterN}
    chapterTitle={tr?.kind === 'document' ? docTitle(selected?.bookId || book, selected?.chapter || chapterN) : null} from={selected?.verse} to={selected?.verse}
    pageFrom={pos.firstVerse} pageTo={pos.lastVerse} selKey={selected?.key} ai={aiState} {mode} bind:tab={aiTab}
    rewriteOn={!!rewrite} onClose={() => (aiOpen = false)} onJump={(r) => { jumpTo(r); if (!wide) aiOpen = false; }}
    onRewrite={(r) => { rewrite = r ? { ...r, bookId: book, chapter: chapterN } : null; }} {askNow} />
{/snippet}

{#snippet books_(fill)}
  {#if rewrite && !sideBySide}
    <p class="aibanner"><span class="badge b-cc">{rewrite.label}</span><span>{t('Not the original text')}</span><button type="button" class="small" onclick={() => (rewrite = null)}>{t('Show original')}</button></p>
  {/if}
  <div class="books" class:split={sideBySide}>
    {#if sideBySide}
      <div class="half"><p class="lab">{t('Original')} · {tr.shortName}</p>
        <Book bind:this={bookRef} chapters={rwOriginal} target={{ key: `${rewrite.bookId}.${rewrite.chapter}.${pos.firstVerse}`, nonce: `rw${rewrite.bookId}${rewrite.chapter}` }} selected={selected?.key} playing={playingKey} {marks} {fontSize} {serif} layout="one" {fill} turn={turnMode}
          lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} label={t('Original text')} onVerseTap={tapVerse} onBlankTap={tapBlank} onNoteTap={(n) => (noteOpen = n)} {onEdge} {onPage} /></div>
      <div class="half ai-v"><p class="lab"><span class="badge b-cc">{rewrite.label}</span> {t('Not the original text')}</p>
        <Book bind:this={aiBookRef} chapters={rwAi} target={{ key: `${rewrite.bookId}.${rewrite.chapter}.${pos.firstVerse}`, nonce: `rwa${rewrite.bookId}${rewrite.chapter}` }} {fontSize} {serif} layout="one" {fill} turn={turnMode}
          lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} label={t('AI version')} onVerseTap={tapVerse} /></div>
    {:else if rewrite}
      <Book bind:this={bookRef} chapters={rwAi} target={{ key: `${rewrite.bookId}.${rewrite.chapter}.${pos.firstVerse}`, nonce: `rwr${rewrite.bookId}${rewrite.chapter}` }} selected={selected?.key} {fontSize} {serif}
        layout={settings.pages || 'auto'} {fill} turn={turnMode} lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} label={t('AI version')} onVerseTap={tapVerse} onBlankTap={tapBlank} {onEdge} {onPage} />
    {:else}
      <Book bind:this={bookRef} chapters={segChapters} {target} {focus} selected={selected?.key} playing={playingKey} {marks} {fontSize} {serif}
        layout={settings.pages || 'auto'} {fill} turn={turnMode} lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} bookTitle={tr.kind === 'document' ? tr.name : ''} titlePage={tr.kind === 'document' && segChapters[0]?.chapter === 1 ? { title: tr.name, author: tr.author, cover: tr.cover } : null} label={chapterLabel} onVerseTap={tapVerse} onBlankTap={tapBlank} onNoteTap={(n) => (noteOpen = n)} {onNeed} {onEdge} {onPage} />
    {/if}
  </div>
{/snippet}

<div class="reader" class:overlay={autoHide} class:hidden={autoHide && !bars} class:phone={!wide}>
  <header class="rtop">
    <a class="iconbtn" href="/library" aria-label={t('Library')}><Icon name="prev" size={22} stroke={2} /></a>
    <button type="button" class="where" onclick={() => (tocDrawer = true)} aria-label={t('Contents')}>
      <b>{tr?.kind === 'document' ? chapterPath || tr?.name : chapterLabel}</b><span>{tr?.name || ''}</span>
    </button>
    <button type="button" class="iconbtn" aria-label={t('Bookmark')} aria-pressed={markedHere} onclick={openMark}><Icon name="bookmark" size={22} /></button>
  </header>

  <div class="mid">
    <section class="stage" aria-label={t('Book')}>
      {#if error}<p class="error" role="alert" style="margin:auto">{error}</p>{/if}
      {#if tr && segChapters.length}{@render books_(!wide)}{/if}
      {#if loading}<p class="note" style="margin:auto">{downloading ? t('Downloading your translations…') : t('Loading…')}</p>{/if}
    </section>
    {#if aiOpen && tr && wide}<aside class="aside">{@render ai('aside')}</aside>{/if}
  </div>

  {#if playerOn && source && tr && playCh}
    <div class="playwrap" style="bottom:{autoHide && !bars ? 0 : footH}px">
      <Player {tr} book={playCh.bookId} bookName={playCh.bookName} chapter={playCh.chapter} verses={playVerses} options={audioOptions} bind:source bind:autoTurn bind:speed startVerse={playStart} variant="bar"
        autostart={true} onVerse={onVerseAudio} {onChapterEnd} onVoiceClick={() => (showVoices = true)} onClose={() => (playerOn = false)} />
    </div>
  {/if}
  {#if selected && !(aiOpen && !wide)}
    <div class="vbar" role="toolbar" aria-label={t('Selected verse')} style="bottom:{(autoHide && !bars ? 0 : footH) + 12}px">
      <span class="vref">{tr?.kind === 'document' ? docTitle(selected.bookId, selected.chapter) : `${nameOf(selected.bookId)} ${selected.chapter}:${selected.verse}`}</span>
      {#if aiOn}<button type="button" class="vb ai-b" onclick={explainSelected}><Icon name="spark" size={20} />{t('Explain')}</button>{/if}
      <button type="button" class="vb" onclick={openMark}><Icon name="bookmark" size={20} />{markedHere ? t('Bookmarked') : t('Bookmark')}</button>
      {#if audioOptions?.enabled && (audioOptions.recordings.length || audioOptions.voices.length)}<button type="button" class="vb" onclick={listen}><Icon name="headphones" size={20} />{t('Listen')}</button>{/if}
      <button type="button" class="vb" onclick={copySelected}><Icon name="copy" size={20} />{copied ? t('Copied') : t('Copy')}</button>
      <button type="button" class="vb x" aria-label={t('Close')} onclick={() => (selected = null)}><Icon name="close" size={18} /></button>
    </div>
  {/if}
  <footer class="rbot" bind:clientHeight={footH}>
    {#if pos.pages}
      <div class="prog"><span class="pl">{tr?.kind === 'document' ? '' : bookName}</span><span class="pbar"><i style="width:{Math.min(100, (pos.page / pos.pages) * 100)}%"></i></span><span class="pr">{t('Page {a} of {b}', { a: pos.page, b: pos.pages })}</span></div>
    {/if}
    <div class="acts">
      <button type="button" class="act" onclick={() => (tocDrawer = true)}><Icon name="list" size={24} />{t('Contents')}</button>
      <button type="button" class="act" onclick={() => (showSize = true)}><Icon name="size" size={24} />{t('Text')}</button>
      {#if tr?.source !== 'apibible'}<button type="button" class="act" onclick={() => (showSearch = true)}><Icon name="search" size={24} />{t('Search')}</button>{/if}
      {#if audioOptions?.enabled && (audioOptions.recordings.length || audioOptions.voices.length)}
        <button type="button" class="act" aria-pressed={playerOn} onclick={() => (playerOn ? (playerOn = false) : listen())}><Icon name="headphones" size={24} />{t('Listen')}</button>
      {/if}
      {#if session.user?.effective?.features?.aiHelper && session.status?.ai !== false}
        <button type="button" class="act ai-b" aria-pressed={aiOpen} onclick={() => (aiOpen = !aiOpen)}><Icon name="spark" size={24} />{t('Ask AI')}</button>
      {/if}
    </div>
  </footer>
</div>
{#if aiOpen && tr && !wide}<div class="dim" role="presentation" onclick={() => { if (Date.now() - aiOpenedAt > 450) aiOpen = false; }}></div><div class="sheetwrap">{@render ai('sheet')}</div>{/if}

{#if tocDrawer && tr}{@render tocPanel()}{/if}
{#if noteOpen}<NotePop note={noteOpen.note} x={noteOpen.x} y={noteOpen.y} bottom={noteOpen.bottom} onClose={closeNote}
  onGo={(p) => { closeNote(); jumpTo({ book: p.book, chapter: p.chapter, verse: p.verse, translationId: tr.id }); }} />{/if}
{#if showSearch && tr}<SearchDialog {tr} onClose={() => (showSearch = false)} onPick={(r) => { showSearch = false; jumpTo({ ...r, translationId: tr.id }); }} />{/if}
{#if showVoices && audioOptions}
  <VoicePicker {tr} options={audioOptions} {source} preferHuman={settings.preferHuman !== false} onClose={() => (showVoices = false)}
    onPick={(s, human) => { source = s; showVoices = false; saveSetting({ voices: { ...(settings.voices || {}), [tr.id]: s }, preferHuman: human }); if (!playerOn) listen(); }} />
{/if}
{#if showSize}
  <Dialog title={t('Text')} onClose={() => (showSize = false)}>
    <label class="field">{t('Text size')}<input type="range" min="14" max="32" bind:value={fontSize} onchange={() => saveSetting({ textSize: +fontSize })} style="accent-color:var(--accent);min-height:32px"></label>
    <Seg label={t('Text font')} options={[{ value: true, label: t('Serif') }, { value: false, label: t('Sans') }]} bind:value={serif} onchange={(v) => saveSetting({ font: v ? 'serif' : 'sans' })} />
    <Seg label={t('Pages side by side')} options={[{ value: 'auto', label: t('Auto from screen') }, { value: 'one', label: t('One') }, { value: 'two', label: t('Two') }]} value={settings.pages || 'auto'} onchange={(v) => saveSetting({ pages: v })} />
  </Dialog>
{/if}
{#if showMark}
  <Dialog title={t('Bookmark {ref}', { ref: `${nameOf(markRef.bookId)} ${markRef.chapter}:${markRef.verse}` })} onClose={() => (showMark = false)}>
    <div style="display:flex;flex-direction:column;gap:6px"><span style="font-size:13px;font-weight:500">{t('Highlight')}</span>
      <div class="row" role="group" aria-label={t('Highlight')}>
        {#each [[null, t('None')], ['yellow', t('Yellow')], ['green', t('Green')], ['blue', t('Blue')]] as [c, n]}
          <button type="button" class="swatch" aria-pressed={markColor === c} data-c={c} onclick={() => (markColor = c)}>{n}</button>
        {/each}
      </div></div>
    <label class="field">{t('Note')}<textarea class="input" bind:value={markNote} placeholder={t('Write a note (optional)')}></textarea></label>
    <div class="row" style="justify-content:space-between">{#if markExisting}<button type="button" class="btn2" onclick={removeMark}>{t('Remove bookmark')}</button>{:else}<span></span>{/if}
      <button type="button" class="btn" onclick={saveMark}>{t('Save')}</button></div>
  </Dialog>
{/if}

<style>
  .reader { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--wood); overflow: hidden; }
  .rtop { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(8px + env(safe-area-inset-top)) 12px 8px; background: var(--page); border-bottom: 1px solid var(--line2); z-index: 20; transition: transform .22s ease, opacity .22s; }
  .rtop .iconbtn { color: var(--ink); }
  .where { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; background: none; border: 0; color: var(--ink); cursor: pointer; padding: 2px 8px; border-radius: 10px; line-height: 1.25; }
  .where:hover { background: var(--bg); }
  .where b { font: 600 15px var(--sans); max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .where span { font-size: 12px; color: var(--muted2); max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mid { flex: 1; min-height: 0; display: flex; }
  .stage { flex: 1; min-width: 0; overflow: hidden; display: flex; flex-direction: column; align-items: center; padding: clamp(12px, 2.4vw, 32px); gap: 10px; }
  .aside { flex: 0 0 clamp(340px, 28vw, 400px); min-height: 0; position: relative; z-index: 25; }
  .reader.overlay .aside :global(.ai.aside) { padding-top: calc(18px + env(safe-area-inset-top)); }
  .rbot { flex: none; background: var(--page); border-top: 1px solid var(--line2); padding: 10px 18px calc(12px + env(safe-area-inset-bottom)); z-index: 20; transition: transform .22s ease, opacity .22s; box-shadow: 0 -8px 20px -14px rgba(0,0,0,.18); }
  .prog { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted2); margin: 0 auto 8px; max-width: 760px; }
  .pl { max-width: 30%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pbar { flex: 1; height: 4px; border-radius: 9px; background: var(--fill); overflow: hidden; }
  .pbar i { display: block; height: 100%; background: var(--accent); border-radius: 9px; transition: width .3s; }
  .pr { white-space: nowrap; }
  .acts { display: flex; justify-content: space-between; max-width: 560px; margin: 0 auto; }
  .act { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 50px; padding: 4px 2px; border: 0; background: none; color: var(--ink); font: 500 11px var(--sans); cursor: pointer; border-radius: 12px; white-space: nowrap; }
  .act:hover { background: var(--bg); }
  .act[aria-pressed='true'] { color: var(--accent); }
  .ai-b { color: var(--accent); }
  .vbar { position: absolute; left: 50%; transform: translateX(-50%); z-index: 30; display: flex; align-items: center; gap: 2px; padding: 6px; border-radius: 18px; background: var(--paper); box-shadow: 0 10px 30px rgba(0,0,0,.22); max-width: calc(100% - 16px); overflow-x: auto; scrollbar-width: none; animation: vin .15s ease-out; }
  @keyframes vin { from { opacity: 0; transform: translate(-50%, 6px); } }
  .vref { padding: 0 10px 0 8px; font: 600 13px var(--sans); color: var(--accent); white-space: nowrap; }
  .vb { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 58px; min-height: 48px; padding: 4px 6px; border: 0; border-radius: 12px; background: none; color: var(--ink); font: 500 11px var(--sans); cursor: pointer; white-space: nowrap; }
  .vb:hover { background: var(--bg); }
  .vb.x { min-width: 40px; color: var(--muted2); justify-content: center; }
  .playwrap { position: absolute; left: 0; right: 0; z-index: 19; transition: bottom .22s ease; }
  /* touch screens: the page fills the screen and the bars lie over it */
  .reader.overlay .rtop { position: absolute; top: 0; left: 0; right: 0; }
  .reader.overlay .rbot { position: absolute; bottom: 0; left: 0; right: 0; }
  .reader.overlay .stage { padding: calc(6px + env(safe-area-inset-top)) 6px calc(6px + env(safe-area-inset-bottom)); }
  .reader.hidden .rtop { transform: translateY(-100%); opacity: 0; pointer-events: none; }
  .reader.hidden .rbot { transform: translateY(100%); opacity: 0; pointer-events: none; }
  .reader.phone:not(.overlay) .stage { padding: 6px; }
  .books { flex: 1; min-height: 0; width: 100%; display: flex; }
  .books.split { gap: 12px; }
  .half { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .lab { margin: 0 0 6px; display: flex; gap: 8px; align-items: center; justify-content: center; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted2); }
  .ai-v :global(.bk-page) { background: var(--page-edge); }
  .aibanner { margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: center; font-size: 13px; color: var(--muted); }
  .sheetwrap { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; }
  .dim { position: fixed; inset: 0; background: rgba(0,0,0,.3); z-index: 39; }
  .swatch { min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); cursor: pointer; font: 500 14px var(--sans); }
  .swatch[data-c='yellow'] { background: #F3DFA8; color: #2B2622; } .swatch[data-c='green'] { background: #BEE0BE; color: #2B2622; } .swatch[data-c='blue'] { background: #BED2EC; color: #2B2622; }
  .swatch[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: 1px; }
</style>
