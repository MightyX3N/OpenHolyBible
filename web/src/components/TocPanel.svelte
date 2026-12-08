<script>
  // Contents of the open Bible or book, plus the reader's bookmarks in it.
  // Wide screens: a column beside the book. Phones: a drawer from the side.
  import { tick } from 'svelte';
  import { t } from '../lib/i18n.js';
  import Icon from '../lib/Icon.svelte';

  let { books = [], toc = [], isDoc = false, bookId, chapter, bookmarks = [], nameOf = (x) => x, drawer = false, onPick, onClose } = $props();

  const ord = (b) => books.findIndex((x) => x.id === b);
  const minLevel = $derived(toc.length ? Math.min(...toc.map((e) => e.level || 1)) : 1);
  // the entry the reader is in: the last one at or before the current chapter
  const current = $derived.by(() => {
    let cur = -1; const here = [ord(bookId), chapter];
    toc.forEach((e, i) => { const at = [ord(e.book), e.chapter]; if (at[0] < here[0] || (at[0] === here[0] && at[1] <= here[1])) cur = i; });
    return cur;
  });
  let openBook = $state(null);
  $effect(() => { openBook = bookId; });
  const titleOf = (b, c) => { let best = null; for (const e of toc) if (e.book === b && e.chapter <= c) best = e; return best?.title; };
  const markLabel = (m) => (isDoc ? `${titleOf(m.book_id, m.chapter) || t('Section {n}', { n: m.chapter })}` : `${nameOf(m.book_id)} ${m.chapter}:${m.verse}`);

  let list;
  $effect(() => { current; openBook; tick().then(() => list?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' })); });
</script>

{#if drawer}<div class="toc-dim" role="presentation" onclick={() => onClose?.()}></div>{/if}
<nav class="toc" class:drawer aria-label={t('Contents')}>
  <div class="toc-head"><h2>{t('Contents')}</h2>{#if drawer}<button type="button" class="iconbtn" aria-label={t('Close')} onclick={() => onClose?.()}><Icon name="close" /></button>{/if}</div>
  <ol class="toc-list" bind:this={list}>
    {#if isDoc || (toc.length && books.length <= 1)}
      {#each toc as e, i}
        <li><a href="#{e.book}.{e.chapter}" aria-current={i === current} class:top={(e.level || 1) === minLevel} style="padding-inline-start:{10 + ((e.level || 1) - minLevel) * 16}px"
          onclick={(ev) => { ev.preventDefault(); onPick?.(e.book, e.chapter); }}>{e.title}</a></li>
      {/each}
    {:else}
      {#each books as b}
        <li>
          <a href="#{b.id}.1" class="top" aria-current={b.id === bookId} aria-expanded={openBook === b.id}
            onclick={(ev) => { ev.preventDefault(); if (openBook === b.id && b.chapters > 1) openBook = null; else if (b.chapters > 1) openBook = b.id; else onPick?.(b.id, 1); }}>{b.name}</a>
          {#if openBook === b.id && b.chapters > 1}
            <ol class="chs" aria-label={b.name}>
              {#each Array.from({ length: b.chapters }, (_, i) => i + 1) as c}
                <li><a href="#{b.id}.{c}" aria-current={b.id === bookId && c === chapter} aria-label="{b.name} {c}" onclick={(ev) => { ev.preventDefault(); onPick?.(b.id, c); }}>{c}</a></li>
              {/each}
            </ol>
          {/if}
        </li>
      {/each}
    {/if}
  </ol>
  {#if bookmarks.length}
    <h2>{t('Your bookmarks')}</h2>
    <ul class="marks">
      {#each bookmarks as m}
        <li><a href="#{m.book_id}.{m.chapter}.{m.verse}" onclick={(ev) => { ev.preventDefault(); onPick?.(m.book_id, m.chapter, m.verse); }}>{markLabel(m)}{m.note ? ` — “${m.note}”` : ''}</a></li>
      {/each}
    </ul>
  {/if}
</nav>

<style>
  .toc { flex: 0 0 300px; min-height: 0; background: var(--paper); border-right: 1px solid var(--line2); padding: 16px 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; overflow: hidden; }
  .toc.drawer { position: fixed; z-index: 70; top: 0; bottom: 0; left: 0; width: min(320px, 86vw); box-shadow: 8px 0 30px rgba(0,0,0,.3); padding-top: calc(12px + env(safe-area-inset-top)); }
  .toc-dim { position: fixed; inset: 0; z-index: 69; background: rgba(20,12,8,.45); }
  .toc-head { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0 10px; font: 600 13px var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--muted2); }
  .toc-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
  .toc-list a { display: block; padding: 8px 10px; border-radius: 6px; text-decoration: none; font-size: 14px; color: var(--ink); line-height: 1.35; }
  .toc-list a.top { font-weight: 600; }
  .toc-list a:hover { background: var(--paper2); }
  .toc-list a[aria-current='true'] { font-weight: 600; color: var(--accent); background: var(--paper2); }
  .chs { list-style: none; margin: 2px 0 8px; padding: 0 6px 0 16px; display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); gap: 4px; }
  .chs a { text-align: center; padding: 8px 0; font-weight: 500; border: 1px solid var(--line3); background: var(--field); }
  .marks { list-style: none; margin: 0; padding: 0 10px; font-size: 14px; display: flex; flex-direction: column; gap: 6px; max-height: 30%; overflow-y: auto; flex: 0 0 auto; }
  .marks a { color: var(--accent); }
</style>
