<script>
  import Icon from '../lib/Icon.svelte';
  import { post, put } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { t, langName } from '../lib/i18n.js';

  /**
   * ai: a $state object owned by the reader page ({result, error, busy, about, askedKey, seq}), so the answer stays
   * when pages turn or the panel is shown in another place. It only changes when a new verse is tapped or a new question is asked.
   */
  let { tr, book, bookName, chapter, chapterTitle = null, from, to, pageFrom, pageTo, selKey = null, ai, mode = 'aside', tab = $bindable('explain'), onClose, onJump, onRewrite, rewriteOn = false, askNow = 0 } = $props();

  let question = $state('');
  const kids = $derived(session.user?.effective?.aiStyle === 'kids');
  // books are pointed to by chapter title and paragraph (¶), Bibles by chapter and verse
  const where = $derived(chapterTitle ? (from ? `${chapterTitle} ¶${from}${to && to !== from ? `–${to}` : ''}` : chapterTitle) : from ? `${bookName} ${chapter}:${from}${to && to !== from ? `–${to}` : ''}` : `${bookName} ${chapter}`);
  const result = $derived(ai.result); const error = $derived(ai.error); const busy = $derived(ai.busy);

  async function ask(q = '') {
    if (!tr) return;
    const my = ++ai.seq;
    const range = { translationId: tr.id, book, chapter, from: from || pageFrom || 1, to: to || from || pageTo || pageFrom || 1 };
    const about = chapterTitle ? `${chapterTitle} ¶${range.from}${range.to !== range.from ? `–${range.to}` : ''}` : `${bookName} ${chapter}:${range.from}${range.to !== range.from ? `–${range.to}` : ''}`;
    ai.busy = true; ai.error = '';
    try {
      const r = await post('/api/ai/explain', { ...range, question: q });
      if (my !== ai.seq) return; // a newer question was asked meanwhile
      ai.result = r; ai.about = q ? `${about} · “${q}”` : about; question = '';
    } catch (e) { if (my === ai.seq) ai.error = e.message; } finally { if (my === ai.seq) ai.busy = false; }
  }
  // The AI only runs when the reader asks: "Explain" on a verse, the button here or a question. Answers asked before are saved.
  let lastAsk = 0;
  $effect(() => { if (askNow && askNow !== lastAsk) { lastAsk = askNow; ai.askedKey = selKey; ask(); } });

  // ---- rewrite ----
  const LANGS = ['en', 'da', 'de', 'nl', 'sv', 'nb', 'fi', 'fr', 'es', 'pt', 'it', 'pl', 'uk', 'ru', 'ar', 'fa', 'hi', 'zh', 'ja', 'ko', 'sw', 'tl'];
  let rwMode = $state('simple');
  let rwLang = $state(session.user?.language === 'da' ? 'da' : 'en');
  let rwShow = $state(session.settings?.rewriteShow || 'side');
  let understood = $state(!!session.settings?.aiRewriteAccepted);
  let rwBusy = $state(false); let rwError = $state('');
  async function turnOn() {
    if (!understood) { rwError = t('Tick “I understand” first.'); return; }
    rwBusy = true; rwError = '';
    try {
      if (!session.settings?.aiRewriteAccepted && !session.user?.isChild) { session.settings = await put('/api/me/settings', { aiRewriteAccepted: true, rewriteShow: rwShow }); }
      const r = await post('/api/ai/rewrite', { translationId: tr.id, book, chapter, from: 1, to: 999, mode: rwMode, language: rwMode === 'translate' ? rwLang : (session.user?.language || 'en') });
      onRewrite?.({ verses: r.verses, label: rwMode === 'translate' ? `${t('AI translation')} · ${langName(rwLang)}` : t('AI · Simpler {lang}', { lang: langName(session.user?.language || 'en') }), show: rwShow });
    } catch (e) { rwError = e.message; } finally { rwBusy = false; }
  }
</script>

