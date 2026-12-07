<script>
  import { onDestroy } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import { get } from '../lib/api.js';
  import { t } from '../lib/i18n.js';

  let {
    tr, book, bookName, chapter, verses = [], options, source = $bindable(), startVerse = 1, autoTurn = $bindable(true), speed = $bindable(1),
    variant = 'bar', onVerse, onChapterEnd, onVoiceClick, onClose, autostart = false,
  } = $props();

  let audio;
  let playing = $state(false);
  let preparing = $state(false);
  let queueAhead = $state(0);
  let error = $state('');
  let verseIdx = $state(0);
  let cur = $state(0); let dur = $state(0);
  const isRec = $derived(source?.type === 'recording');
  const recording = $derived(isRec ? options?.recordings.find((r) => r.id === source.id) : null);
  const voice = $derived(!isRec ? options?.voices.find((v) => v.id === source?.id) : null);
  const label = $derived(isRec ? `${recording?.kind === 'human' ? t('Human voice') : t('Recorded audio')} · ${recording?.name || ''}` : `${t('AI voice')} · Kokoro · ${voice?.label || ''}`);
  const currentVerse = $derived(verses[verseIdx]?.verse);

  const urlFor = (v) => `/api/audio/verse/${encodeURIComponent(tr.id)}/${encodeURIComponent(source.id)}/${book}/${chapter}/${v}`;
  const prefetched = new Map();
  function prefetch(i) {
    const v = verses[i]; if (!v || prefetched.has(v.verse)) return;
    const p = fetch(urlFor(v.verse)).then(async (r) => { if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || `Error ${r.status}`), { status: r.status }); return URL.createObjectURL(await r.blob()); });
    p.catch(() => {});
    prefetched.set(v.verse, p);
  }

  let pollQ;
  let carryOn = false; // the chapter ended: start the next chapter when it arrives
  async function playVerse(i) {
    if (!verses[i]) { playing = false; onVerse?.(null); carryOn = !!onChapterEnd?.(); return; }
    verseIdx = i; onVerse?.(verses[i].verse); error = '';
    prefetch(i);
    preparing = true;
    clearInterval(pollQ);
    pollQ = setInterval(async () => { try { const q = await get('/api/audio/queue'); queueAhead = q.waiting + Math.max(0, q.active - 1); } catch {} }, 1500);
    try {
      const url = await prefetched.get(verses[i].verse);
      prefetch(i + 1); prefetch(i + 2);
      preparing = false; clearInterval(pollQ);
      if (!playing) return;
      audio.src = url; audio.playbackRate = speed;
      await audio.play();
    } catch (e) {
      preparing = false; clearInterval(pollQ); playing = false;
      prefetched.delete(verses[i].verse);
      error = e.message;
    }
  }

  async function play() {
    playing = true; error = '';
    if (isRec) {
      const src = `/api/audio/recording/${source.id}/${book}/${chapter}`;
      if (!audio.src.endsWith(src)) { preparing = true; audio.src = src; }
      audio.playbackRate = speed;
      try { await audio.play(); } catch (e) { error = t('The recording could not be played.'); playing = false; }
      preparing = false;
    } else {
      if (audio.src && audio.paused && audio.currentTime > 0 && !audio.ended) { audio.play(); return; }
      const i = Math.max(0, verses.findIndex((v) => v.verse >= startVerse));
      playVerse(i);
    }
  }
  function pause() { playing = false; audio?.pause(); }
  function toggle() { playing ? pause() : play(); }
  function step(d) {
    if (isRec) { audio.currentTime = Math.max(0, audio.currentTime + d * 15); return; }
    const i = Math.min(verses.length - 1, Math.max(0, verseIdx + d));
    audio.pause(); playing = true; playVerse(i);
  }
  function ended() {
    if (isRec) { playing = false; if (autoTurn) carryOn = !!onChapterEnd?.(true); return; }
    if (playing) playVerse(verseIdx + 1);
  }
  function seek(e) {
    if (isRec) { audio.currentTime = +e.target.value; return; }
    audio.pause(); playing = true; playVerse(+e.target.value);
  }
  $effect(() => { if (audio) audio.playbackRate = speed; });

  // restart when chapter or source changes
  let key = '';
  $effect(() => {
    const k = `${tr?.id}|${book}|${chapter}|${source?.type}|${source?.id}`;
    if (k !== key) {
      const wasPlaying = playing || carryOn || (key === '' && autostart);
      carryOn = false;
      key = k; prefetched.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {})); prefetched.clear();
      if (audio) { audio.pause(); audio.removeAttribute('src'); }
      verseIdx = 0; cur = 0; dur = 0; playing = false;
      if (wasPlaying && source) queueMicrotask(() => play());
    }
  });
  onDestroy(() => { clearInterval(pollQ); audio?.pause(); onVerse?.(null); });
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
</script>

<audio bind:this={audio} onended={ended} ontimeupdate={() => { cur = audio.currentTime; dur = audio.duration || 0; }} onwaiting={() => isRec && (preparing = true)} onplaying={() => (preparing = false)} preload="none"></audio>

