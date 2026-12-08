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
  // the book the reader is in starts open; after that only the reader opens and closes books
  let openBook = $state(bookId);
  const titleOf = (b, c) => { let best = null; for (const e of toc) if (e.book === b && e.chapter <= c) best = e; return best?.title; };
  const markLabel = (m) => (isDoc ? `${titleOf(m.book_id, m.chapter) || t('Section {n}', { n: m.chapter })}` : `${nameOf(m.book_id)} ${m.chapter}:${m.verse}`);

  let list;
  // when the contents open, the place being read is in view; after that the list stays where the reader puts it
  $effect(() => { if (list) tick().then(() => list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' })); });
  /** open or close a book's chapters, keeping the tapped book where it is on the screen */
  async function toggle(b) {
    const row = list.querySelector(`[data-b="${b.id}"]`); const before = row?.getBoundingClientRect().top;
    openBook = openBook === b.id ? null : b.id;
    await tick();
    const after = list.querySelector(`[data-b="${b.id}"]`)?.getBoundingClientRect().top;
    if (before != null && after != null) list.scrollTop += after - before;
  }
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
          <a href="#{b.id}.1" class="top" data-b={b.id} aria-current={b.id === bookId} aria-expanded={openBook === b.id}
            onclick={(ev) => { ev.preventDefault(); if (b.chapters > 1) toggle(b); else onPick?.(b.id, 1); }}>{b.name}</a>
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
  .toc { position: fixed; z-index: 70; top: 0; bottom: 0; left: 0; width: min(360px, 88vw); background: var(--paper); box-shadow: 8px 0 30px rgba(0,0,0,.2);
    padding: calc(14px + env(safe-area-inset-top)) 12px 14px; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; overflow: hidden; animation: tin .18s ease-out; }
  @keyframes tin { from { transform: translateX(-24px); opacity: 0; } }
  .toc-dim { position: fixed; inset: 0; z-index: 69; background: rgba(0,0,0,.3); }
  .toc-head { display: flex; align-items: center; justify-content: space-between; padding: 0 0 4px 10px; }
  .toc-head h2 { margin: 0; font: 700 22px var(--sans); letter-spacing: -.01em; text-transform: none; color: var(--ink); }
  h2 { margin: 14px 10px 4px; font: 600 12px var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--muted2); }
  .toc-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
  .toc-list a { display: block; padding: 10px 10px; border-radius: 10px; text-decoration: none; font-size: 15px; color: var(--ink); line-height: 1.35; }
  .toc-list a.top { font-weight: 500; }
  .toc-list a:hover { background: var(--bg); }
  .toc-list a[aria-current='true'] { font-weight: 600; color: var(--accent); background: var(--accent-soft); }
  .chs { list-style: none; margin: 4px 0 10px; padding: 0 4px 0 10px; display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 6px; }
  .chs a { text-align: center; padding: 10px 0; font-weight: 500; background: var(--bg); }
  .marks { list-style: none; margin: 0; padding: 0 10px; font-size: 14px; display: flex; flex-direction: column; gap: 8px; max-height: 30%; overflow-y: auto; flex: 0 0 auto; }
  .marks a { color: var(--accent); text-decoration: none; }
</style>
