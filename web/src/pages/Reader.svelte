<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Book from '../components/Book.svelte';
  import AiPanel from '../components/AiPanel.svelte';
  import Player from '../components/Player.svelte';
  import VoicePicker from '../components/VoicePicker.svelte';
  import BookPicker from '../components/BookPicker.svelte';
  import SearchDialog from '../components/SearchDialog.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Seg from '../components/Seg.svelte';
  import Icon from '../lib/Icon.svelte';
  import NotePop from '../components/NotePop.svelte';
  import TocPanel from '../components/TocPanel.svelte';
  import Cover from '../components/Cover.svelte';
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
  const fpSetting = $derived(settings.fullPage || 'touch');
  let fullPage = $state(false);
  let fpInit = false;
  $effect(() => { if (!fpInit && session.settings) { fpInit = true; fullPage = fpSetting === 'always' || (fpSetting === 'touch' && coarse); } });
  let controls = $state(false);
  let aiOpen = $state(!coarse && innerWidth >= 1000);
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
  /** keep at most 3 Bible books (or 8 API chapters) loaded, dropping the far side */
  function trim(list, side) {
    if (isApi()) { while (list.length > 8) list = side === 'start' ? list.slice(1) : list.slice(0, -1); return list; }
    const ids = [...new Set(list.map((c) => c.bookId))];
    while (ids.length > 3) { const drop = side === 'start' ? ids.shift() : ids.pop(); list = list.filter((c) => c.bookId !== drop); }
    return list;
  }

  let toc = $state([]);
  async function loadToc() { const id = tr?.id; toc = []; try { const r = await get(`/api/translations/${encodeURIComponent(id)}/toc`); if (tr?.id === id) toc = r; } catch {} }
  const tocOpen = $derived(settings.toc ?? true);
  let tocDrawer = $state(false);
  function toggleToc() { if (wide && !fullPage) saveSetting({ toc: !tocOpen }); else tocDrawer = !tocDrawer; }
  function pickToc(b, c, v) { tocDrawer = false; openAt(b, c, v || null, { animate: true }); }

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
    if (focus && (p.byUser || !p.visibleKeys.some((k) => k.startsWith(`${focus}.`)))) focus = null;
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

  function tapVerse(ref) {
    selected = selected?.key === ref.key ? null : ref;
    if (selected) {
      if (aiTab === 'rewrite') aiTab = 'explain';
      // the tap's own click lands on the backdrop that opens with the sheet; aiOpenedAt lets the backdrop ignore it
      if (session.user?.effective?.features?.aiHelper && session.status?.ai !== false) { if (!aiOpen) aiOpenedAt = Date.now(); aiOpen = true; }
      if (fullPage) controls = true;
    }
  }
  function tapBlank() { if (fullPage) controls = !controls; else selected = null; }

  let noteOpen = $state(null);
  function closeNote() { noteOpen = null; document.querySelectorAll('.fn.on').forEach((x) => x.classList.remove('on')); }
  async function jumpTo(r) {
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
    else if (e.key === 'Escape' && fullPage) controls = !controls;
  }
  function onMove(e) { if (fullPage && !controls && !coarse && e.clientY >= innerHeight - 8) controls = true; }
  let sheetY = null;
  function sheetDown(e) { sheetY = e.clientY; }
  function sheetUp(e) { if (sheetY != null && e.clientY - sheetY > 50) controls = false; sheetY = null; }
  let handleY = null;
  function handleDown(e) { handleY = e.clientY; }
  function handleUp(e) { if (handleY != null && handleY - e.clientY > 30) controls = true; handleY = null; }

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
  onDestroy(() => { removeEventListener('resize', onResize); clearTimeout(saveTimer); });

  // books that are not Bibles are labelled by their section heading
  // in a book (not a Bible) a chapter is named by its title
  const docTitle = (bk, ch) => { const c = chapterData(bk, ch); return c?.title || toc.find((e) => e.book === bk && e.chapter === ch)?.title || c?.verses.find((v) => v.heading)?.heading || t('Section {n}', { n: ch }); };
  // phones reading a book (not a Bible) get a slim bar with the contents button and where they are
  const phoneBookHead = $derived(tr?.kind === 'document' && winW < 640);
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

