<script>
  import { onMount, tick } from 'svelte';
  import AdminShell from '../../components/AdminShell.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import Dialog from '../../components/Dialog.svelte';
  import { get, post, put } from '../../lib/api.js';
  import { refresh } from '../../lib/session.svelte.js';
  import { t, LANGUAGES } from '../../lib/i18n.js';

  let src = $state(null); let ai = $state(null); let server = $state(null); let error = $state(''); let ok = $state('');
  let apiKey = $state(''); let bibles = $state(null); let models = $state([]); let aiStatus = $state(null);
  let groups = $state([]);
  async function load() {
    try {
      [src, ai, server, groups] = await Promise.all([get('/api/admin/sources'), get('/api/admin/ai'), get('/api/admin/server'), get('/api/admin/groups')]);
      if (ai.model) models = [ai.model];
    } catch (e) { error = e.message; }
  }
  onMount(async () => { await load(); await tick(); if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView(); });
  const flash = (m) => { ok = m; setTimeout(() => (ok = ''), 2500); };

  async function saveKey() { error = ''; try { const r = await put('/api/admin/api-bible', { key: apiKey }); apiKey = ''; flash(r.bibles ? t('Key saved. {n} Bibles are available.', { n: r.bibles }) : t('Key removed.')); load(); } catch (e) { error = e.message; } }
  async function pickBibles() { error = ''; try { bibles = await get('/api/admin/api-bible/bibles'); } catch (e) { error = e.message; } }
  async function enable(b) { try { await post('/api/admin/api-bible/enable', b); b.enabled = true; load(); } catch (e) { error = e.message; } }

  function provider(p) { ai.provider = p; models = []; ai.model = ''; aiStatus = null; ai.url = p === 'ollama' ? 'http://ollama:11434' : p === 'openai' ? 'https://api.openai.com/v1' : p === 'anthropic' ? 'https://api.anthropic.com' : ''; }
  async function testAi() {
    aiStatus = { busy: true };
    try {
      const m = await post('/api/admin/ai/models', ai); models = m.models; if (!models.includes(ai.model)) ai.model = models[0] || '';
      if (!ai.model) throw new Error(t('Connected, but no models were found.'));
      await post('/api/admin/ai/test', ai); aiStatus = { ok: true, text: t('Connected – the model answered') };
    } catch (e) { aiStatus = { ok: false, text: e.message }; }
  }
  async function saveAi() { try { await put('/api/admin/ai', ai); flash(t('AI settings saved.')); await refresh(); } catch (e) { error = e.message; } }
  async function saveServer() { try { server = await put('/api/admin/server', server); flash(t('Server settings saved.')); await refresh(); } catch (e) { error = e.message; } }
  const everyone = $derived(groups.find((g) => g.builtin));
  async function saveLimit(v) { if (!everyone) return; await put(`/api/admin/groups/${everyone.id}`, { limits: { ...everyone.limits, aiQuestionsPerDay: v === '' ? undefined : +v } }); flash(t('Saved')); load(); }
</script>

