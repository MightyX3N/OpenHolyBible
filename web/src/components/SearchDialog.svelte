<script>
  import Dialog from './Dialog.svelte';
  import { get } from '../lib/api.js';
  import { t } from '../lib/i18n.js';
  let { tr, onPick, onClose } = $props();
  let q = $state(''); let res = $state(null); let error = $state(''); let timer;
  function run() { clearTimeout(timer); timer = setTimeout(async () => { if (q.trim().length < 2) { res = null; return; } try { res = await get(`/api/translations/${encodeURIComponent(tr.id)}/search?q=${encodeURIComponent(q.trim())}`); error = ''; } catch (e) { error = e.message; } }, 250); }
</script>
<Dialog title={t('Search')} {onClose} wide>
  <label><span class="sr">{t('Search in {tr}', { tr: tr.shortName })}</span><input class="input" type="search" bind:value={q} oninput={run} placeholder={t('Search in {tr}', { tr: tr.shortName })}></label>
  {#if error}<p class="error">{error}</p>{/if}
  {#if res}
    {#if !res.length}<p class="note">{t('Nothing found.')}</p>{/if}
    <ul class="r">{#each res as r}<li><button type="button" onclick={() => onPick(r)}><strong>{r.bookName} {r.chapter}:{r.verse}</strong><span>{r.text}</span></button></li>{/each}</ul>
  {/if}
</Dialog>
<style>
  .r { list-style: none; margin: 0; padding: 0; } .r li { border-bottom: 1px solid var(--line3); }
  .r button { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; background: none; border: 0; padding: 10px 4px; min-height: 44px; color: var(--ink); cursor: pointer; }
  .r strong { color: var(--accent); font-size: 14px; } .r span { font-family: var(--serif); font-size: 16px; }
</style>
