<script>
  // The library: where the app opens. What you are reading first, then the shelves. Tap a cover to read.
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Cover from '../components/Cover.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { navigate, route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let items = $state([]); let loading = $state(true); let error = $state('');
  let q = $state('');
  let winW = $state(typeof innerWidth === 'number' ? innerWidth : 1200);
  const narrow = $derived(winW < 900);

  onMount(async () => {
    try { items = await get('/api/library'); } catch (e) { error = e.message; }
    loading = false;
  });

  const langName = (c) => { try { return new Intl.DisplayNames([session.user?.language === 'da' ? 'da' : 'en'], { type: 'language' }).of(c) || c; } catch { return c; } };
  const shelfKey = $derived(route.query.get('shelf') || '');
  const search = (x) => {
    const s = q.trim().toLowerCase();
    return !s || [x.name, x.shortName, x.author, x.languageName, langName(x.language)].some((v) => v && String(v).toLowerCase().includes(s));
  };
  const reading = $derived(items.filter((x) => x.place).sort((a, b) => b.place.at - a.place.at));
  const SHELVES = $derived([
    { key: 'bibles', title: t('Bibles'), list: items.filter((x) => x.shelf === 'bibles') },
    { key: 'books', title: t('Books'), list: items.filter((x) => x.shelf === 'books') },
    { key: 'kids', title: t('For kids'), list: items.filter((x) => x.kids) },
    { key: 'mine', title: t('Added by you'), list: items.filter((x) => x.mine) },
  ].filter((s) => s.list.length && !(s.key === 'kids' && session.user?.isChild)));
  // one shelf in full, or everything that matches the search
  const full = $derived(q.trim() ? { title: t('Results'), list: items.filter(search) } : shelfKey ? SHELVES.find((s) => s.key === shelfKey) : null);

  // a short name (BSB, KJV) under the title of a Bible; the author for books
  const sub = (x) => (x.kind === 'document' ? x.author || '' : x.shortName && x.shortName.length <= 14 && x.shortName !== x.name ? x.shortName : '');
  const meta = (x) => (x.kind === 'document' ? x.author || t('Book') : x.languageName || langName(x.language));
  const placeText = (x) => (x.kind === 'document' ? x.place.title || t('Section {n}', { n: x.place.chapter }) : `${x.place.bookName} ${x.place.chapter}`);
  const pct = (x) => Math.round(x.place?.percent || 0);
  const href = (x) => `/read?t=${encodeURIComponent(x.id)}`;
  const canAdd = $derived(session.user?.effective?.features?.pdfUpload && !session.user?.isChild);
</script>

<svelte:window bind:innerWidth={winW} />

