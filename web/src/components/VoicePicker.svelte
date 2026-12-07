<script>
  import Dialog from './Dialog.svelte';
  import Icon from '../lib/Icon.svelte';
  import { t } from '../lib/i18n.js';
  let { tr, options, source, preferHuman = true, onPick, onClose } = $props();
  let pick = $state(source ? `${source.type}:${source.id}` : '');
  let human = $state(preferHuman);
  let sample = null;
  async function playSample(v) {
    sample?.pause();
    sample = new Audio(`/api/audio/verse/${encodeURIComponent(tr.id)}/${encodeURIComponent(v.id)}/JHN/1/1`);
    sample.play().catch(() => {});
  }
</script>
<Dialog title={t('Choose a voice')} {onClose}>
  <p class="note" style="margin-top:-6px;font-size:14px">{t('For {name}', { name: `${tr.name} (${tr.shortName})` })}</p>
  {#if options.recordings.length}
    <h3 class="h3">{t('Human recording')}</h3>
    {#each options.recordings as r}
      <label class="vopt" class:sel={pick === `recording:${r.id}`}>
        <input type="radio" name="voice" value={`recording:${r.id}`} bind:group={pick}>
        <span style="flex:1;min-width:0"><span class="row" style="gap:8px"><strong>{t(r.name)}</strong><span class="badge b-pd">{t('Public domain')}</span><span class="badge {r.kind === 'human' ? 'b-pd' : 'b-grey'}">{r.kind === 'human' ? t('Human voice') : t('Recorded audio')}</span></span>
          <span class="d">{t('Full Bible · plays by chapter')}</span></span>
      </label>
    {/each}
  {/if}
  <h3 class="h3">{t('AI voices')}</h3>
  {#if !options.aiVoiceAllowed}
    <p class="note">{t("This translation's licence does not allow an AI voice.")}</p>
  {:else if !options.voices.length}
    <p class="note">{t('No AI voice with a clear licence is available for this language yet.')}</p>
  {/if}
  {#each options.voices as v}
    <label class="vopt" class:sel={pick === `ai:${v.id}`}>
      <input type="radio" name="voice" value={`ai:${v.id}`} bind:group={pick}>
      <span style="flex:1;min-width:0"><span class="row" style="gap:8px"><strong>Kokoro · {v.label}</strong><span class="badge b-cc">{t('AI voice')}</span></span><span class="d">{t('Exact verse highlighting')}</span></span>
      <button type="button" class="ps" aria-label={t('Play sample')} onclick={(e) => { e.preventDefault(); playSample(v); }}><Icon name="play" size={18} /></button>
    </label>
  {/each}
  {#if options.recordings.length}<label class="check"><input type="checkbox" bind:checked={human}>{t('Always use a human recording when one exists')}</label>{/if}
  <button type="button" class="btn" disabled={!pick} onclick={() => { sample?.pause(); const [type, ...id] = pick.split(':'); onPick({ type: type === 'recording' ? 'recording' : 'ai', id: id.join(':') }, human); }}>{t('Use this voice')}</button>
</Dialog>
<style>
  .vopt { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1.5px solid var(--line); border-radius: 10px; background: var(--field); cursor: pointer; }
  .vopt.sel { border: 2px solid var(--accent); }
  .vopt input { accent-color: var(--accent); width: 18px; height: 18px; margin: 0; flex: none; }
  .vopt strong { font-size: 15px; } .d { font-size: 13px; color: var(--muted); }
  .ps { width: 44px; height: 44px; border-radius: 50%; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); display: inline-flex; align-items: center; justify-content: center; flex: none; cursor: pointer; }
</style>
