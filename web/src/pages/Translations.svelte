<script>
  import { onMount, onDestroy } from 'svelte';
  import { route } from '../lib/router.svelte.js';
  import Topbar from '../components/Topbar.svelte';
  import Icon from '../lib/Icon.svelte';
  import LicenseBadges from '../components/LicenseBadges.svelte';
  import Dialog from '../components/Dialog.svelte';
  import { get, post, del } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t, langName } from '../lib/i18n.js';

  let list = $state([]); let catalogue = $state(null); let error = $state('');
  let q = $state('');
  let src = $state({ downloaded: true, api: true, uploads: true, available: false });
  let langs = $state(new Set());
  let showAdd = $state(false); let addQ = $state(''); let addLang = $state('');
  const admin = $derived(session.user?.role === 'admin');
  let timer;

  async function load() {
    try {
      list = await get('/api/translations');
      if (admin && (src.available || showAdd) && !catalogue) catalogue = await get('/api/admin/catalogue');
    } catch (e) { error = e.message; }
  }
  // a new device (or none downloaded yet): open the list of Bibles to download right away
  onMount(async () => { await load(); if (admin && (route.query.get('first') || !list.length)) { showAdd = true; if (!catalogue) catalogue = await get('/api/admin/catalogue'); } });
  onMount(() => { timer = setInterval(() => { if (list.some((x) => ['downloading', 'processing'].includes(x.status))) load(); }, 3000); });
  onDestroy(() => clearInterval(timer));

  const languages = $derived([...new Map(list.map((x) => [x.language, langName(x.language, x.languageName)])).entries()].sort((a, b) => a[1].localeCompare(b[1])));
  $effect(() => { if (!langs.size && languages.length) langs = new Set(languages.map((l) => l[0])); });

  const rows = $derived.by(() => {
    const s = q.trim().toLowerCase();
    const match = (x) => !s || `${x.name} ${x.shortName} ${x.languageName}`.toLowerCase().includes(s);
    const out = list.filter((x) => match(x) && langs.has(x.language) && (
      (x.source === 'helloao' && src.downloaded) || (x.source === 'apibible' && src.api) || (x.source === 'upload' && src.uploads)));
    if (admin && src.available && catalogue) {
      const have = new Set(list.map((x) => x.id));
      for (const c of catalogue) if (!have.has(c.id) && match(c) && langs.has(c.language)) out.push({ ...c, source: 'helloao', status: 'available', rules: { aiRewrite: c.license.derivatives }, readable: false, lockedTo: [] });
    }
    return out.slice(0, 300);
  });

  async function download(c) { try { await post('/api/admin/translations', { sourceId: c.sourceId }); setTimeout(load, 500); } catch (e) { error = e.message; } }
  async function remove(x) {
    if (!confirm(t('Remove {name} from this server? Bookmarks in it stay saved.', { name: x.name }))) return;
    try { await (x.source === 'upload' ? del(`/api/uploads/${x.id}`) : del(`/api/admin/translations/${x.id}`)); load(); } catch (e) { error = e.message; }
  }
  function meta(x) {
    const bits = [x.shortName, langName(x.language, x.languageName)];
    if (x.source === 'apibible') bits.push(t('via API.Bible'));
    else if (x.source === 'upload') { bits.push(t('Uploaded PDF')); if (x.visibility === 'private') bits.push(t('Only you can see it')); }
    else if (x.coverage) bits.push(t(x.coverage));
    if (x.lockedTo?.length) bits.push(t('Locked to the {group} group', { group: x.lockedTo.map((g) => g.name).join(', ') }));
    if (x.status === 'downloading') bits.push(t('Downloading…'));
    if (x.status === 'available') bits.push(t('Available to download'));
    if (x.status === 'processing') bits.push(t('Reading the PDF…'));
    if (x.status === 'review') bits.push(t('Waiting for your check'));
    if (x.status === 'error') bits.push(`${t('Error')}: ${x.error}`);
    return bits.filter(Boolean).join(' · ');
  }
  const addList = $derived.by(() => {
    if (!catalogue) return [];
    const s = addQ.trim().toLowerCase();
    return catalogue.filter((c) => !c.installed && (!addLang || c.language === addLang) && (!s || `${c.name} ${c.shortName} ${c.languageName}`.toLowerCase().includes(s))).slice(0, 100);
  });
  const addLangs = $derived(catalogue ? [...new Map(catalogue.map((c) => [c.language, langName(c.language, c.languageName)])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : []);
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <div class="row" style="align-items:flex-end;gap:14px">
      <div style="flex:1 1 300px"><h1 class="title">{t('Bibles')}</h1><p class="sub">{session.status?.app ? t('Everything you can read on this device, with its licence.') : t('Everything you can read on this server, with its licence.')}</p></div>
      {#if session.user?.effective?.features?.pdfUpload && !session.user?.isChild}<a class="btn2" href="/upload">{t('Add a book')}</a>{/if}
      {#if admin}<button type="button" class="btn" onclick={async () => { showAdd = true; if (!catalogue) catalogue = await get('/api/admin/catalogue'); }}>{t('Get more Bibles')}</button>{/if}
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="filters" aria-label={t('Filters')}>
      <label class="search"><span class="sr">{t('Search')}</span><Icon name="search" size={18} /><input type="search" bind:value={q} placeholder={t('Name or language')}></label>
      <div class="chips" role="group" aria-label={t('Source')}>
        <button type="button" aria-pressed={src.downloaded} onclick={() => (src.downloaded = !src.downloaded)}>{t('Downloaded')}</button>
        <button type="button" aria-pressed={src.api} onclick={() => (src.api = !src.api)}>{t('From API services')}</button>
        <button type="button" aria-pressed={src.uploads} onclick={() => (src.uploads = !src.uploads)}>{t('My uploads')}</button>
        {#if admin}<button type="button" aria-pressed={src.available} onclick={() => { src.available = !src.available; load(); }}>{t('Available to download')}</button>{/if}
        {#if languages.length > 1}<span class="sep" aria-hidden="true"></span>
          {#each languages as [code, name]}<button type="button" aria-pressed={langs.has(code)} onclick={() => { const s = new Set(langs); s.has(code) ? s.delete(code) : s.add(code); langs = s; }}>{name}</button>{/each}{/if}
      </div>
    </div>
    <div>
      <ul class="list">
        {#if !rows.length}<li class="empty">{list.length ? t('Nothing matches these filters.') : t('No translations yet.')}</li>{/if}
        {#each rows as x (x.id)}
          <li>
            <div class="nm"><div class="n">{x.name}</div><div class="m">{meta(x)}</div></div>
            <div class="bd">
              {#if x.lockedTo?.length && !x.readable}<span class="badge b-key">{t('{group} only', { group: x.lockedTo[0].name })}</span><span class="badge b-grey">{t('Locked')}</span>
              {:else}<LicenseBadges tr={x} />{#if x.source === 'upload' && x.aiCheck}<span class="badge {x.aiCheck === 'bible' ? 'b-pd' : 'b-nd'}">{x.aiCheck === 'bible' ? t('AI check: Bible') : x.aiCheck === 'bible_related' ? t('Bible-related, not a Bible') : t('Not a Bible, or unclear')}</span>{/if}{/if}
            </div>
            <div class="act">
              {#if x.status === 'available'}<button type="button" class="btn2" onclick={() => download(x)}>{t('Download')}</button>
              {:else if x.lockedTo?.length && !x.readable}<a class="btn2" href={x.lockedTo[0].accessLink || '#'} target={x.lockedTo[0].accessLink ? '_blank' : undefined} rel="noopener">{t('How to get access')}</a>
              {:else if x.status === 'ready'}<a class="btn2" href={`/read?t=${encodeURIComponent(x.id)}`} onclick={(e) => { e.preventDefault(); navigate(`/read?t=${encodeURIComponent(x.id)}`); }}>{t('Open')}</a>
              {:else if x.status === 'review' || x.status === 'processing'}<a class="btn2" href={`/upload/${x.id}`}>{t('Check')}</a>{/if}
              {#if x.source === 'upload' && x.status === 'ready' && (admin || x.ownerId === session.user?.id)}<a class="btn2" href={`/upload/${x.id}`}>{t('Details')}</a>{/if}
              {#if (admin && x.source !== 'upload' && x.status !== 'available') || (x.source === 'upload' && (admin || x.ownerId === session.user?.id))}
                <button type="button" class="small" onclick={() => remove(x)}>{t('Remove')}</button>{/if}
            </div>
          </li>
        {/each}
      </ul>
    </div>
  </main>
</div>

{#if showAdd}
  <Dialog title={t('Get more Bibles')} wide onClose={() => { showAdd = false; load(); }}>
    <p class="note">{session.status?.app ? t('Only translations whose licence is clear are listed. They are downloaded to this device.') : t('Only translations whose licence is clear are listed. They are downloaded to your server.')}</p>
    <div class="row"><input class="input" type="search" style="flex:1 1 200px" bind:value={addQ} placeholder={t('Search by name or language')} aria-label={t('Search')}>
      <select class="input" style="width:auto" bind:value={addLang} aria-label={t('Language')}><option value="">{t('All languages')}</option>{#each addLangs as [c, n]}<option value={c}>{n}</option>{/each}</select></div>
    {#if !catalogue}<p class="note">{t('Loading…')}</p>{/if}
    <ul class="list" style="max-height:50vh;overflow:auto">
      {#each addList as c (c.sourceId)}
        <li><div class="nm"><div class="n">{c.name}</div><div class="m">{c.shortName} · {langName(c.language, c.languageName)}{c.books < 66 ? ` · ${t('{n} books', { n: c.books })}` : ''}</div></div>
          <div class="bd"><span class="badge {c.license.publicDomain ? 'b-pd' : c.license.derivatives ? 'b-cc' : 'b-nd'}">{t(c.license.label)}</span></div>
          <div class="act"><button type="button" class="btn2" onclick={async () => { await download(c); c.installed = true; }}>{t('Download')}</button></div></li>
      {/each}
    </ul>
  </Dialog>
{/if}

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .filters { display: flex; flex-direction: column; gap: 12px; }
  .search { position: relative; display: block; max-width: 420px; }
  .search :global(svg) { position: absolute; left: 12px; top: 11px; color: var(--muted2); pointer-events: none; }
  .search input { width: 100%; height: 40px; border: 0; border-radius: 12px; background: var(--fill); padding: 0 12px 0 38px; font: 400 15px var(--sans); color: var(--ink); }
  .chips { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .chips button { height: 36px; padding: 0 14px; border-radius: 18px; border: 0; background: var(--fill); color: var(--muted); font: 500 14px var(--sans); cursor: pointer; white-space: nowrap; }
  .chips button[aria-pressed='true'] { background: var(--ink); color: var(--bg); }
  .sep { width: 1px; height: 22px; background: var(--line); margin: 0 4px; }
  .list { list-style: none; margin: 0; padding: 0; }
  .list li { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 14px 18px; }
  .list li.empty { color: var(--muted2); font-size: 14px; }
  .nm { flex: 1 1 260px; min-width: 0; } .n { font-weight: 600; font-size: 15px; } .m { font-size: 13px; color: var(--muted2); margin-top: 2px; }
  .bd { flex: 1 1 260px; display: flex; gap: 6px; flex-wrap: wrap; }
  .act { display: flex; gap: 8px; align-items: center; }
  .act :global(.btn), .act :global(.btn2) { padding: 8px 18px; min-height: 40px; font-size: 14px; }
</style>