<AdminShell active="sources">
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
  {#if src && ai && server}
    <section class="card"><h2>{t('Translation sources')}</h2>
      <Toggle checked={true} disabled label={t('Free Use Bible API')} desc={t('Openly licensed translations in many languages. Each licence is checked before download.')} />
      <div class="row"><a class="btn2" href="/translations">{t('Manage translations')}</a></div>
    </section>

    <section class="card"><div class="head"><h2>{t('API keys')}</h2><span class="badge b-grey">{t('Optional')}</span></div>
      {#if src.apiBible.hasKey}
        <div class="row" style="padding:12px 14px;border-radius:10px;border:1px solid var(--line3)"><div style="flex:1 1 220px"><div style="font-weight:600">API.Bible</div>
          <div class="note">{t('Key saved')} · ••••••••{src.apiBible.keyEnd}{src.apiTranslations.length ? ` · ${src.apiTranslations.map((x) => x.name).join(', ')} ${t('enabled')}` : ''}</div></div>
          <span class="badge b-pd">{t('Connected')}</span><button type="button" class="small" onclick={pickBibles}>{t('Pick translations')}</button>
          <button type="button" class="small" onclick={async () => { apiKey = ''; await saveKey(); }}>{t('Remove')}</button></div>
      {/if}
      <div class="grid" style="align-items:end"><label class="field">{t('Service')}<select class="input"><option>API.Bible</option></select></label>
        <label class="field">{src.apiBible.hasKey ? t('Replace key') : t('API key')}<input class="input" type="password" bind:value={apiKey} placeholder={t('Paste your key')}></label>
        <button type="button" class="btn2" onclick={saveKey} disabled={!apiKey}>{t('Save key')}</button></div>
      <p class="note" style="color:var(--warn2)">{t('API translations are cached as the service allows and are never sent to the AI.')}</p>
    </section>

    <section class="card" id="ai"><h2>{t('AI')}</h2>
      <div class="grid" style="align-items:end">
        <label class="field">{t('Provider')}<select class="input" value={ai.provider} onchange={(e) => provider(e.target.value)}><option value="ollama">{t('Local model (Ollama)')}</option><option value="openai">{t('OpenAI-compatible API')}</option><option value="anthropic">{t('Anthropic API')}</option><option value="off">{t('Off')}</option></select></label>
        {#if ai.provider !== 'off'}
          <label class="field">{t('Address')}<input class="input" bind:value={ai.url}></label>
          {#if ai.provider !== 'ollama'}<label class="field">{t('API key')}<input class="input" type="password" bind:value={ai.apiKey}></label>{/if}
          <label class="field">{t('Model')}<select class="input" bind:value={ai.model}>{#if !models.length}<option value="">{t('Pick from models found')}</option>{/if}{#each models as m}<option>{m}</option>{/each}</select></label>
          <button type="button" class="btn2" onclick={testAi}>{aiStatus?.busy ? t('Testing…') : t('Test connection')}</button>
        {/if}
      </div>
      {#if aiStatus && !aiStatus.busy}<p class={aiStatus.ok ? 'okbox' : 'error'} role="status">{aiStatus.text}</p>{/if}
      <Toggle bind:checked={ai.explain} label={t('Explain and references')} desc={t('Everyone can use it.')} />
      <Toggle bind:checked={ai.rewrite} label={t('Translate / simplify')} desc={t("Only on translations whose licence allows changes.")} />
      <label class="field" style="max-width:320px">{t('AI questions per person per day')}<input class="input" type="number" min="0" placeholder={t('No limit')} value={everyone?.limits?.aiQuestionsPerDay ?? ''} onchange={(e) => saveLimit(e.target.value)}>
        <span class="hint">{t('For the Everyone group. Other groups can allow more.')}</span></label>
      <div class="row"><button type="button" class="btn" onclick={saveAi}>{t('Save AI settings')}</button></div>
    </section>

    <section class="card" id="uploads"><h2>{t('PDF uploads')}</h2>
      <Toggle checked={server.uploads?.enabled !== false} label={t('Allow PDF uploads')} desc={t("The AI checks every upload and marks anything that isn't a Bible.")} onchange={(v) => { server.uploads = { ...server.uploads, enabled: v }; saveServer(); }} />
      <div class="grid">
        <label class="field">{t('Who can upload')}<select class="input" value={server.uploads?.who || 'everyone'} onchange={(e) => { server.uploads = { ...server.uploads, who: e.target.value }; saveServer(); }}><option value="everyone">{t('Everyone')}</option><option value="admins">{t('Admins only')}</option></select></label>
        <label class="field">{t('New uploads visible to')}<select class="input" value={server.uploads?.visibility || 'private'} onchange={(e) => { server.uploads = { ...server.uploads, visibility: e.target.value }; saveServer(); }}><option value="private">{t('Only the uploader')}</option><option value="server">{t('Everyone on this server')}</option></select></label>
      </div>
    </section>

    <section class="card" id="server"><h2>{t('Server')}</h2>
      <div class="grid">
        <label class="field">{t('Server name')}<input class="input" bind:value={server.name} onchange={saveServer}></label>
        <label class="field">{t('App language')}<select class="input" bind:value={server.language} onchange={saveServer}>{#each LANGUAGES as l}<option value={l.code}>{l.name}</option>{/each}</select></label>
        <label class="field">{t('Mode')}<select class="input" bind:value={server.mode} onchange={saveServer}><option value="private">{t('Private (invite only)')}</option><option value="public">{t('Public (open sign-up)')}</option></select></label>
      </div>
      {#if server.mode === 'public'}<Toggle bind:checked={server.approval} label={t('New accounts need admin approval')} onchange={saveServer} />{/if}
      {#if server.mode === 'private'}<Toggle bind:checked={server.profilePicker} label={t('Show the profile picker on the log-in page')} desc={t('Public servers always show a plain username and password form.')} onchange={saveServer} />{/if}
    </section>
  {/if}
</AdminShell>

{#if bibles}
  <Dialog title={t('Pick API.Bible translations')} wide onClose={() => (bibles = null)}>
    <p class="note">{t("API.Bible's free plan is non-commercial and allows up to three copyrighted Bibles. You are responsible for following their terms.")}</p>
    <ul style="list-style:none;margin:0;padding:0;max-height:55vh;overflow:auto">
      {#each bibles as b}<li class="row" style="padding:10px 0;border-bottom:1px solid var(--line3)"><span style="flex:1"><strong>{b.name}</strong> <span class="note">{b.abbreviation} · {b.languageName}</span></span>
        {#if b.enabled || src.apiTranslations.some((x) => x.id === `api_${b.id}`)}<span class="badge b-pd">{t('Enabled')}</span>{:else}<button type="button" class="small" onclick={() => enable(b)}>{t('Enable')}</button>{/if}</li>{/each}
    </ul>
  </Dialog>
{/if}
