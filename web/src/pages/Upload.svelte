<script>
  import { onMount, onDestroy } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Icon from '../lib/Icon.svelte';
  import { api, get, put, post } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let { id = null } = $props();
  let up = $state(null); let error = $state(''); let busy = $state(false);
  let name = $state(''); let language = $state('eng'); let visibility = $state('private'); let rights = $state(false);
  let fileInput = $state();
  let edit = $state(null); // {book, bookName, chapter, raw}
  let browse = $state(false); let browseBook = $state(''); let browseCh = $state(1);
  let timer;

  async function load() {
    if (!id) return;
    try {
      up = await get(`/api/uploads/${id}`);
      if (!name) { name = up.name; language = up.language; visibility = up.visibility; rights = up.rightsConfirmed; }
      if (up.status === 'processing') timer = setTimeout(load, 1500);
    } catch (e) { error = e.message; }
  }
  onMount(load);
  onDestroy(() => clearTimeout(timer));
  $effect(() => { id; up = null; name = ''; clearTimeout(timer); load(); });

  async function pick() {
    const f = fileInput.files[0]; if (!f) return;
    error = ''; busy = true;
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api('/api/uploads', { method: 'POST', body: fd }); navigate(`/upload/${r.id}`); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
  async function save() {
    busy = true; error = '';
    try { await put(`/api/uploads/${id}`, { name, language, visibility, rightsConfirmed: rights, save: true }); navigate('/translations'); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
  async function recheck() {
    if (up.status === 'ready' && !confirm(t('Split and check this PDF again with the newest version? Changes you made with “Fix split” are replaced.'))) return;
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
  const steps = $derived.by(() => {
    const st = up?.status; const p = up?.progress?.step;
    return [
      { label: t('Choose PDF'), s: id ? 'done' : 'now' },
      { label: t('Read text and OCR'), s: !id ? '' : st === 'processing' && (p === 'reading' || !p) ? 'now' : 'done' },
      { label: t('AI check and verse split'), s: !id ? '' : st === 'review' || st === 'ready' ? 'now' : st === 'processing' && p !== 'reading' ? 'now' : '' },
      { label: t('Save'), s: st === 'ready' ? 'done' : '' },
    ];
  });
  const CHECK = {
    bible: { cls: 'b-pd', label: 'AI check: this is a Bible' },
    bible_related: { cls: 'b-nd', label: 'AI check: Bible-related, not a Bible' },
    not_bible: { cls: 'b-grey', label: 'AI check: not a Bible, or unclear' },
    unclear: { cls: 'b-grey', label: 'AI check: not a Bible, or unclear' },
  };
  const LANGS = [['eng', 'English'], ['dan', 'Dansk'], ['deu', 'Deutsch'], ['nld', 'Nederlands'], ['swe', 'Svenska'], ['nor', 'Norsk'], ['fra', 'Français'], ['spa', 'Español'], ['por', 'Português'], ['ita', 'Italiano'], ['pol', 'Polski']];
  const realProblems = $derived((up?.problems || []).filter((p) => !p.omitted));
  const leftOut = $derived((up?.problems || []).filter((p) => p.omitted));
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <div><h1 class="title">{t('Upload a Bible from a PDF')}</h1><p class="sub">{t('Scanned PDFs are read with OCR. You can check the verse split before saving.')}</p></div>
    <ol class="steps">
      {#each steps as s, i}<li class={s.s}><span class="dot">{#if s.s === 'done'}<Icon name="check" size={14} stroke={3} />{:else}{i + 1}{/if}</span>{s.label}</li>{/each}
    </ol>
    {#if error}<p class="error" role="alert">{error}</p>{/if}

    <div class="row" style="align-items:flex-start;gap:20px">
      <section class="card" style="flex:999 1 560px;min-width:0">
        {#if !id}
          <label class="drop">
            <Icon name="file" size={40} color="var(--accent)" stroke={1.4} />
            <strong>{busy ? t('Uploading…') : t('Choose a PDF file')}</strong>
            <span class="note">{t('Max {n} MB for you.', { n: session.user?.effective?.limits?.uploadMb === null || session.user?.role === 'admin' ? '2000' : session.user?.effective?.limits?.uploadMb })}</span>
            <input type="file" accept="application/pdf,.pdf" bind:this={fileInput} onchange={pick} class="sr">
          </label>
        {:else if !up}
          <p class="note">{t('Loading…')}</p>
        {:else}
          <div class="row" style="gap:12px">
            <Icon name="file" size={34} color="var(--accent)" stroke={1.5} />
            <div style="flex:1 1 200px"><div style="font-weight:600">{up.name}.pdf</div>
              <div class="note">{#if up.status === 'processing'}{up.progress?.step === 'waiting' ? t('Waiting to be checked again with the newest version…') : up.progress?.step === 'reading' ? t('Reading page {a} of {b}…', { a: up.progress.page || 0, b: up.progress.pages || '?' }) : up.progress?.step === 'checking' ? t('The AI is checking the file…') : t('Splitting into books and verses…')}
                {:else}{up.progress?.ocrPages ? t('Text layer found · OCR used on {n} scanned pages', { n: up.progress.ocrPages }) : t('Text read from the PDF')} · {up.coverage}{/if}</div></div>
            {#if up.aiCheck}<span class="badge {CHECK[up.aiCheck].cls}">{t(CHECK[up.aiCheck].label)}</span>{/if}
          </div>
          {#if up.status === 'error'}<p class="error">{up.error}</p><div class="row"><button type="button" class="btn2" onclick={recheck} disabled={busy}>{t('Check again')}</button></div>{/if}
          {#if up.aiCheck && up.aiCheck !== 'bible'}
            <div class="warnbox" role="alert"><strong>{up.aiCheck === 'bible_related' ? t('This looks Bible-related, but not like an actual Bible.') : t('The AI could not match this to a Bible.')}</strong> {up.aiCheckNote} {t('It may still be something the AI does not understand, so you decide. If you keep it, it is marked with a warning.')}</div>
          {/if}
          {#if up.status === 'review' || up.status === 'ready'}
            <div class="grid" style="--min:180px">
              <label class="field">{t('Name')}<input class="input" bind:value={name} maxlength="80"></label>
              <label class="field">{t('Language')}<select class="input" bind:value={language}>{#each LANGS as [c, n]}<option value={c}>{n}</option>{/each}</select></label>
              <label class="field">{t('Who can see it')}<select class="input" bind:value={visibility}><option value="private">{t('Only me')}</option>
                {#if session.user?.role === 'admin' || session.status}<option value="server">{t('Everyone on this server')}</option>{/if}</select></label>
            </div>
            <label class="check"><input type="checkbox" bind:checked={rights}>{t('I hold the rights to this text (needed for AI rewrite, AI voice and locking it to groups that can be bought)')}</label>
            {#if up.kind === 'document'}
              <h2 style="margin:4px 0 0;font-size:15px">{t('How it will read')}</h2>
              <p class="note">{t('This is not laid out like a Bible, so all of it is kept as a book in {n} sections. You can read it with page turns and ask the AI helper about it.', { n: up.books[0]?.chapters || 0 })}</p>
            {:else}
            <h2 style="margin:4px 0 0;font-size:15px">{t('Spot check the verse split')}</h2>
            {/if}
            {#if realProblems.length}<p class="note" style="color:var(--warn2)">{realProblems.slice(0, 4).map((p) => p.message).join(' · ')}{realProblems.length > 4 ? ` · ${t('{n} more', { n: realProblems.length - 4 })}` : ''}</p>{/if}
            {#if leftOut.length}<p class="note">{t('Not in this translation, like in many modern ones (usually given in a footnote): {list}', { list: leftOut.map((p) => p.message).join(', ') })}</p>{/if}
            {#if !up.books.length}<p class="warnbox">{t('No books, chapters or verses were found. The file may not be a Bible, or its layout is unusual.')}</p>{/if}
            {#if up.spot.length}
              <div class="scrollx" style="border:1px solid var(--line3);border-radius:8px"><table class="t"><tbody>
                {#each up.spot as s}<tr><th scope="row" style="font-size:13px;text-transform:none;letter-spacing:0;color:var(--ink);vertical-align:top">{up.kind === 'document' ? t('Section {n}', { n: s.chapter }) : `${s.bookName} ${s.chapter}:${s.verse}`}</th>
                  <td style="font-family:var(--serif);font-size:17px;line-height:1.45">{s.text}</td>
                  <td style="text-align:right">{#if up.kind !== 'document'}<button type="button" class="small" style="color:var(--accent);border:0;background:none" onclick={() => openEdit(s.book, s.bookName, s.chapter)}>{t('Fix split')}</button>{/if}</td></tr>{/each}
              </tbody></table></div>
            {/if}
            <div class="row" style="justify-content:flex-end">
              <button type="button" class="btn2" style="margin-right:auto" onclick={recheck} disabled={busy}>{t('Check again')}</button>
              {#if up.books.length}<button type="button" class="btn2" onclick={() => { browse = true; browseBook = up.books[0].id; browseCh = 1; }}>{up.kind === 'document' ? t('Browse the text') : t('Browse all books')}</button>{/if}
              <button type="button" class="btn" onclick={save} disabled={busy || !up.books.length}>{t('Save to my library')}</button>
            </div>
          {/if}
        {/if}
      </section>
      <aside class="card" style="flex:1 1 280px;background:var(--paper)">
        <h2>{t('What the AI check can say')}</h2>
        <ul class="res">
          <li class="ok"><Icon name="ok" stroke={2} /><span><strong>{t('This is a Bible')}</strong>{t('Books, chapters and verses match a Bible. Saved without warnings.')}</span></li>
          <li class="wa"><Icon name="warn" stroke={2} /><span><strong>{t('Bible-related, not a Bible')}</strong>{t('A Christian book, commentary, devotional or study notes. You can still save it, marked with a warning.')}</span></li>
          <li class="un"><Icon name="q" stroke={2} /><span><strong>{t('Not a Bible, or unclear')}</strong>{t("The AI couldn't match it to a Bible. It may still be something it doesn't understand, so you decide.")}</span></li>
        </ul>
      </aside>
    </div>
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
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  .steps { list-style: none; margin: 0; padding: 0; display: flex; gap: 22px; flex-wrap: wrap; }
  .steps li { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--muted); }
  .steps .dot { width: 26px; height: 26px; border-radius: 50%; border: 1.5px solid #A79A88; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; }
  .steps li.done .dot { background: var(--ok-strong); border-color: var(--ok-strong); color: #fff; }
  .steps li.now { font-weight: 600; color: var(--ink); } .steps li.now .dot { background: var(--accent); border-color: var(--accent); color: #fff; }
  .drop { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 48px 20px; border: 2px dashed var(--line); border-radius: 12px; cursor: pointer; text-align: center; }
  .drop:hover, .drop:focus-within { border-color: var(--accent); }
  .res { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .res li { display: flex; gap: 10px; padding: 12px 14px; border-radius: 10px; font-size: 13px; line-height: 1.45; }
  .res li :global(svg) { flex: none; margin-top: 1px; }
  .res strong { display: block; font-size: 14px; }
  .ok { background: var(--ok-bg); color: var(--ok); } .wa { background: var(--warn-bg); color: var(--warn); } .un { background: var(--grey-bg); color: var(--ink); }
</style>
