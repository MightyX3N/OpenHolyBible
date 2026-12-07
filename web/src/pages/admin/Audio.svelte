<script>
  import { onMount, onDestroy } from 'svelte';
  import AdminShell from '../../components/AdminShell.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import Dialog from '../../components/Dialog.svelte';
  import { api, get, post, put, del } from '../../lib/api.js';
  import { t, langName } from '../../lib/i18n.js';

  let d = $state(null); let error = $state(''); let ok = $state('');
  let cfg = $state(null);
  let translations = $state([]);
  let job = $state({ translationId: '', voice: '', scope: 'bible', books: [], keep: true });
  let estimate = $state(null);
  let pickBooks = $state(false); let bookList = $state([]);
  let customDlg = $state(null);
  let timer;

  async function load(first = false) {
    try {
      d = await get('/api/admin/audio');
      if (first || !cfg) cfg = { ...d.config, maxGb: d.config.maxGb ?? d.suggestedMaxGb ?? 10 };
      if (first) {
        translations = (await get('/api/translations')).filter((x) => x.status === 'ready' && x.rules?.aiVoice);
        const tr = translations.find((x) => d.voices.some((v) => v.lang === iso2(x.language)));
        if (tr) { job.translationId = tr.id; job.voice = d.voices.find((v) => v.lang === iso2(tr.language))?.id || ''; }
      }
    } catch (e) { error = e.message; }
  }
  onMount(() => { load(true); timer = setInterval(() => load(), 4000); });
  onDestroy(() => clearInterval(timer));
  const flash = (m) => { ok = m; setTimeout(() => (ok = ''), 2500); };
  const ISO = { eng: 'en', spa: 'es', fra: 'fr', hin: 'hi', ita: 'it', jpn: 'ja', por: 'pt', cmn: 'zh', zho: 'zh' };
  const iso2 = (l) => ISO[l] || l;
  const gb = (b) => (b < 1e8 ? mb(b) : `${(b / 1e9).toFixed(b < 1e9 ? 2 : 1)} GB`);
  const mb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e7 ? `${Math.round(b / 1e6)} MB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 0 ? `${Math.max(1, Math.round(b / 1e3))} KB` : '0 KB');

  async function saveCfg(patch) { try { await put('/api/admin/audio', patch); flash(t('Saved')); load(); } catch (e) { error = e.message; } }
  async function testVoice() {
    error = '';
    try { const r = await api('/api/admin/audio/test', { method: 'POST', body: {}, raw: true }); const a = new Audio(URL.createObjectURL(await r.blob())); a.play(); flash(t('Playing a test sentence.')); }
    catch (e) { error = t('The voice engine did not answer. Check the address.'); }
  }
  const jobVoices = $derived(d && job.translationId ? d.voices.filter((v) => v.lang === iso2(translations.find((x) => x.id === job.translationId)?.language)) : []);
  async function est() {
    if (!job.translationId) return;
    estimate = await post('/api/admin/audio/estimate', { translationId: job.translationId, scope: scopeObj() });
  }
  const scopeObj = () => (job.scope === 'books' ? { type: 'books', books: job.books } : { type: job.scope });
  $effect(() => { job.translationId; job.scope; job.books.length; est(); });
  async function start() {
    error = '';
    if (job.keep && cfg.maxGb && estimate && d.cache.kept + estimate.estBytes > cfg.maxGb * 1e9 && !confirm(t('Audio kept always would be bigger than your storage limit. Start anyway?'))) return;
    try { await post('/api/admin/audio/jobs', { translationId: job.translationId, voice: job.voice, scope: scopeObj(), keep: job.keep }); flash(t('Started. It runs in the background.')); load(); } catch (e) { error = e.message; }
  }
  async function jobAction(j, action) { await put(`/api/admin/audio/jobs/${j.id}`, { action }); load(); }
  async function openBooks() { const r = await get(`/api/translations/${encodeURIComponent(job.translationId)}/books`); bookList = r.books; pickBooks = true; }
  function timeLeft(j) {
    const ms = j.current?.msPerVerse; if (!ms || !j.total) return '';
    const m = Math.round(((j.total - j.done) * ms) / 60000);
    return m < 60 ? t('about {n} min left', { n: m }) : t('about {h} h {m} min left', { h: Math.floor(m / 60), m: m % 60 });
  }
  async function uploadCustom(e) {
    e.preventDefault(); error = '';
    const fd = new FormData(e.target);
    try { const r = await api('/api/admin/recordings/custom', { method: 'POST', body: fd }); customDlg = null; flash(t('{n} chapters saved.', { n: r.saved }) + (r.skipped.length ? ` ${t('Skipped (no chapter number in the name): {f}', { f: r.skipped.join(', ') })}` : '')); load(); }
    catch (err) { error = err.message; }
  }
  const allTranslations = $state([]);
  onMount(async () => { try { allTranslations.push(...(await get('/api/translations')).filter((x) => x.status === 'ready' && x.source !== 'apibible')); } catch {} });
</script>

<AdminShell active="audio">
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
  {#if d && cfg}
    <section class="card"><div class="head"><h2>{t('Human recordings')}</h2><span class="badge b-pd">{t('Used first when available')}</span></div>
      <ul class="rl">
        {#each d.recordings as r}
          <li><div style="flex:1 1 240px"><div style="font-weight:600;font-size:15px">{r.translation.name}{r.translation.shortName ? ` (${r.translation.shortName})` : ''}</div>
            <div class="note">{r.kind === 'human' ? t('Narrated by {name}', { name: r.name }) : t(r.name)} · {r.installed ? (r.chapters ? t('{n} chapters saved ({size})', { n: r.chapters, size: mb(r.bytes) }) : t('Streams from OpenBible.com and is saved when played')) : t('Add this translation first')}</div>
            {#if r.download?.running}<div class="bar" style="margin-top:6px"><span style="width:{(r.download.done / r.download.total) * 100}%;background:var(--ok-strong)"></span></div>{/if}</div>
            <span class="row" style="gap:6px"><span class="badge b-pd">{r.custom ? t('Your recording') : t('Public domain')}</span><span class="badge {r.kind === 'human' ? 'b-pd' : 'b-grey'}">{r.kind === 'human' ? t('Human voice') : t('Recorded audio')}</span></span>
            {#if r.installed && !r.custom && !r.download?.running && r.chapters < 1189}<button type="button" class="small" onclick={async () => { await post(`/api/admin/recordings/${r.id}/download`); load(); }}>{t('Download all')}</button>{/if}
            {#if r.chapters || r.custom}<button type="button" class="small" onclick={async () => { if (confirm(t('Delete the saved files of this recording?'))) { await del(`/api/admin/recordings/${r.id}`); load(); } }}>{t('Remove')}</button>{/if}</li>
        {/each}
      </ul>
      <div class="row"><button type="button" class="btn2" onclick={() => (customDlg = {})}>{t('Upload your own recordings')}</button><span class="note">{t('MP3 files per chapter, named by chapter number (1.mp3, 2.mp3 …).')}</span></div>
    </section>

    <section class="card"><h2>{t('AI voice')}</h2>
      <div class="grid" style="align-items:end">
        <label class="field">{t('Voice engine')}<select class="input" bind:value={cfg.engine} onchange={() => saveCfg({ engine: cfg.engine })}><option value="kokoro">{t('Kokoro (Apache 2.0)')}</option><option value="off">{t('Off')}</option></select></label>
        {#if cfg.engine !== 'off'}
          <label class="field">{t('Engine address')}<input class="input" bind:value={cfg.url} onchange={() => saveCfg({ url: cfg.url })}></label>
          <button type="button" class="btn2" onclick={testVoice}>{t('Test voice')}</button>
        {/if}
      </div>
      {#if cfg.engine !== 'off'}
        {#if d.engineError}<p class="error">{t('The voice engine did not answer: {e}', { e: d.engineError })}</p>{/if}
        <div class="grid" style="--min:220px;align-items:end">
          <label class="field">{t('Max voice jobs at once')}<input class="input" type="number" min="1" max="32" bind:value={cfg.maxJobs} onchange={() => saveCfg({ maxJobs: +cfg.maxJobs })}>
            <span class="hint">{t('Server reports {n} CPU threads · suggested {s}', { n: d.config.cpuThreads, s: d.config.suggestedJobs })}</span></label>
          <p class="note" style="color:var(--muted)">{t('Extra requests wait in a short queue. If many people ask for the same verse at once, it is made once and shared.')}</p>
        </div>
        <div class="scrollx"><table class="t"><thead><tr><th scope="col">{t('Language')}</th><th scope="col">{t('Voices')}</th><th scope="col">{t('Licence')}</th><th scope="col">{t('Status')}</th></tr></thead><tbody>
          {#each [...new Set([...Object.keys(d.languages), ...d.installedLangs.map(iso2)])] as lang}
            <tr><td>{langName(lang)}</td><td>{d.languages[lang] ? `Kokoro · ${t('{n} voices', { n: d.languages[lang].length })}` : t('No voice with a clear licence yet')}</td>
              <td>{#if d.languages[lang]}<span class="badge b-pd">Apache 2.0</span>{:else}–{/if}</td>
              <td>{#if d.languages[lang]}<span class="badge b-pd">{t('On')}</span>{:else}<span class="badge b-nd">{t('No AI voice')}</span>{/if}</td></tr>
          {/each}
        </tbody></table></div>
        <p class="note" style="color:var(--warn2)">{t('Languages without a good voice with a clear licence get no AI voice, never a robotic one. The AI voice is never used on API translations (API.Bible terms) or on translations whose licence forbids changes.')}</p>
      {/if}
    </section>

    <section class="card"><h2>{t('Saved AI audio')}</h2>
      <Toggle bind:checked={cfg.cacheEnabled} label={t('Save generated audio')} desc={t('Each verse is made once, saved compressed, and reused for everyone.')} onchange={() => saveCfg({ cacheEnabled: cfg.cacheEnabled })} />
      <div style="display:flex;flex-direction:column;gap:6px">
        <div class="row" style="justify-content:space-between;font-size:14px"><span>{@html t('<strong>{used}</strong> used of {max} GB · <strong>{kept}</strong> kept always', { used: gb(d.cache.total), max: cfg.maxGb, kept: gb(d.cache.kept) })}</span>
          {#if d.cache.freeBytes != null}<span class="note">{t('Server reports {n} free on this disk', { n: gb(d.cache.freeBytes) })}</span>{/if}</div>
        <div class="bar" aria-hidden="true"><span style="width:{Math.min(100, (d.cache.kept / (cfg.maxGb * 1e9)) * 100)}%;background:var(--warn)"></span><span style="width:{Math.min(100, ((d.cache.total - d.cache.kept) / (cfg.maxGb * 1e9)) * 100)}%;background:var(--accent)"></span></div>
        <div class="row" style="gap:14px;font-size:12px;color:var(--muted)"><span class="row" style="gap:6px"><span class="sw" style="background:var(--warn)"></span>{t('Kept always (never auto-deleted)')}</span><span class="row" style="gap:6px"><span class="sw" style="background:var(--accent)"></span>{t('Saved from listening')}</span></div>
      </div>
      <div class="grid">
        <label class="field">{t('Max storage for saved audio')}<span class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="number" min="1" bind:value={cfg.maxGb} onchange={() => saveCfg({ maxGb: +cfg.maxGb })}><span style="font-weight:400">GB</span></span>
          {#if d.suggestedMaxGb}<span class="hint">{t('Suggested from free space: {n} GB', { n: d.suggestedMaxGb })}</span>{/if}</label>
        <label class="field">{t('Delete audio not played for')}<select class="input" value={String(cfg.deleteAfterDays ?? 'never')} onchange={(e) => { const v = e.target.value === 'never' ? null : +e.target.value; cfg.deleteAfterDays = v; saveCfg({ deleteAfterDays: v }); }}>
          <option value="30">{t('{n} days', { n: 30 })}</option><option value="60">{t('{n} days', { n: 60 })}</option><option value="90">{t('{n} days', { n: 90 })}</option><option value="never">{t('Never (only when full)')}</option></select></label>
      </div>
      <p class="note" style="color:var(--muted)">{t('When the limit is reached, the audio listened to least recently is deleted first, so popular chapters stay ready. Audio marked “Keep always” is never deleted automatically.')}</p>
      <div class="row"><button type="button" class="btn2" onclick={async () => { if (confirm(t('Delete all saved AI audio that is not kept always?'))) { await post('/api/admin/audio/clear'); load(); } }}>{t('Clear saved audio')}</button></div>
    </section>

    {#if cfg.engine !== 'off'}
      <section class="card"><h2>{t('Pre-generate audio')}</h2>
        {#if !translations.length}<p class="note">{t('No installed translation has both a licence that allows an AI voice and a language with a voice.')}</p>{:else}
          <div class="grid" style="--min:180px;align-items:end">
            <label class="field">{t('Translation')}<select class="input" bind:value={job.translationId} onchange={() => (job.voice = jobVoices[0]?.id || '')}>{#each translations as x}<option value={x.id}>{x.name}{x.shortName && x.shortName !== x.name ? ` (${x.shortName})` : ''}</option>{/each}</select></label>
            <label class="field">{t('Voice')}<select class="input" bind:value={job.voice}>{#each jobVoices as v}<option value={v.id}>Kokoro · {v.label}</option>{/each}</select></label>
            <label class="field">{t('What to make')}<select class="input" bind:value={job.scope} onchange={() => job.scope === 'books' && openBooks()}>
              <option value="bible">{t('Entire Bible')}</option><option value="ot">{t('Old Testament')}</option><option value="nt">{t('New Testament')}</option><option value="books">{t('Pick books…')}{job.books.length ? ` (${job.books.length})` : ''}</option></select></label>
          </div>
          <label class="check" style="font-weight:500;color:var(--ink)"><input type="checkbox" bind:checked={job.keep}>{t('Keep always (never delete automatically)')}</label>
          {#if estimate}<p class="notice" role="note" style="margin:0;font-size:13px">{t('Estimated size about {s} ({v} verses). It runs in the background and pauses while people are listening. The time left is worked out from this server\'s real speed once it starts.', { s: mb(estimate.estBytes), v: estimate.verses.toLocaleString() })}</p>{/if}
          <button type="button" class="btn" style="align-self:flex-start" onclick={start} disabled={!job.voice || (job.scope === 'books' && !job.books.length)}>{t('Start pre-generating')}</button>
        {/if}
        {#if d.jobs.length}
          <h3 class="h3">{t('Jobs')}</h3>
          <ul class="jobs">
            {#each d.jobs as j (j.id)}
              <li><div class="row" style="gap:10px"><strong style="font-size:14px">{j.short_name} · {j.scope.type === 'bible' ? t('Entire Bible') : j.scope.type === 'ot' ? t('Old Testament') : j.scope.type === 'nt' ? t('New Testament') : t('{n} books', { n: j.scope.books?.length || 0 })} · {j.voice}</strong>
                {#if j.keep}<span class="badge b-nd">{t('Keep always')}</span>{/if}
                <span class="badge {j.status === 'running' ? 'b-pd' : 'b-grey'}">{t({ queued: 'Waiting', running: 'Running', paused: 'Paused', done: 'Done', cancelled: 'Cancelled', error: 'Error' }[j.status] || j.status)}</span>
                <span style="margin-left:auto" class="row">
                  {#if j.status === 'running'}<button type="button" class="small" onclick={() => jobAction(j, 'pause')}>{t('Pause')}</button>{/if}
                  {#if j.status === 'paused'}<button type="button" class="small" onclick={() => jobAction(j, 'resume')}>{t('Resume')}</button>{/if}
                  {#if ['running', 'paused', 'queued'].includes(j.status)}<button type="button" class="small" onclick={() => jobAction(j, 'cancel')}>{t('Cancel')}</button>{/if}
                  {#if j.status === 'done' && j.keep}<button type="button" class="small" onclick={() => jobAction(j, 'stopKeeping')}>{t('Stop keeping')}</button>{/if}
                  {#if ['done', 'cancelled', 'error'].includes(j.status)}<button type="button" class="small" onclick={() => jobAction(j, 'remove')}>{t('Remove from list')}</button>{/if}
                </span></div>
                {#if ['running', 'paused'].includes(j.status)}
                  <div class="bar" style="height:6px"><span style="width:{j.total ? (j.done / j.total) * 100 : 0}%;background:var(--ok-strong)"></span></div>
                  <span class="note" style="color:var(--muted)">{j.current?.label || t('Starting…')} · {j.total ? Math.round((j.done / j.total) * 100) : 0}%{timeLeft(j) ? ` · ${timeLeft(j)}` : ''}{d.queue.waiting ? ` · ${t('paused while people listen')}` : ''}</span>
                {/if}
                {#if j.error}<span class="note" style="color:var(--accent)">{j.error}</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  {/if}
</AdminShell>

{#if pickBooks}
  <Dialog title={t('Pick books')} wide onClose={() => (pickBooks = false)}>
    <div class="grid" style="--min:150px;gap:4px">{#each bookList as b}<label class="check"><input type="checkbox" checked={job.books.includes(b.id)} onchange={(e) => (job.books = e.target.checked ? [...job.books, b.id] : job.books.filter((x) => x !== b.id))}>{b.name}</label>{/each}</div>
    <button type="button" class="btn" onclick={() => (pickBooks = false)}>{t('Done')}</button>
  </Dialog>
{/if}
{#if customDlg}
  <Dialog title={t('Upload your own recordings')} onClose={() => (customDlg = null)}>
    <form onsubmit={uploadCustom} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('Translation')}<select class="input" name="translationId" required>{#each allTranslations as x}<option value={x.id}>{x.name}{x.shortName && x.shortName !== x.name ? ` (${x.shortName})` : ''}</option>{/each}</select></label>
      <label class="field">{t('Narrator or recording name')}<input class="input" name="name" required maxlength="60"></label>
      <label class="field">{t('Book')}<select class="input" name="book">{#each ['GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL','MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV'] as b}<option>{b}</option>{/each}</select></label>
      <label class="field">{t('MP3 files')}<input class="input" type="file" name="files" accept="audio/mpeg,.mp3" multiple required></label>
      <p class="note">{t('You confirm you have the right to use these recordings.')}</p>
      <button class="btn">{t('Upload')}</button>
    </form>
  </Dialog>
{/if}

<style>
  .rl, .jobs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .rl li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid var(--line3); }
  .jobs { gap: 10px; } .jobs li { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line3); }
  .sw { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
</style>
