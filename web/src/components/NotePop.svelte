<script>
  // A footnote: a small bubble next to the mark on wide screens, a sheet from the bottom on phones.
  // References in the note ("Isaiah 7:14") can be tapped to go there.
  import { onMount } from 'svelte';
  import { noteParts, runText } from '$shared/content.js';
  import { t } from '../lib/i18n.js';

  let { note, x = 0, y = 0, bottom = 0, onGo, onClose } = $props();

  const text = $derived((note?.c || []).map(runText).join(''));
  const parts = $derived(noteParts(text));
  let box = $state(null);
  let pos = $state({ left: 0, top: 0, below: false });
  let sheet = $state(false);
  let startY = 0;
  const openedAt = Date.now(); // the tap that opened the note also sends a click: don't let it close the note again

  function place() {
    sheet = window.innerWidth < 640;
    if (sheet || !box) return;
    const w = box.offsetWidth; const h = box.offsetHeight; const m = 10;
    const left = Math.max(m, Math.min(window.innerWidth - w - m, x - w / 2));
    const below = y - h - 12 < m;
    pos = { left, top: below ? bottom + 10 : y - h - 10, below };
  }
  onMount(() => {
    requestAnimationFrame(place);
    const key = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', key); window.addEventListener('resize', place);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('resize', place); };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="np-back" onclick={() => { if (Date.now() - openedAt > 450) onClose?.(); }}></div>
<div class="np" class:sheet bind:this={box} role="dialog" aria-label={t('Footnote {m}', { m: note.m })}
  ontouchstart={(e) => (startY = e.touches[0].clientY)} ontouchend={(e) => { if (sheet && e.changedTouches[0].clientY - startY > 50) onClose?.(); }} style={sheet ? '' : `left:${pos.left}px;top:${pos.top}px`}>
  {#if sheet}<span class="np-grab" aria-hidden="true"></span>{/if}
  <div class="np-head"><strong>{t('Footnote {m}', { m: note.m })}</strong>
    <button class="np-x" aria-label={t('Close')} onclick={() => onClose?.()}>×</button></div>
  <p class="np-text">{#each parts as p}{#if p.book}<button class="np-ref" onclick={() => onGo?.(p)}>{p.text}</button>{:else}{p.text}{/if}{/each}</p>
</div>

<style>
  .np-back { position: fixed; inset: 0; z-index: 60; }
  .np { position: fixed; z-index: 61; width: min(360px, calc(100vw - 20px)); background: var(--field); color: var(--ink); border: 1.5px solid var(--line); border-radius: 10px; box-shadow: 0 12px 28px rgba(0,0,0,.22); padding: 12px 14px; font: 14px/1.5 var(--sans); }
  .np.sheet { left: 0; right: 0; bottom: 0; top: auto; width: auto; background: var(--paper); border: 0; border-radius: 16px 16px 0 0; box-shadow: 0 -10px 30px rgba(0,0,0,.3); padding: 10px 20px calc(26px + env(safe-area-inset-bottom)); max-height: 60vh; overflow: auto; font-size: 15px; }
  .np-grab { display: block; width: 40px; height: 5px; border-radius: 99px; background: var(--line); margin: 0 auto 12px; }
  .np-head { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--accent); }
  .np.sheet .np-head { font-size: 13px; }
  .np-x { margin-left: auto; background: none; border: 0; color: var(--muted2); font-size: 20px; line-height: 1; cursor: pointer; padding: 0 4px; min-width: 32px; min-height: 32px; }
  .np-text { margin: 4px 0 0; }
  .np.sheet .np-text { margin-top: 6px; }
  .np-ref { background: none; border: 0; padding: 0; font: inherit; color: var(--accent); text-decoration: underline; cursor: pointer; }
</style>