<section class="ai {mode}" aria-label={t('AI helper')}>
  {#if mode === 'sheet'}<div class="grab" aria-hidden="true"></div>{/if}
  <div class="row" style="gap:8px;flex-wrap:nowrap">
    <h2>{mode === 'sheet' ? where : t('AI helper')}</h2>
    {#if mode !== 'sheet'}<span class="where">{from ? t('{ref} selected', { ref: where }) : where}</span>{/if}
    {#if onClose}<button type="button" class="x" aria-label={t('Close')} onclick={onClose}><Icon name="close" stroke={2} /></button>{/if}
  </div>
  <div role="tablist" class="tabs" class:pills={mode !== 'aside'}>
    <button role="tab" type="button" aria-selected={tab === 'explain'} onclick={() => (tab = 'explain')}>{t('Explain')}</button>
    <button role="tab" type="button" aria-selected={tab === 'refs'} onclick={() => (tab = 'refs')}>{t('References')}</button>
    {#if !kids}<button role="tab" type="button" aria-selected={tab === 'rewrite'} onclick={() => (tab = 'rewrite')}>{mode === 'aside' ? t('Translate / simplify') : t('Rewrite')}</button>{/if}
  </div>

  <div class="body">
    {#if tab !== 'rewrite'}
      {#if busy}<p class="row note" role="status"><span class="spin"><Icon name="spinner" size={18} color="var(--accent)" stroke={2.2} /></span>{t('Thinking…')}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if result && !busy}
        {#if ai.about}<p class="about">{t('About {ref}', { ref: ai.about })}{#if result.saved}&nbsp;· {t('saved answer')}{/if}</p>{/if}
        {#if result.contextFrom}<p class="note">{t('This translation comes from an API service, so the AI read the same verses in {tr}.', { tr: result.contextFrom })}</p>{/if}
        {#if tab === 'explain'}
          <p class="text">{result.explanation}</p>
          {#if result.references.length}
            <h3 class="h3">{t('Checked references')}</h3>
            {#if mode === 'aside'}
              <ul class="refs">{#each result.references as r}<li><a href="#ref" onclick={(e) => { e.preventDefault(); onJump?.(r); }}>{r.ref}</a><span class="clamp">{r.text}</span></li>{/each}</ul>
            {:else}
              <div class="chips">{#each result.references as r}<a href="#ref" class="chip" onclick={(e) => { e.preventDefault(); onJump?.(r); }}>{r.ref}</a>{/each}</div>
            {/if}
          {/if}
          {#if result.goodToKnow}<h3 class="h3">{t('Good to know')}</h3><p class="text">{result.goodToKnow}</p>{/if}
        {:else}
          {#if !result.references.length}<p class="note">{t('No references could be checked for this passage.')}</p>{/if}
          <ul class="refs big">{#each result.references as r}<li><a href="#ref" onclick={(e) => { e.preventDefault(); onJump?.(r); }}>{r.ref}</a><q>{r.text}</q>{#if r.note}<span>{t('Why it relates (AI):')} {r.note}</span>{/if}</li>{/each}</ul>
        {/if}
      {/if}
      {#if !busy && (!result || (selKey && ai.askedKey !== selKey))}
        <button type="button" class="btn2 exp" onclick={() => { ai.askedKey = selKey; ask(); }}><Icon name="spark" size={18} />{t('Explain {ref}', { ref: where })}</button>
        {#if !result && !error}<p class="note">{t('Tap a verse to choose it, or ask about this page below. The AI only runs when you ask.')}</p>{/if}
      {/if}
    {:else}
      {#if !tr?.rules?.aiRewrite}
        <p class="warnbox">{tr?.source === 'apibible' ? t('Translate and simplify are off for API translations.') : t("This translation's licence does not allow changes, so the AI cannot rewrite it.")}</p>
      {:else}
        <label class="opt" class:sel={rwMode === 'simple'}><input type="radio" bind:group={rwMode} value="simple"><span><strong>{t('Simpler {lang}', { lang: langName(session.user?.language || 'en') })}</strong><span>{t('Same meaning in everyday words.')}</span></span></label>
        <label class="opt" class:sel={rwMode === 'translate'}><input type="radio" bind:group={rwMode} value="translate"><span style="flex:1"><strong>{t('Translate to another language')}</strong>
          <select class="input" aria-label={t('Language')} bind:value={rwLang} style="margin-top:8px" onclick={() => (rwMode = 'translate')}>{#each LANGS as l}<option value={l}>{langName(l)}</option>{/each}</select></span></label>
        <label class="field">{t('Show as')}<select class="input" bind:value={rwShow}><option value="side">{t('Side by side with the original')}</option><option value="replace">{t('Replace the page')}</option></select></label>
        <div class="warnbox" role="alert" style="display:flex;flex-direction:column;gap:10px">
          <p class="row" style="margin:0;gap:8px;font-weight:600;font-size:14px;flex-wrap:nowrap"><Icon name="warn" size={18} stroke={2} />{t('This may not be 100% correct')}</p>
          <p style="margin:0">{t('The AI tries to stay as close as possible to the original, but it can still get things wrong. AI pages are always marked, and the original is one tap away.')}</p>
          <label class="check" style="color:inherit;font-weight:500"><input type="checkbox" bind:checked={understood}>{t('I understand')}</label>
        </div>
        {#if rwError}<p class="error" role="alert">{rwError}</p>{/if}
        {#if rewriteOn}
          <button type="button" class="btn2" onclick={() => onRewrite?.(null)}>{t('Show the original only')}</button>
        {/if}
        <button type="button" class="btn" onclick={turnOn} disabled={rwBusy}>{rwBusy ? t('Working… this can take a minute') : rewriteOn ? t('Make it again') : t('Turn on')}</button>
        <p class="note">{t("Only offered when the translation's licence allows changes. {tr} is {lic}.", { tr: tr.shortName, lic: tr.license?.label ? t(tr.license.label) : t('your upload') })}</p>
      {/if}
    {/if}
  </div>

  {#if tab !== 'rewrite'}
    <form class="askf" onsubmit={(e) => { e.preventDefault(); if (question.trim()) ask(question.trim()); }}>
      <label style="flex:1"><span class="sr">{from ? t('Ask about this verse') : t('Ask about this page')}</span>
        <input class="input" bind:value={question} placeholder={from ? t('Ask about this verse…') : t('Ask about this page…')} maxlength="500"></label>
      <button class="send" aria-label={t('Send')} disabled={busy}><Icon name="send" size={18} stroke={2} /></button>
    </form>
  {/if}
</section>

<style>
  .ai { display: flex; flex-direction: column; gap: 12px; background: var(--paper); color: var(--ink); min-height: 0; }
  .ai.aside { padding: 18px 22px; border-left: 1px solid var(--line2); height: 100%; }
  .ai.sheet { padding: 10px 18px 18px; border-radius: 18px 18px 0 0; box-shadow: 0 -10px 30px rgba(0,0,0,.3); max-height: 70dvh; }
  .ai.float { padding: 16px 20px; border-radius: 14px; box-shadow: 0 16px 40px rgba(0,0,0,.35); height: 100%; }
  .exp { align-self: flex-start; display: inline-flex; gap: 8px; align-items: center; }
  .grab { align-self: center; width: 44px; height: 5px; border-radius: 99px; background: var(--line); }
  h2 { margin: 0; font-size: 17px; font-weight: 600; white-space: nowrap; }
  .where { margin-left: auto; font-size: 12px; color: var(--muted2); text-align: right; }
  .x { margin-left: auto; width: 44px; height: 44px; border: 0; background: none; color: var(--ink); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .where + .x { margin-left: 0; }
  .tabs { display: flex; gap: 18px; border-bottom: 1px solid var(--line2); }
  .tabs button { font: 500 14px var(--sans); padding: 10px 4px; min-height: 44px; background: none; border: 0; border-bottom: 2px solid transparent; color: var(--muted); cursor: pointer; }
  .tabs button[aria-selected='true'] { font-weight: 600; color: var(--ink); border-bottom-color: var(--accent); }
  .tabs.pills { gap: 6px; border: 0; }
  .tabs.pills button { flex: 1; min-height: 40px; border-radius: 99px; border: 1.5px solid var(--line); background: var(--field); font-size: 13px; }
  .tabs.pills button[aria-selected='true'] { border-color: var(--accent); background: var(--accent); color: #fff; }
  .body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
  .text { margin: 0; font-size: 14px; line-height: 1.6; }
  .about { margin: 0; font-size: 12px; font-weight: 600; color: var(--accent); }
  .refs { list-style: none; margin: 0; padding: 0; }
  .refs li { display: flex; flex-direction: column; gap: 2px; padding: 10px 0; border-bottom: 1px solid var(--line3); font-size: 13px; line-height: 1.45; color: var(--muted); }
  .refs a { font-weight: 600; font-size: 14px; }
  .clamp { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .refs.big q { font-family: var(--serif); font-size: 16px; color: var(--ink); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { font-size: 13px; font-weight: 600; padding: 8px 12px; border-radius: 99px; background: var(--accent-soft); text-decoration: none; min-height: 36px; display: inline-flex; align-items: center; }
  .askf { display: flex; gap: 8px; }
  .send { flex: none; width: 44px; height: 44px; border-radius: 8px; border: 0; background: var(--accent); color: #fff; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
  .opt { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1.5px solid var(--line); border-radius: 10px; background: var(--field); cursor: pointer; }
  .opt.sel { border: 2px solid var(--accent); }
  .opt input { accent-color: var(--accent); width: 18px; height: 18px; margin: 2px 0 0; flex: none; }
  .opt strong { display: block; font-size: 15px; } .opt span span { font-size: 13px; color: var(--muted); }
</style>
