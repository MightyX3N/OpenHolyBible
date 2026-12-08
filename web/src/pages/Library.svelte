<script>
  // The library: every Bible and book on shelves, with covers, search and filters. Tap a cover to read.
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Cover from '../components/Cover.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let items = $state([]); let loading = $state(true); let error = $state('');
  let q = $state(''); let lang = $state(''); let show = $state('all'); // all | bibles | books | mine | kids
  let winW = $state(typeof innerWidth === 'number' ? innerWidth : 1200);
  const phone = $derived(winW < 640);

  onMount(async () => {
    try { items = await get('/api/library'); } catch (e) { error = e.message; }
    loading = false;
  });

  const langName = (c) => { try { return new Intl.DisplayNames([session.user?.language === 'da' ? 'da' : 'en'], { type: 'language' }).of(c) || c; } catch { return c; } };
  const languages = $derived([...new Set(items.map((x) => x.language).filter(Boolean))].map((c) => [c, items.find((x) => x.language === c)?.languageName || langName(c)]).sort((a, b) => a[1].localeCompare(b[1])));
  const matches = (x) => {
    if (lang && x.language !== lang) return false;
    if (show === 'bibles' && x.shelf !== 'bibles') return false;
    if (show === 'books' && x.shelf !== 'books') return false;
    if (show === 'mine' && !x.mine) return false;
    if (show === 'kids' && !x.kids) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [x.name, x.shortName, x.author, x.languageName, langName(x.language)].some((v) => v && String(v).toLowerCase().includes(s));
  };
  const shown = $derived(items.filter(matches));
  const reading = $derived(shown.filter((x) => x.place).sort((a, b) => b.place.at - a.place.at));
  const bibles = $derived(shown.filter((x) => x.shelf === 'bibles'));
  const books = $derived(shown.filter((x) => x.shelf === 'books'));
  const chips = $derived([
    ['all', t('All')], ['bibles', t('Bibles')], ['books', t('Books')],
    ...(items.some((x) => x.mine) ? [['mine', t('My uploads')]] : []),
    ...(items.some((x) => x.kids) ? [['kids', t('Kids')]] : []),
  ]);
  // one shelf at a time when a filter is on or a shelf was opened in full
  const filtered = $derived(!!q.trim() || !!lang || show !== 'all');

  const coverW = $derived(phone ? 104 : 132);
  const coverH = $derived(phone ? 152 : 192);
  // a short name (BSB, KJV) under the title of a Bible; long ones would only repeat the title
  const sub = (x) => (x.kind === 'document' ? x.author || '' : x.shortName && x.shortName.length <= 14 && x.shortName !== x.name ? x.shortName : '');
  const meta = (x) => (x.kind === 'document' ? x.author || t('Book') : `${x.shortName && x.shortName !== x.name ? `${x.shortName} · ` : ''}${x.languageName || langName(x.language)}`);
  const placeText = (x) => (x.kind === 'document' ? x.place.title || t('Section {n}', { n: x.place.chapter }) : `${x.place.bookName} ${x.place.chapter}`);
  const kindText = (x) => (x.kind === 'document' ? (x.cover ? t('cover from the file') : t('Book')) : t('Bible'));
  const open = (x) => navigate(`/read?t=${encodeURIComponent(x.id)}${x.place ? `&b=${encodeURIComponent(x.place.book)}&c=${x.place.chapter}&v=${x.place.verse}` : ''}`);
</script>

<svelte:window bind:innerWidth={winW} />

