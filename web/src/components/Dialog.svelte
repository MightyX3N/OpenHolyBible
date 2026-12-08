<script>
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/i18n.js';
  let { title, onClose, children, wide = false } = $props();
  let el;
  onMount(() => { el?.querySelector('input,select,button:not(.x)')?.focus(); });
  function key(e) { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } }
</script>
<div class="dlg-back" role="presentation" onclick={(e) => e.target === e.currentTarget && onClose?.()} onkeydown={key}>
  <div class="dlg" class:wide role="dialog" aria-modal="true" aria-label={title} bind:this={el}>
    <div class="row" style="gap:8px;flex-wrap:nowrap"><h2>{title}</h2><button type="button" class="x" aria-label={t('Close')} onclick={onClose}><Icon name="close" stroke={2} /></button></div>
    {@render children()}
  </div>
</div>
<style>
  .dlg-back { position: fixed; inset: 0; background: rgba(0,0,0,.35); z-index: 100; display: flex; align-items: center; justify-content: center; padding: 16px; }
  .dlg { width: min(560px, 100%); max-height: calc(100dvh - 32px); overflow: auto; background: var(--paper); color: var(--ink); border-radius: 20px; box-shadow: 0 24px 60px rgba(0,0,0,.4); padding: 24px; display: flex; flex-direction: column; gap: 14px; }
  .dlg.wide { width: min(820px, 100%); }
  h2 { margin: 0; font: 600 20px/1.25 var(--sans); letter-spacing: -.01em; }
  @media (max-width: 640px) { .dlg-back { align-items: flex-end; padding: 0; } .dlg { width: 100%; max-height: 88dvh; border-radius: 20px 20px 0 0; padding: 20px 20px calc(20px + env(safe-area-inset-bottom)); } .dlg.wide { width: 100%; } }
  .x { margin-left: auto; width: 44px; height: 44px; border: 0; background: none; color: var(--ink); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
</style>