{#if variant === 'bar'}
  <section class="playerbar" aria-label={t('Read aloud')}>
    <div class="info">
      {#if preparing && !isRec}
        <span class="row" role="status" style="gap:8px;flex-wrap:nowrap"><span class="spin"><Icon name="spinner" size={18} color="var(--accent)" stroke={2.2} /></span><strong>{t('Preparing audio…')}</strong></span>
        <span class="small-t">{queueAhead ? t('{n} ahead of you in the queue', { n: queueAhead }) : label}</span>
      {:else}
        <span class="row" style="gap:8px"><strong>{bookName} {chapter}{!isRec && currentVerse ? ` · ${t('verse')} ${currentVerse}` : ''}</strong><span class="badge {isRec ? 'b-pd' : 'b-cc'}">{isRec ? (recording?.kind === 'human' ? t('Human voice') : t('Recorded audio')) : t('AI voice')}</span></span>
        <span class="small-t">{label}</span>
      {/if}
    </div>
    <div class="ctl">
      <button type="button" class="rb" aria-label={isRec ? t('Back 15 seconds') : t('Previous verse')} onclick={() => step(-1)}><Icon name="skipback" /></button>
      <button type="button" class="pp" aria-label={playing ? t('Pause') : t('Play')} onclick={toggle}><Icon name={playing ? 'pause' : 'play'} size={24} stroke={2.4} /></button>
      <button type="button" class="rb" aria-label={isRec ? t('Forward 15 seconds') : t('Next verse')} onclick={() => step(1)}><Icon name="skipfwd" /></button>
    </div>
    <div class="pos">
      {#if isRec}
        <span>{fmt(cur)}</span><input type="range" aria-label={t('Position in chapter')} min="0" max={dur || 1} step="1" value={cur} oninput={seek}><span>{fmt(dur)}</span>
      {:else}
        <span>{currentVerse || 1}</span><input type="range" aria-label={t('Position in chapter')} min="0" max={Math.max(0, verses.length - 1)} value={verseIdx} onchange={seek}><span>{verses.length}</span>
      {/if}
    </div>
    <div class="row" style="gap:8px">
      <label><span class="sr">{t('Speed')}</span><select class="input sel" bind:value={speed}>{#each [0.75, 1, 1.25, 1.5] as s}<option value={s}>{s.toFixed(s % 1 ? 2 : 1)}×</option>{/each}</select></label>
      <button type="button" class="btn2 solid" style="padding:0 14px" onclick={onVoiceClick}><Icon name="mic" size={18} />{t('Voice')}</button>
      <label class="check" style="font-size:13px"><input type="checkbox" bind:checked={autoTurn}>{t('Turn pages automatically')}</label>
      {#if onClose}<button type="button" class="rb" aria-label={t('Close player')} onclick={() => { pause(); onClose(); }}><Icon name="close" /></button>{/if}
    </div>
    {#if error}<p class="error" role="alert" style="flex-basis:100%;margin:0">{error}</p>{/if}
  </section>
{:else}
  <section class="mini" aria-label={t('Read aloud')}>
    <div class="mbar" aria-hidden="true"><span style="width:{isRec ? (dur ? (cur / dur) * 100 : 0) : verses.length ? ((verseIdx + 1) / verses.length) * 100 : 0}%"></span></div>
    <div class="row" style="gap:8px;flex-wrap:nowrap">
      {#if preparing && !isRec}
        <span role="status" class="row" style="flex:1;min-width:0;gap:10px;flex-wrap:nowrap"><span class="spin"><Icon name="spinner" size={22} color="var(--accent)" stroke={2.2} /></span>
          <span><strong style="display:block;font-size:14px">{t('Preparing audio…')}</strong><span class="small-t">{bookName} {chapter}{queueAhead ? ` · ${t('{n} ahead of you in the queue', { n: queueAhead })}` : ''}</span></span></span>
      {:else}
        <button type="button" class="minfo" onclick={onVoiceClick}><strong>{bookName} {chapter}{!isRec && currentVerse ? ` · ${t('verse')} ${currentVerse}` : ''}</strong><span class="small-t">{label}</span></button>
      {/if}
      <button type="button" class="rb" aria-label={t('Previous verse')} onclick={() => step(-1)}><Icon name="skipback" /></button>
      <button type="button" class="pp sm" class:wait={preparing} aria-label={playing ? (preparing ? t('Play (waiting)') : t('Pause')) : t('Play')} onclick={toggle}><Icon name={playing && !preparing ? 'pause' : 'play'} size={22} stroke={2.4} /></button>
      <button type="button" class="rb" aria-label={t('Next verse')} onclick={() => step(1)}><Icon name="skipfwd" /></button>
      {#if onClose}<button type="button" class="rb" aria-label={t('Close player')} onclick={() => { pause(); onClose(); }}><Icon name="close" size={18} /></button>{/if}
    </div>
    {#if error}<p class="error" role="alert" style="margin:0;font-size:13px">{error}</p>{/if}
  </section>
{/if}

<style>
  .playerbar { background: var(--paper); border-top: 1px solid var(--line2); padding: 12px var(--pad); display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  .info { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .info strong { font-size: 15px; }
  .small-t { font-size: 12px; color: var(--muted); }
  .playerbar .small-t { font-size: 13px; }
  .ctl { display: flex; align-items: center; gap: 6px; }
  .rb { width: 44px; height: 44px; border-radius: 50%; border: 0; background: none; color: var(--ink); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .pp { width: 54px; height: 54px; border-radius: 50%; border: 0; background: var(--accent); color: #fff; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .pp.sm { width: 48px; height: 48px; } .pp.wait { background: #B9AC98; }
  .pos { flex: 2 1 260px; display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted); }
  .pos input { flex: 1; accent-color: var(--accent); min-height: 32px; }
  .sel { min-height: 44px; padding: 8px 10px; width: auto; }
  .mini { background: var(--paper); border-radius: 14px; box-shadow: 0 10px 28px rgba(0,0,0,.35); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .mbar { height: 3px; border-radius: 99px; background: var(--line3); } .mbar span { display: block; height: 3px; border-radius: 99px; background: var(--accent); }
  .minfo { flex: 1; min-width: 0; text-align: left; background: none; border: 0; padding: 0; color: var(--ink); cursor: pointer; display: flex; flex-direction: column; }
  .minfo strong { font-size: 14px; } .minfo .small-t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