{#snippet item(x, w, h, showPct)}
  <a class="item" href={href(x)} style="width:{w}px">
    <Cover title={x.name} sub={sub(x)} src={x.cover} {w} {h} />
    <span class="n">{x.name}</span>
    <span class="s">{showPct ? (x.place ? `${pct(x)}%` : t('New')) : meta(x)}</span>
  </a>
{/snippet}

{#snippet hero(x, big)}
  <a class="hero" class:big href={href(x)}>
    <Cover title={x.name} sub={sub(x)} src={x.cover} w={big ? 110 : narrow ? 96 : 84} h={big ? 160 : narrow ? 140 : 122} />
    <span class="info">
      <span>
        <span class="kick">{big || narrow ? t('Continue reading') : t('Reading')}</span>
        <span class="ttl">{x.name}</span>
        <span class="at">{placeText(x)}</span>
      </span>
      <span>
        {#if big}<span class="btn go">{t('Continue')}</span>{/if}
        <span class="pbar"><i style="width:{pct(x)}%"></i></span>
        <span class="pct">{pct(x)}%</span>
      </span>
    </span>
  </a>
{/snippet}

<div class="app"><Topbar />
  <main class="page-main lib">
    <header class="head">
      {#if full && !q.trim()}<a class="back" href="/library"><Icon name="prev" size={18} />{t('Library')}</a>{/if}
      <h1 class="title">{full && !q.trim() ? full.title : t('Library')}</h1>
      <label class="search"><span class="sr">{t('Search the library')}</span><Icon name="search" size={18} />
        <input type="search" placeholder={t('Search title, author or language')} bind:value={q}></label>
    </header>

    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if loading}
      <p class="note">{t('Loading…')}</p>
    {:else if !items.length}
      <div class="empty">
        <Icon name="library" size={40} />
        <h2>{t('No Bibles or books yet')}</h2>
        <p class="note">{t('Get a Bible from the free catalogue, or add your own file.')}</p>
        <div class="row" style="justify-content:center">
          {#if !session.user?.isChild}<a class="btn" href="/translations">{t('Get Bibles')}</a>{/if}
          {#if canAdd}<a class="btn2" href="/upload">{t('Add a book')}</a>{/if}
        </div>
      </div>
    {:else if full}
      {#if !full.list?.length}<p class="note">{t('Nothing matches.')}</p>{/if}
      <div class="wall">{#each full.list || [] as x (x.id)}{@render item(x, narrow ? 104 : 128, narrow ? 152 : 186, false)}{/each}</div>
    {:else}
      {#if reading.length}
        {#if narrow}
          {@render hero(reading[0], false)}
          {#if reading.length > 1}
            <section class="shelf">
              <div class="sec-h"><h2>{t('Recently read')}</h2></div>
              <div class="row1 scroll">{#each reading.slice(1, 12) as x (x.id)}{@render item(x, 104, 152, true)}{/each}</div>
            </section>
          {/if}
        {:else}
          <div class="heros" style="--n:{Math.min(3, reading.length)}">{#each reading.slice(0, 3) as x, i (x.id)}{@render hero(x, i === 0)}{/each}</div>
        {/if}
      {/if}
      {#each SHELVES as s (s.key)}
        <section class="shelf">
          <div class="sec-h"><h2>{s.title}</h2><a href="/library?shelf={s.key}">{narrow ? t('See all') : t('See all {n}', { n: s.list.length })}</a></div>
          <div class="row1" class:scroll={narrow}>{#each s.list.slice(0, 30) as x (x.id)}{@render item(x, narrow ? 104 : 128, narrow ? 152 : 186, false)}{/each}</div>
        </section>
      {/each}
    {/if}
  </main>
</div>

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .lib { gap: 30px; }
  .head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  .head h1 { flex: 1; min-width: 0; }
  .back { display: inline-flex; align-items: center; gap: 4px; flex-basis: 100%; font: 500 15px var(--sans); color: var(--accent); text-decoration: none; margin-bottom: -8px; }
  .search { position: relative; display: block; width: min(360px, 100%); }
  .search :global(svg) { position: absolute; left: 12px; top: 11px; color: var(--muted2); pointer-events: none; }
  .search input { width: 100%; height: 40px; border: 0; border-radius: 12px; background: var(--fill); padding: 0 12px 0 38px; font: 400 15px var(--sans); color: var(--ink); }
  .search input:focus { outline: 2px solid var(--accent); }
  .search input::placeholder { color: var(--muted2); }
  @media (max-width: 899px) { .lib { gap: 24px; } .search { width: 100%; } .head { gap: 12px; } }

  .heros { display: grid; grid-template-columns: 1.4fr repeat(calc(var(--n) - 1), 1fr); gap: 18px; }
  .hero { display: flex; gap: 16px; background: var(--paper); border-radius: 18px; padding: 16px; box-shadow: var(--shadow); text-decoration: none; color: var(--ink); min-width: 0; }
  .hero:hover { color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.05), 0 12px 30px -12px rgba(0,0,0,.25); }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
  .info > span { display: flex; flex-direction: column; }
  .kick { font: 600 12px var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
  .ttl { font: 600 18px/1.25 var(--sans); margin: 4px 0 2px; letter-spacing: -.01em; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .at { font-size: 14px; color: var(--muted2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .go { align-self: flex-start; min-height: 40px; padding: 8px 18px; margin-bottom: 14px; }
  .pbar { display: block; height: 4px; border-radius: 9px; background: var(--fill); overflow: hidden; }
  .pbar i { display: block; height: 100%; background: var(--accent); border-radius: 9px; }
  .pct { font-size: 12px; color: var(--muted2); margin-top: 6px; }

  .shelf { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  /* one row: as many covers as fit the width, the rest are behind "See all" */
  .row1 { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); grid-template-rows: auto; grid-auto-rows: 0; column-gap: 26px; overflow: hidden; padding: 4px 4px 0; margin: -4px -4px 0; }
  .row1.scroll { display: flex; gap: 14px; overflow-x: auto; scrollbar-width: none; margin: -2px calc(-1 * var(--pad)) -14px; padding: 2px var(--pad) 14px; scroll-snap-type: x proximity; }
  .row1.scroll::-webkit-scrollbar { display: none; }
  .row1.scroll > :global(*) { scroll-snap-align: start; scroll-margin-left: var(--pad); }
  .wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 28px 26px; }
  @media (max-width: 899px) { .wall { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 22px 14px; } }
  .item { display: flex; flex-direction: column; text-decoration: none; color: var(--ink); flex: none; min-width: 0; }
  .item:hover { color: var(--ink); }
  .item:hover :global(.cover) { transform: translateY(-2px); }
  .item :global(.cover) { transition: transform .15s; }
  .n { font: 500 13px/1.3 var(--sans); margin-top: 8px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .s { font-size: 12px; color: var(--muted2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .empty { margin: 8vh auto 0; max-width: 440px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--muted2); }
  .empty h2 { margin: 6px 0 0; color: var(--ink); font-size: 22px; }
</style>
