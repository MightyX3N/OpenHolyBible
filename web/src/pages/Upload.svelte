<script>
  import { onMount, onDestroy } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Icon from '../lib/Icon.svelte';
  import Cover from '../components/Cover.svelte';
  import { api, get, put, post } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let { id = null } = $props();
  let up = $state(null); let error = $state(''); let busy = $state(false);
  let name = $state(''); let language = $state('eng'); let visibility = $state('private'); let rights = $state(false);
  let author = $state(''); let shelf = $state('bibles'); let dragOver = $state(false);
  let isbn = $state(''); let isbnBusy = $state(false); let isbnMsg = $state('');
  let fileInput = $state();
  let edit = $state(null); // {book, bookName, chapter, raw}
  let browse = $state(false); let browseBook = $state(''); let browseCh = $state(1);
  let timer;

  async function load() {
    if (!id) return;
    try {
      up = await get(`/api/uploads/${id}`);
      if (!name && up.status !== 'processing') { name = up.name; author = up.author || ''; shelf = up.shelf; language = up.language; visibility = up.visibility; rights = up.rightsConfirmed; isbn = up.isbn || ''; }
      if (up.status === 'processing') timer = setTimeout(load, 1500);
    } catch (e) { error = e.message; }
  }
  onMount(load);
  onDestroy(() => clearTimeout(timer));
  $effect(() => { id; up = null; name = ''; clearTimeout(timer); load(); });

  async function pick() { send(fileInput.files[0]); }
  function drop(e) { e.preventDefault(); dragOver = false; send(e.dataTransfer?.files?.[0]); }
  async function send(f) {
    if (!f) return;
    error = ''; busy = true;
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api('/api/uploads', { method: 'POST', body: fd }); navigate(`/upload/${r.id}`); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
  async function save() {
    busy = true; error = '';
    try { await put(`/api/uploads/${id}`, { name, author, shelf, language, visibility, rightsConfirmed: rights, save: true }); navigate('/library'); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
  // look the book up by its ISBN: the real title, author and cover
  async function lookIsbn() {
    isbnBusy = true; isbnMsg = ''; error = '';
    try {
      const r = await post(`/api/uploads/${id}/isbn`, { isbn });
      if (r.isbn === null) { isbnMsg = ''; up = { ...up, isbn: null, isbnInfo: null, publisher: null, published: null }; return; }
      isbn = r.isbn;
      const info = r.translation?.isbnInfo;
      if (info?.title) name = info.title;
      if (info?.authors?.length && up.kind === 'document') author = info.authors.slice(0, 3).join(', ');
      if (info?.language && langs.some(([c]) => c === info.language)) language = info.language;
      up = { ...up, ...r.translation, progress: up.progress, books: up.books, spot: up.spot, problems: up.problems, counts: up.counts, contents: up.contents };
      isbnMsg = r.error ? t('Open Library could not be reached. The ISBN is saved; try again later.') : !r.info ? (r.cover ? t('Open Library has the cover of this book, but no details.') : t('Open Library does not know this ISBN yet.')) : '';
    } catch (e) { isbnMsg = e.message; } finally { isbnBusy = false; }
  }
  async function recheck() {
    if (up.status === 'ready' && !confirm(t('Read and check this file again with the newest version? Changes you made with “Fix split” are replaced.'))) return;
    busy = true; error = '';
    try { await post(`/api/uploads/${id}/recheck`); clearTimeout(timer); await load(); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
  async function openEdit(b, bookName, ch) {
    const r = await get(`/api/uploads/${id}/chapter/${b}/${ch}`);
    edit = { book: b, bookName, chapter: ch, raw: r.raw };
  }
  async function saveEdit() {
    await put(`/api/uploads/${id}/chapter/${edit.book}/${edit.chapter}`, { raw: edit.raw });
    edit = null; load();
  }
  const progressText = $derived(up?.progress?.step === 'isbn' ? t('Looking the book up by its ISBN…') : up?.progress?.step === 'waiting' ? t('Waiting to be checked again with the newest version…') : up?.progress?.step === 'reading' ? (up.progress.pages ? t('Reading page {a} of {b}…', { a: up.progress.page || 0, b: up.progress.pages }) : t('Reading the file…')) : up?.progress?.step === 'checking' ? t('The AI is checking the file…') : t('Finding the structure…'));
  const FORMATS = { epub: 'EPUB', usfm: 'USFM', usx: 'USX', usfx: 'USFX', osis: 'OSIS', zefania: 'Zefania', pdf: 'PDF' };
  const formatLabel = $derived(up?.format === 'pdf' && up.kind === 'document' ? t('PDF · structure from bookmarks and text sizes') : up?.format === 'pdf' ? (up.progress?.ocrPages ? t('PDF · OCR used on {n} scanned pages', { n: up.progress.ocrPages }) : t('PDF · read from the page layout')) : t('{f} · structure from the file', { f: FORMATS[up?.format] || up?.format }));
  const minLevel = $derived(up?.contents?.length ? Math.min(...up.contents.map((c) => c.level)) : 1);
  // an entry with entries under it is a part; the others are chapters
  const hasKids = (i) => i + 1 < (up?.contents?.length || 0) && up.contents[i + 1].level > up.contents[i].level;
  const plural = (n, one, many) => (n === 1 ? t(one) : t(many, { n }));
  const countsText = $derived.by(() => {
    const cs = up?.contents || []; const c = up?.counts || {}; const out = [];
    const parts = cs.filter((_, i) => hasKids(i)).length;
    if (parts) out.push(plural(parts, '1 part', '{n} parts'));
    out.push(plural(cs.length - parts, '1 chapter', '{n} chapters'));
    if (c.notes) out.push(plural(c.notes, '1 footnote', '{n} footnotes'));
    if (c.pictures) out.push(plural(c.pictures, '1 picture', '{n} pictures'));
    return `${out.join(' · ')}.`;
  });
  function metaOf(c) {
    const i = up.contents.indexOf(c);
    if (hasKids(i)) {
      let n = 0;
      for (let j = i + 1; j < up.contents.length && up.contents[j].level > c.level; j++) if (!hasKids(j)) n++;
      return plural(n, '1 chapter', '{n} chapters');
    }
    const out = [];
    if (c.notes) out.push(plural(c.notes, '1 footnote', '{n} footnotes'));
    if (c.pictures) out.push(plural(c.pictures, '1 picture', '{n} pictures'));
    return out.join(' · ');
  }
  const CHECK = {
    bible: { cls: 'b-pd', label: 'AI check: this is a Bible' },
    bible_related: { cls: 'b-nd', label: 'AI check: Bible-related, not a Bible' },
    not_bible: { cls: 'b-grey', label: 'AI check: not a Bible, or unclear' },
    unclear: { cls: 'b-grey', label: 'AI check: not a Bible, or unclear' },
  };
  const LANGS = [['eng', 'English'], ['dan', 'Dansk'], ['deu', 'Deutsch'], ['nld', 'Nederlands'], ['swe', 'Svenska'], ['nor', 'Norsk'], ['fra', 'Français'], ['spa', 'Español'], ['por', 'Português'], ['ita', 'Italiano'], ['pol', 'Polski']];
  // the file's own language is always on the list
  const langs = $derived(LANGS.some(([c]) => c === language) || !language ? LANGS : [...LANGS, [language, languageName(language)]]);
  function languageName(c) { try { return new Intl.DisplayNames([session.user?.language === 'da' ? 'da' : 'en'], { type: 'language' }).of(c) || c; } catch { return c; } }
  const realProblems = $derived((up?.problems || []).filter((p) => !p.omitted));
  const leftOut = $derived((up?.problems || []).filter((p) => p.omitted));
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <header><h1 class="title">{t('Add a book')}</h1><p class="sub">{t('Ebooks and Bible files keep their real structure. PDFs are read from their page layout.')}</p></header>
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    {#snippet dropzone(big)}
      <label class="drop" class:big class:over={dragOver} ondragover={(e) => { e.preventDefault(); dragOver = true; }} ondragleave={() => (dragOver = false)} ondrop={drop}>
        <span class="dicon"><Icon name={busy ? 'spinner' : 'upload'} size={big ? 30 : 22} /></span>
        <strong>{busy ? t('Uploading…') : big ? t('Drop a file here') : t('Add another file')}</strong>
        {#if big}<span class="note">{session.status?.app ? t('It stays on this device.') : t('It is kept on this server, only for you until you share it. Max {n} MB for you.', { n: session.user?.effective?.limits?.uploadMb === null || session.user?.role === 'admin' ? '2000' : session.user?.effective?.limits?.uploadMb })}</span>{/if}
        <span class="btn choose">{t('Choose a file')}</span>
        <input type="file" accept=".pdf,.epub,.usfm,.sfm,.usx,.xml,.osis,.zip,.txt,application/pdf,application/epub+zip" bind:this={fileInput} onchange={pick} class="sr">
      </label>
    {/snippet}
    {#snippet formats(cols)}
      <ul class="fmts" class:cols>
        <li><span class="ext">EPUB</span><strong>{t('Ebooks')}</strong><span class="note">{t('Chapters, headings, footnotes, pictures and the cover come from the file.')}</span></li>
        <li><span class="ext">USFM · USX · OSIS · Zefania</span><strong>{t('Bible files')}</strong><span class="note">{t('Books, chapters, verses, headings and footnotes are marked in the file, nothing is guessed.')}</span></li>
        <li><span class="ext">PDF</span><strong>PDF</strong><span class="note">{t('Printed Bibles: books, chapters, verses, poetry and footnotes are read from the page layout. Other books: chapters from bookmarks, headings from text sizes. Scanned pages are read with OCR.')}</span></li>
      </ul>
    {/snippet}

    {#if !id}
      {@render dropzone(true)}
      <section class="fsec"><div class="sec-h"><h2>{t('Files you can add')}</h2></div>{@render formats(true)}</section>
    {:else}
      <div class="two">
      <section class="card main">
        {#if !up}
          <p class="note">{t('Loading…')}</p>
        {:else}
          <div class="head">
            <Cover title={name || up.name} sub={author || up.author || ''} src={up.cover} w={110} h={160} />
            <div class="fields">
              <div class="badges">
                {#if up.status === 'processing'}<span class="badge b-grey"><Icon name="spinner" size={12} /> {progressText}</span>
                {:else if up.format}<span class="badge b-pd">{formatLabel}</span>{/if}
                {#if up.aiCheck}<span class="badge {CHECK[up.aiCheck].cls}">{t(CHECK[up.aiCheck].label)}</span>{/if}
              </div>
              {#if up.status === 'review' || up.status === 'ready'}
                <label class="field">{t('Title')}<input class="input" bind:value={name} maxlength="80"></label>
                <div class="row" style="gap:10px">
                  <label class="field" style="flex:1 1 160px">{t('Author')}<input class="input" bind:value={author} maxlength="120"></label>
                  <label class="field" style="flex:1 1 140px">{t('Language')}<select class="input" bind:value={language}>{#each langs as [c, n]}<option value={c}>{n}</option>{/each}</select></label>
                  <label class="field" style="flex:1 1 140px">{t('Shelf')}<select class="input" bind:value={shelf}><option value="bibles">{t('Bibles')}</option><option value="books">{t('Books')}</option></select></label>
                </div>
                <div class="isbn">
                  <label class="field">{t('ISBN')}
                    <span class="isbn-row"><input class="input" bind:value={isbn} inputmode="numeric" maxlength="20" placeholder="978…" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lookIsbn(); } }}>
                      <button type="button" class="btn2" onclick={lookIsbn} disabled={isbnBusy || (!isbn.trim() && !up.isbn)}>{#if isbnBusy}<Icon name="spinner" size={14} />{/if}{!isbn.trim() && up.isbn ? t('Remove') : t('Look up')}</button></span>
                  </label>
                  {#if up.isbnInfo || up.publisher}
                    <p class="note isbn-info">{[up.publisher, up.published].filter(Boolean).join(' · ')}{up.publisher || up.published ? ' · ' : ''}<a href={up.isbnInfo?.url || `https://openlibrary.org/isbn/${up.isbn}`} target="_blank" rel="noopener">{t('Details from Open Library')}</a></p>
                  {:else if !up.isbn && !isbnMsg}
                    <p class="note isbn-info">{t('No ISBN was found in the file. Type the one printed in the book to get its real title and cover.')}</p>
                  {/if}
                  {#if isbnMsg}<p class="note isbn-info">{isbnMsg}</p>{/if}
                </div>
              {:else}
                <p class="note" style="margin:0">{up.name}</p>
              {/if}
            </div>
          </div>
          {#if up.status === 'error'}<p class="error">{up.error}</p><div class="row"><button type="button" class="btn2" onclick={recheck} disabled={busy}>{t('Check again')}</button></div>{/if}
          {#if up.aiCheck && up.aiCheck !== 'bible' && !(up.aiCheck === 'bible_related' && up.kind === 'document')}
            <div class="warnbox" role="alert"><strong>{up.aiCheck === 'bible_related' ? t('This looks Bible-related, but not like an actual Bible.') : t('The AI could not match this to a Bible.')}</strong> {up.aiCheckNote} {t('It may still be something the AI does not understand, so you decide. If you keep it, it is marked with a warning.')}</div>
          {/if}
          {#if up.status === 'review' || up.status === 'ready'}
            {#if up.kind === 'document'}
              <div>
                <h2 class="h2">{t('Contents found in the file')}</h2>
                <p class="note" style="margin:0 0 10px">{countsText} {t('Check the order before saving.')}</p>
                {#if up.contents?.length}
                  <ol class="tree">
                    {#each up.contents as c}
                      <li style="padding-inline-start:{10 + (c.level - minLevel) * 18}px"><span class="tt" class:top={c.level === minLevel}>{c.title || t('Section {n}', { n: c.chapter })}</span><span class="meta">{metaOf(c)}</span></li>
                    {/each}
                  </ol>
                {/if}
              </div>
            {:else}
              <div>
                <h2 class="h2">{up.format && up.format !== 'pdf' ? t('Contents found in the file') : t('Spot check the verse split')}</h2>
                <p class="note" style="margin:0 0 10px">{t('{books} books · {chapters} chapters · {notes} footnotes', { books: up.books.length, chapters: up.counts?.chapters || 0, notes: up.counts?.notes || 0 })}</p>
              </div>
              {#if realProblems.length}<p class="note" style="color:var(--warn2)">{realProblems.slice(0, 4).map((p) => p.message).join(' · ')}{realProblems.length > 4 ? ` · ${t('{n} more', { n: realProblems.length - 4 })}` : ''}</p>{/if}
              {#if leftOut.length}<p class="note">{t('Not in this translation, like in many modern ones (usually given in a footnote): {list}', { list: leftOut.map((p) => p.message).join(', ') })}</p>{/if}
              {#if !up.books.length}<p class="warnbox">{t('No books, chapters or verses were found. The file may not be a Bible, or its layout is unusual.')}</p>{/if}
              {#if up.spot.length}
                <div class="scrollx" style="border:1px solid var(--line3);border-radius:8px"><table class="t spot"><tbody>
                  {#each up.spot as s}<tr><th scope="row" style="font-size:13px;text-transform:none;letter-spacing:0;color:var(--ink);vertical-align:top">{`${s.bookName} ${s.chapter}:${s.verse}`}</th>
                    <td style="font-family:var(--serif);font-size:17px;line-height:1.45">{s.text}</td>
                    <td style="text-align:right">{#if up.format === 'pdf' || !up.format}<button type="button" class="small" style="color:var(--accent);border:0;background:none" onclick={() => openEdit(s.book, s.bookName, s.chapter)}>{t('Fix split')}</button>{/if}</td></tr>{/each}
                </tbody></table></div>
              {/if}
            {/if}
            <div class="row" style="gap:16px">
              <label class="field" style="flex:0 1 220px">{t('Who can see it')}<select class="input" bind:value={visibility}><option value="private">{t('Only me')}</option>
                {#if session.user?.role === 'admin' || session.status}<option value="server">{t('Everyone on this server')}</option>{/if}</select></label>
              <label class="check" style="flex:1 1 260px"><input type="checkbox" bind:checked={rights}>{t('I hold the rights to this text (needed for AI rewrite, AI voice and locking it to groups that can be bought)')}</label>
            </div>
            <div class="row" style="justify-content:flex-end;gap:10px">
              <button type="button" class="btn2" style="margin-right:auto" onclick={recheck} disabled={busy}>{t('Check again')}</button>
              {#if (up.format === 'pdf' || !up.format) && up.kind !== 'document' && up.books.length}<button type="button" class="btn2" onclick={() => { browse = true; browseBook = up.books[0].id; browseCh = 1; }}>{t('Browse all books')}</button>{/if}
              {#if up.books.length}<a class="btn2" href="/read?t={encodeURIComponent(id)}">{t('Preview first pages')}</a>{/if}
              <button type="button" class="btn" onclick={save} disabled={busy || !up.books.length}>{up.status === 'ready' ? t('Save') : t('Add to my library')}</button>
            </div>
          {/if}
        {/if}
      </section>
        <aside class="side">
          {@render dropzone(false)}
          <div class="sec-h"><h2 class="h2s">{t('Files you can add')}</h2></div>
          {@render formats(false)}
        </aside>
      </div>
    {/if}
  </main>
</div>

{#if edit}
  <Dialog title={t('Fix {ref}', { ref: `${edit.bookName} ${edit.chapter}` })} wide onClose={() => (edit = null)}>
    <p class="note">{t('One verse per line, starting with its number. Lines without a number are added to the verse above.')}</p>
    <textarea class="input" style="min-height:50vh" bind:value={edit.raw}></textarea>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" onclick={saveEdit}>{t('Save chapter')}</button></div>
  </Dialog>
{/if}
{#if browse && up}
  <Dialog title={t('Browse all books')} onClose={() => (browse = false)}>
    <div class="grid" style="--min:160px;align-items:end">
      <label class="field">{t('Book')}<select class="input" bind:value={browseBook}>{#each up.books as b}<option value={b.id}>{b.name} ({b.chapters})</option>{/each}</select></label>
      <label class="field">{t('Chapter')}<input class="input" type="number" min="1" bind:value={browseCh}></label>
    </div>
    <button type="button" class="btn" onclick={() => { const b = up.books.find((x) => x.id === browseBook); browse = false; openEdit(browseBook, b?.name || browseBook, +browseCh || 1); }}>{t('Open chapter')}</button>
  </Dialog>
{/if}

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; border: 2px dashed var(--line); border-radius: 18px; cursor: pointer; text-align: center; background: var(--paper); transition: border-color .15s, background .15s; }
  .drop.big { min-height: clamp(260px, 46vh, 520px); gap: 12px; }
  .drop:hover, .drop:focus-within, .drop.over { border-color: var(--accent); background: var(--accent-soft); }
  .drop strong { font-size: 17px; } .drop.big strong { font-size: 22px; letter-spacing: -.01em; }
  .drop .note { max-width: 420px; }
  .dicon { width: 56px; height: 56px; border-radius: 50%; background: var(--fill); color: var(--accent); display: flex; align-items: center; justify-content: center; }
  .drop:not(.big) .dicon { width: 44px; height: 44px; }
  .choose { margin-top: 4px; }
  .drop:not(.big) .choose { min-height: 40px; padding: 8px 18px; font-size: 14px; }
  .fsec { display: flex; flex-direction: column; gap: 14px; }
  .fmts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .fmts.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
  .fmts li { display: flex; flex-direction: column; gap: 6px; padding: 16px; border-radius: 16px; background: var(--paper); box-shadow: var(--shadow); }
  .fmts strong { font-size: 15px; }
  .fmts .ext { align-self: flex-start; font: 600 11px var(--sans); padding: 4px 8px; border-radius: 6px; background: var(--fill); color: var(--muted); letter-spacing: .02em; }
  .fmts .note { font-size: 13px; line-height: 1.5; }
  .two { display: grid; grid-template-columns: minmax(0, 1fr) clamp(280px, 26vw, 340px); gap: 24px; align-items: start; }
  @media (max-width: 1099px) { .two { grid-template-columns: minmax(0, 1fr); } }
  .side { display: flex; flex-direction: column; gap: 14px; }
  .h2s { font-size: 17px !important; }
  .main { min-width: 0; display: flex; flex-direction: column; gap: 18px; padding: 24px; }
  .head { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; }
  .fields { flex: 1 1 280px; display: flex; flex-direction: column; gap: 12px; }
  /* on a narrow screen the reference sits above its verse, so the verse gets the whole width */
  @media (max-width: 600px) {
    .spot :global(tr) { display: grid; grid-template-columns: 1fr auto; }
    .spot :global(th) { grid-column: 1 / -1; padding-bottom: 0; }
  }
  .isbn { display: flex; flex-direction: column; gap: 4px; }
  .isbn-row { display: flex; gap: 8px; }
  .isbn-row .input { flex: 1 1 auto; min-width: 0; }
  .isbn-row .btn2 { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; }
  .isbn-info { margin: 0; }
  .isbn-info a { color: var(--accent); }
  .badges { display: flex; gap: 8px; flex-wrap: wrap; }
  .h2 { margin: 0 0 8px; font-size: 17px; font-weight: 600; }
  .tree { list-style: none; margin: 0; padding: 0; border-radius: 14px; background: var(--bg); overflow: auto; max-height: min(52vh, 520px); }
  .tree li { display: flex; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line3); font-size: 14px; }
  .tree li:last-child { border-bottom: 0; }
  .tree .tt { flex: 1; } .tree .tt.top { font-weight: 600; }
  .tree .meta { font-size: 12px; color: var(--muted2); white-space: nowrap; }
</style>