{#snippet trSelect(id)}
  <a href="/library" class="bookchip" {id}>
    <Cover title={tr?.name || ''} src={tr?.cover} w={26} h={36} />
    <span class="bc-t"><span class="bc-n">{tr?.name}</span> <span class="bc-c">· {t('change book')}</span></span>
  </a>
{/snippet}

{#snippet tools(compact)}
  <button type="button" class="iconbtn" aria-label={t('Text size')} onclick={() => (showSize = true)}><Icon name="size" /></button>
  <button type="button" class="iconbtn" aria-label={t('Bookmark')} aria-pressed={markedHere} onclick={openMark}><Icon name="bookmark" /></button>
  {#if tr?.source !== 'apibible'}<button type="button" class="iconbtn" aria-label={t('Search')} onclick={() => (showSearch = true)}><Icon name="search" /></button>{/if}
  {#if audioOptions?.enabled && (audioOptions.recordings.length || audioOptions.voices.length)}
    <button type="button" class="tb" aria-pressed={playerOn} onclick={() => (playerOn ? (playerOn = false) : listen())}><Icon name="headphones" size={18} />{t('Listen')}</button>
  {/if}
  {#if session.user?.effective?.features?.aiHelper && session.status?.ai !== false}
    <button type="button" class="tb" aria-pressed={aiOpen} onclick={() => (aiOpen = !aiOpen)}><Icon name="spark" size={18} />{t('AI helper')}</button>
  {/if}
{/snippet}

{#snippet tocPanel(drawer)}
  <TocPanel {books} {toc} isDoc={tr?.kind === 'document'} bookId={book} chapter={chapterN} bookmarks={allMarks} {nameOf} {drawer}
    onPick={pickToc} onClose={() => (tocDrawer = false)} />
{/snippet}

{#snippet ai(mode)}
  <AiPanel {tr} book={selected?.bookId || book} bookName={selected ? nameOf(selected.bookId) : bookName} chapter={selected?.chapter || chapterN}
    chapterTitle={tr?.kind === 'document' ? docTitle(selected?.bookId || book, selected?.chapter || chapterN) : null} from={selected?.verse} to={selected?.verse}
    pageFrom={pos.firstVerse} pageTo={pos.lastVerse} selKey={selected?.key} ai={aiState} {mode} bind:tab={aiTab}
    rewriteOn={!!rewrite} onClose={mode !== 'aside' ? () => (aiOpen = false) : undefined} onJump={(r) => { jumpTo(r); if (!wide) aiOpen = false; }}
    onRewrite={(r) => { rewrite = r ? { ...r, bookId: book, chapter: chapterN } : null; }} />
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
        layout={settings.pages || 'auto'} {fill} turn={turnMode} lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} label={t('AI version')} onVerseTap={tapVerse} onBlankTap={tapBlank} {onEdge} {onPage}
        onSwipeUp={() => fullPage && (controls = true)} />
    {:else}
      <Book bind:this={bookRef} chapters={segChapters} {target} {focus} selected={selected?.key} playing={playingKey} {marks} {fontSize} {serif}
        layout={settings.pages || 'auto'} {fill} turn={turnMode} lang={trLang} dir={tr.direction || 'ltr'} numbers={tr.kind !== 'document'} assetBase={assetBase} label={chapterLabel} onVerseTap={tapVerse} onBlankTap={tapBlank} onNoteTap={(n) => (noteOpen = n)} {onNeed} {onEdge} {onPage}
        onSwipeUp={() => fullPage && (controls = true)} />
    {/if}
  </div>
{/snippet}

{#if !fullPage}
  <div class="reader">
    <Topbar />
    <div class="toolbar">
      {#if tr}
      <button type="button" class="tb toc-btn" aria-pressed={wide ? tocOpen : tocDrawer} onclick={toggleToc}><Icon name="list" size={18} />{t('Contents')}</button>
      <button type="button" class="iconbtn" aria-label={t('Previous chapter')} onclick={prevChapter}><Icon name="prev" /></button>
      <button type="button" class="input tsel pick" onclick={() => (tr?.kind === 'document' ? toggleToc() : (showBooks = true))} aria-label={t('Book and chapter')}>{chapterLabel} ▾</button>
      {@render trSelect('tr-normal')}
      <button type="button" class="iconbtn" aria-label={t('Next chapter')} onclick={() => nextChapter()}><Icon name="next" /></button>
      <span class="right">
        {@render tools(false)}
        <button type="button" class="tb" onclick={() => { fullPage = true; controls = false; }}><Icon name="expand" size={18} />{t('Full page')}</button>
      </span>
      {/if}
    </div>
    <div class="content">
      {#if tr && wide && tocOpen}{@render tocPanel(false)}{/if}
      <section class="stage" aria-label={t('Book')}>
        {#if error}<p class="error" role="alert" style="margin:auto">{error}</p>{/if}
        {#if tr && segChapters.length}{@render books_(false)}{/if}
        {#if loading}<p class="hint" style="margin:auto">{downloading ? t('Downloading your translations…') : t('Loading…')}</p>{:else if segChapters.length}
          <p class="hint"><Icon name="hand" size={18} />{coarse ? t('Swipe to turn the page · tap a verse to ask the AI') : t('Drag the page or click its edge to turn · arrow keys work too · click a verse to ask the AI')}</p>{/if}
      </section>
      {#if aiOpen && tr && wide}<aside class="aside">{@render ai('aside')}</aside>{/if}
    </div>
    {#if playerOn && source && tr && playCh}
      <Player {tr} book={playCh.bookId} bookName={playCh.bookName} chapter={playCh.chapter} verses={playVerses} options={audioOptions} bind:source bind:autoTurn bind:speed startVerse={playStart} variant="bar"
          autostart={true} onVerse={onVerseAudio} {onChapterEnd} onVoiceClick={() => (showVoices = true)} onClose={() => (playerOn = false)} />
    {/if}
    {#if aiOpen && tr && !wide}<div class="dim" role="presentation" onclick={() => { if (Date.now() - aiOpenedAt > 450) aiOpen = false; }}></div><div class="sheetwrap">{@render ai('sheet')}</div>{/if}
  </div>
{:else}
  <div class="fp" class:open={controls} class:withhead={phoneBookHead}>
    {#if phoneBookHead}
      <header class="bookhead">
        <button type="button" class="iconbtn" aria-label={t('Contents')} onclick={() => (tocDrawer = true)}><Icon name="list" /></button>
        <span class="bh-t"><strong>{tr.name}</strong><span>{chapterPath}</span></span>
      </header>
    {/if}
    {#if error}<p class="error" role="alert" style="position:absolute;top:16px;left:16px;right:16px;z-index:5">{error}</p>{/if}
    {#if tr && segChapters.length}{@render books_(true)}{/if}
    {#if !controls}
      <button type="button" class="handle" aria-label={t('Show controls and AI')} onclick={() => (controls = true)} onpointerdown={handleDown} onpointerup={handleUp}>
        <Icon name="up" size={18} stroke={2} /><span aria-hidden="true"></span></button>
    {/if}
    {#if playerOn && source && tr && playCh}
      <div class="miniwrap" class:raised={controls}>
        <Player {tr} book={playCh.bookId} bookName={playCh.bookName} chapter={playCh.chapter} verses={playVerses} options={audioOptions} bind:source bind:autoTurn bind:speed startVerse={playStart} variant="mini"
          autostart={true} onVerse={onVerseAudio} {onChapterEnd} onVoiceClick={() => (showVoices = true)} onClose={() => (playerOn = false)} />
      </div>
    {/if}
    {#if controls && aiOpen && tr && !wide}
      <div class="dim" role="presentation" onclick={() => { if (Date.now() - aiOpenedAt > 450) aiOpen = false; }}></div>
      <div class="sheetwrap fpsheet">{@render ai('sheet')}</div>
    {:else if controls}
      {#if aiOpen && tr && wide}<div class="floatai">{@render ai('float')}</div>{/if}
      <section class="controls" aria-label={t('Controls')} onpointerdown={sheetDown} onpointerup={sheetUp}>
        <button type="button" class="grabbtn" aria-label={t('Hide controls')} onclick={() => (controls = false)}><span aria-hidden="true"></span></button>
        <div class="crow">
          <a href="/translations" class="iconbtn" aria-label={t('Library')}><Icon name="prev" /></a>
          <button type="button" class="iconbtn" aria-label={t('Contents')} aria-pressed={tocDrawer} onclick={() => { tocDrawer = true; controls = false; }}><Icon name="list" /></button>
          <button type="button" class="input tsel pick" onclick={() => { if (tr?.kind === 'document') { tocDrawer = true; controls = false; } else showBooks = true; }} aria-label={t('Book and chapter')}>{chapterLabel} ▾</button>
          {@render trSelect('tr-fp')}
          <span class="right">
            {@render tools(true)}
            <a href="/settings" class="iconbtn" aria-label={t('Settings')}><Icon name="settings" /></a>
            <button type="button" class="btn2 solid" onclick={() => { fullPage = false; controls = false; }}>{t('Exit full page')}</button>
          </span>
        </div>
        {#if bookObj}
          <div class="prog"><span>{t('{book} {n} of {total}', { book: bookName, n: chapterN, total: bookObj.chapters })}</span>
            <div class="pbar" aria-hidden="true"><span style="width:{(chapterN / bookObj.chapters) * 100}%"></span></div><span>{t('Swipe down to hide')}</span></div>
        {/if}
      </section>
    {/if}
  </div>
{/if}

{#if tocDrawer && tr && (!wide || fullPage)}{@render tocPanel(true)}{/if}
{#if noteOpen}<NotePop note={noteOpen.note} x={noteOpen.x} y={noteOpen.y} bottom={noteOpen.bottom} onClose={closeNote}
  onGo={(p) => { closeNote(); jumpTo({ book: p.book, chapter: p.chapter, verse: p.verse, translationId: tr.id }); }} />{/if}
{#if showBooks}<BookPicker {books} {book} chapter={chapterN} onClose={() => (showBooks = false)} onPick={(b, c) => { showBooks = false; openAt(b, c); }} />{/if}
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
  .reader { min-height: 100dvh; height: 100dvh; display: flex; flex-direction: column; background: var(--bg); }
  .toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px var(--pad); background: var(--paper2); border-bottom: 1px solid var(--line2); }
  .right { margin-left: auto; display: flex; gap: 8px; flex-wrap: wrap; }
  :global(.tsel) { width: auto; max-width: 300px; font-weight: 500; padding: 10px 12px; }
  .pick { cursor: pointer; text-align: left; min-width: 110px; }
  .bookchip { display: inline-flex; align-items: center; gap: 10px; padding: 4px 12px 4px 4px; min-height: 44px; box-sizing: border-box; border-radius: 8px; border: 1.5px solid var(--line); background: var(--field); text-decoration: none; color: var(--ink); min-width: 0; max-width: min(420px, 100%); }
  .bc-t { font: 500 14px var(--sans); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .bc-c { color: var(--muted2); }
  :global(.tb) { display: inline-flex; align-items: center; gap: 8px; font: 500 14px var(--sans); padding: 0 14px; min-height: 44px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); cursor: pointer; text-decoration: none; }
  :global(.tb[aria-pressed='true']) { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  .content { flex: 1; min-height: 0; display: flex; }
  .reader > :global(*) { flex-shrink: 0; }
  .reader > .content { flex-shrink: 1; }
  .stage { flex: 1; min-width: 0; overflow: hidden; background: var(--wood); padding: clamp(10px, 2vw, 24px); display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .aside { flex: 0 0 clamp(320px, 28vw, 380px); min-height: 0; }
  .hint { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 13px; color: #E2D3B8; text-align: center; }
  :root[data-theme='modern'] .hint { color: var(--muted); }
  .books { flex: 1; min-height: 0; width: 100%; display: flex; }
  .books.split { gap: 12px; }
  .half { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .lab { margin: 0 0 6px; display: flex; gap: 8px; align-items: center; justify-content: center; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: #E2D3B8; }
  .ai-v :global(.bk-page) { background: var(--page-edge); }
  .aibanner { margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: center; font-size: 13px; color: #E2D3B8; }
  .sheetwrap { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; }
  .fp { position: fixed; inset: 0; overflow: hidden; background: var(--wood); display: flex; flex-direction: column; padding: 10px 10px 58px; }
  .fp.withhead { padding-top: 0; }
  .bookhead { display: flex; align-items: center; gap: 8px; padding: 10px 12px calc(10px) 12px; margin: 0 -10px 10px; padding-top: calc(10px + env(safe-area-inset-top)); background: var(--paper2); border-bottom: 1px solid var(--line2); color: var(--ink); }
  .bh-t { flex: 1; min-width: 0; font-size: 13px; line-height: 1.3; }
  .bh-t strong { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bh-t span { color: var(--muted2); display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .handle { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 22px 8px; min-height: 44px; min-width: 88px; border: 0; border-radius: 99px; background: rgba(20,12,8,.45); color: #EADFC9; cursor: pointer; touch-action: none; z-index: 10; }
  .handle span { width: 40px; height: 4px; border-radius: 99px; background: #EADFC9; }
  .miniwrap { position: absolute; left: 12px; right: 12px; bottom: 62px; z-index: 15; max-width: 560px; margin: 0 auto; }
  .miniwrap.raised { bottom: 150px; }
  .controls { position: absolute; left: 0; right: 0; bottom: 0; z-index: 30; background: var(--paper); border-radius: 18px 18px 0 0; box-shadow: 0 -10px 30px rgba(0,0,0,.3); padding: 8px var(--pad) 18px; display: flex; flex-direction: column; gap: 10px; touch-action: none; }
  .grabbtn { align-self: center; min-width: 88px; min-height: 28px; border: 0; background: none; cursor: pointer; display: flex; justify-content: center; align-items: center; }
  .grabbtn span { width: 44px; height: 5px; border-radius: 99px; background: var(--line); }
  .crow { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .prog { display: flex; align-items: center; gap: 12px; font-size: 12px; color: var(--muted); }
  .pbar { flex: 1; height: 4px; border-radius: 99px; background: var(--line3); } .pbar span { display: block; height: 4px; border-radius: 99px; background: var(--accent); }
  .floatai { position: absolute; top: 16px; right: 16px; bottom: 170px; width: min(380px, calc(100% - 32px)); z-index: 35; }
  .fpsheet { z-index: 45; }
  .dim { position: fixed; inset: 0; background: rgba(20,12,8,.35); z-index: 39; }
  .swatch { min-height: 44px; padding: 0 14px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); cursor: pointer; font: 500 14px var(--sans); }
  .swatch[data-c='yellow'] { background: #F3DFA8; color: #2B2622; } .swatch[data-c='green'] { background: #BEE0BE; color: #2B2622; } .swatch[data-c='blue'] { background: #BED2EC; color: #2B2622; }
  .swatch[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: 1px; }
  @media (max-width: 640px) { .right :global(.tb) { padding: 0 10px; } .toolbar { gap: 8px; } }
</style>
