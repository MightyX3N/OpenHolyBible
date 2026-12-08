<script>
  // Search inside a Bible or book: words or a phrase, results open the reader at that verse.
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get } from '../lib/api.js';
  import { t } from '../lib/i18n.js';

  let list = $state([]); let tid = $state(''); let q = $state(''); let res = $state(null); let error = $state(''); let busy = $state(false);
  let timer; let seq = 0;
  onMount(async () => {
    try {
      const all = await get('/api/translations');
      list = all.filter((x) => x.status === 'ready' && x.readable && x.source !== 'apibible');
      const last = await get('/api/progress').catch(() => null);
      tid = (list.find((x) => x.id === last?.translationId) || list[0])?.id || '';
    } catch (e) { error = e.message; }
  });
  function run() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const s = q.trim(); const my = ++seq;
      if (s.length < 2 || !tid) { res = null; return; }
      busy = true;
      try { const r = await get(`/api/translations/${encodeURIComponent(tid)}/search?q=${encodeURIComponent(s)}`); if (my === seq) { res = r; error = ''; } }
      catch (e) { if (my === seq) error = e.message; } finally { if (my === seq) busy = false; }
    }, 250);
  }
  $effect(() => { tid; run(); });
  // the words searched for are marked in each result
  function marked(text) {
    const s = q.trim(); const esc = (x) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (!s) return esc(text);
    const i = text.toLowerCase().indexOf(s.toLowerCase());
    return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + s.length))}</mark>${esc(text.slice(i + s.length))}`;
  }
  const tr = $derived(list.find((x) => x.id === tid));
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <h1 class="title">{t('Search')}</h1>
    <label class="big"><span class="sr">{t('Search')}</span><Icon name="search" size={20} />
      <!-- svelte-ignore a11y_autofocus -->
      <input type="search" bind:value={q} oninput={run} autofocus placeholder={tr ? t('Words or a phrase in {tr}', { tr: tr.shortName || tr.name }) : t('Words or a phrase')}></label>
    {#if list.length > 1}
      <div class="chips" role="group" aria-label={t('Search in')}>
        {#each list as x (x.id)}<button type="button" aria-pressed={x.id === tid} onclick={() => (tid = x.id)}>{x.shortName && x.shortName.length <= 16 ? x.shortName : x.name}</button>{/each}
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if !list.length && !error}<p class="note">{t('No Bibles or books to search yet.')}</p>{/if}
    {#if res}
      <p class="note">{busy ? t('Searching…') : res.length >= 60 ? t('The first {n} results', { n: res.length }) : res.length === 1 ? t('1 result') : t('{n} results', { n: res.length })}</p>
      {#if res.length}
        <div class="list">
          {#each res as r}
            <a class="lrow hit" href="/read?t={encodeURIComponent(tid)}&b={r.book}&c={r.chapter}&v={r.verse}">
              <span class="lt"><b>{tr?.kind === 'document' ? r.bookName : `${r.bookName} ${r.chapter}:${r.verse}`}</b><span class="vt">{@html marked(r.text)}</span></span>
              <span class="chev"><Icon name="next" size={18} /></span>
            </a>
          {/each}
        </div>
      {:else}<p class="note">{t('Nothing found.')}</p>{/if}
    {:else if list.length}
      <p class="note">{t('Type at least two letters. Tap a result to open it in the reader.')}</p>
    {/if}
  </main>
</div>

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .big { position: relative; display: block; max-width: 760px; }
  .big :global(svg) { position: absolute; left: 14px; top: 14px; color: var(--muted2); pointer-events: none; }
  .big input { width: 100%; height: 48px; border: 0; border-radius: 14px; background: var(--fill); padding: 0 14px 0 44px; font: 400 17px var(--sans); color: var(--ink); }
  .big input:focus { outline: 2px solid var(--accent); }
  .chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: -8px calc(-1 * var(--pad)) 0; padding: 0 var(--pad); }
  .chips button { flex: none; height: 36px; padding: 0 14px; border-radius: 18px; border: 0; background: var(--fill); color: var(--muted); font: 500 14px var(--sans); cursor: pointer; white-space: nowrap; }
  .chips button[aria-pressed='true'] { background: var(--ink); color: var(--bg); }
  .list { max-width: 900px; }
  .hit { align-items: flex-start; padding: 14px 16px; }
  .hit b { color: var(--accent); font-size: 14px !important; }
  .vt { font-family: var(--serif); font-size: 16px !important; line-height: 1.5; color: var(--ink) !important; margin-top: 2px; }
  .vt :global(mark) { background: var(--hl); color: inherit; border-radius: 2px; }
</style>
