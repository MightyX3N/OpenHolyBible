<script>
  import Dialog from './Dialog.svelte';
  import { t } from '../lib/i18n.js';
  let { books, book, chapter, onPick, onClose } = $props();
  let chosen = $state(books.find((b) => b.id === book) || books[0]);
  let step = $state('books');
</script>
<Dialog title={step === 'books' ? t('Choose a book') : chosen.name} {onClose} wide>
  {#if step === 'books'}
    <div class="g">
      {#each books as b}<button type="button" class="bb" aria-pressed={b.id === book} onclick={() => { chosen = b; if (b.chapters === 1) onPick(b.id, 1); else step = 'chapters'; }}>{b.name}</button>{/each}
    </div>
  {:else}
    <button type="button" class="small" style="align-self:flex-start" onclick={() => (step = 'books')}>‹ {t('All books')}</button>
    <div class="g ch">
      {#each Array.from({ length: chosen.chapters }, (_, i) => i + 1) as c}<button type="button" class="bb" aria-pressed={chosen.id === book && c === chapter} onclick={() => onPick(chosen.id, c)}>{c}</button>{/each}
    </div>
  {/if}
</Dialog>
<style>
  .g { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
  .g.ch { grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); }
  .bb { min-height: 44px; padding: 8px 10px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); font: 500 14px var(--sans); cursor: pointer; text-align: left; }
  .ch .bb { text-align: center; }
  .bb[aria-pressed='true'] { border-color: var(--accent); background: var(--accent); color: #fff; }
</style>