{#snippet shelf(title, list, more, moreAction, cont)}
  <section class="shelf" aria-label={title}>
    <div class="sh-head"><h2>{title}</h2>{#if more}<button type="button" class="more" onclick={moreAction}>{more}</button>{/if}</div>
    <div class="board">
      <ul class:wrap={filtered && !cont}>
        {#each list as x (x.id)}
          <li style="width:{coverW}px">
            <a href="/read?t={encodeURIComponent(x.id)}" onclick={(e) => { e.preventDefault(); open(x); }}>
              <Cover title={x.name} sub={sub(x)} src={x.cover} w={coverW} h={coverH} progress={cont ? x.place.percent : x.place?.percent ?? null} />
              <span class="bt">{x.name}</span>
              <span class="bm">{cont ? (phone ? placeText(x) : `${placeText(x)} · ${kindText(x)}`) : meta(x)}</span>
            </a>
          </li>
        {/each}
      </ul>
      {#if !(filtered && !cont)}<span class="plank" aria-hidden="true"></span>{/if}
    </div>
  </section>
{/snippet}

<div class="app">
  {#if !phone}<Topbar />{/if}
  <main class="lib" class:phone>
    <div class="top">
      {#if phone}
        <h1>{t('Library')}</h1>
        {#if session.user?.effective?.features?.pdfUpload && !session.user?.isChild}<a href="/upload" class="sq" aria-label={t('Add a book')}><Icon name="plus" size={20} /></a>{/if}
        <Topbar compact />
      {:else}
        <div><h1>{t('Library')}</h1><p class="sub">{t('{n} Bibles and books · tap a cover to read', { n: items.length })}</p></div>
        <span class="acts">
          {#if session.user?.effective?.features?.pdfUpload && !session.user?.isChild}<a href="/upload" class="btn2"><Icon name="upload" size={18} />{t('Add a book')}</a>{/if}
          {#if session.user?.role === 'admin'}<a href="/translations" class="btn2"><Icon name="plus" size={18} />{t('Get more Bibles')}</a>{/if}
        </span>
      {/if}
    </div>

    <div class="filters">
      <label class="search"><span class="sr">{t('Search the library')}</span><Icon name="search" size={18} />
        <input type="search" class="input" placeholder={t('Search by title, author or language')} bind:value={q}></label>
      <label><span class="sr">{t('Language')}</span>
        <select class="input" bind:value={lang}><option value="">{t('All languages')}</option>{#each languages as [c, n]}<option value={c}>{n}</option>{/each}</select></label>
      <div role="group" aria-label={t('Show')} class="chips">
        {#each chips as [k, label]}<button type="button" aria-pressed={show === k} onclick={() => (show = k)}>{label}</button>{/each}
      </div>
    </div>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if loading}<p class="note">{t('Loading…')}</p>
    {:else if !shown.length}<p class="note">{items.length ? t('Nothing matches.') : t('No Bibles or books yet.')}</p>
    {:else}
      {#if reading.length && !filtered}{@render shelf(t('Continue reading'), reading.slice(0, 12), null, null, true)}{/if}
      {#if bibles.length && show !== 'books'}{@render shelf(t('Bibles'), filtered ? bibles : bibles.slice(0, 24), !filtered ? (phone ? t('All {n}', { n: bibles.length }) : t('All {n} Bibles', { n: bibles.length })) : null, () => (show = 'bibles'))}{/if}
      {#if books.length && show !== 'bibles'}{@render shelf(t('Books'), filtered ? books : books.slice(0, 24), !filtered ? (phone ? t('All {n}', { n: books.length }) : t('All {n} books', { n: books.length })) : null, () => (show = 'books'))}{/if}
    {/if}
  </main>
</div>

<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; background: var(--bg); }
  .lib { flex: 1; padding: 28px clamp(16px, 4vw, 48px) 40px; box-sizing: border-box; display: flex; flex-direction: column; gap: 26px; min-width: 0; }
  .lib.phone { padding: 20px 16px; gap: 18px; }
  .top { display: flex; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
  .phone .top { align-items: center; gap: 10px; flex-wrap: nowrap; }
  h1 { margin: 0; font-family: var(--serif); font-weight: 500; font-size: 40px; }
  .phone h1 { font-size: 32px; margin-right: auto; }
  .sub { margin: 4px 0 0; font-size: 14px; color: var(--muted2); }
  .acts { margin-left: auto; display: flex; gap: 10px; flex-wrap: wrap; }
  .sq { width: 44px; height: 44px; border-radius: 10px; border: 1.5px solid var(--line); background: var(--field); display: flex; align-items: center; justify-content: center; color: var(--ink); flex: none; }
  .phone .top :global(.me) { margin-left: 0; }
  .filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .search { position: relative; flex: 1 1 260px; display: block; }
  .search :global(svg) { position: absolute; left: 12px; top: 13px; color: var(--muted2); pointer-events: none; }
  .search input { padding-left: 40px; width: 100%; }
  .filters select { width: auto; }
  .chips { display: flex; gap: 8px; flex-wrap: wrap; }
  .phone .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; max-width: 100%; }
  .chips button { font: 500 14px var(--sans); padding: 0 14px; min-height: 40px; border-radius: 99px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); white-space: nowrap; cursor: pointer; }
  .chips button[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: #fff; }
  .shelf { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .sh-head { display: flex; align-items: baseline; gap: 12px; }
  h2 { margin: 0; font-family: var(--serif); font-weight: 500; font-size: 26px; }
  .phone h2 { font-size: 22px; }
  .more { margin-left: auto; font-size: 14px; background: none; border: 0; color: var(--accent); text-decoration: underline; cursor: pointer; padding: 6px 0; min-height: 32px; }
  .board { position: relative; padding-bottom: 18px; }
  .board ul { list-style: none; margin: 0; padding: 0 4px 6px; display: flex; gap: 26px; overflow-x: auto; scrollbar-width: thin; }
  .phone .board ul { gap: 18px; }
  .board ul.wrap { flex-wrap: wrap; overflow: visible; row-gap: 28px; }
  .board li { flex: none; }
  .board a { display: flex; flex-direction: column; gap: 8px; text-decoration: none; color: var(--ink); }
  .bt { font-size: 14px; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .bm { font-size: 12px; color: var(--muted2); margin-top: -4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .plank { position: absolute; left: -12px; right: -12px; bottom: 0; height: 18px; border-radius: 3px; background: linear-gradient(#8A6646, #5E4330); box-shadow: 0 6px 10px rgba(0,0,0,.25); }
</style>
