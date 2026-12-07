<script>
  import Logo from '../components/Logo.svelte';
  import Icon from '../lib/Icon.svelte';
  import Toggle from '../components/Toggle.svelte';
  import { get, post } from '../lib/api.js';
  import { refresh, session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t, LANGUAGES, langName } from '../lib/i18n.js';

  const STEPS = ['Server mode', 'Admin account', 'AI assistant', 'Translations', 'Extra sources'];
  let step = $state(1);
  let error = $state('');
  let busy = $state(false);

  let mode = $state('private');
  let approval = $state(false);
  let serverName = $state('');
  let language = $state('en');
  $effect(() => { if (session.status) session.status.language = language; });

  let admin = $state({ displayName: '', username: '', email: '', password: '', password2: '' });

  let ai = $state({ provider: 'ollama', url: 'http://ollama:11434', apiKey: '', model: '' });
  let models = $state([]);
  let aiStatus = $state(null); // {ok, text}
  const PROVIDERS = [
    { id: 'ollama', name: 'Local model (Ollama)', desc: 'Runs on your own server. Nothing leaves your network.' },
    { id: 'openai', name: 'OpenAI-compatible API', desc: 'OpenAI, OpenRouter or any service with the same API.' },
    { id: 'anthropic', name: 'Anthropic API', desc: 'Use your own Anthropic API key.' },
    { id: 'off', name: 'No AI for now', desc: 'Reading works fully. Turn AI on later in Admin.' },
  ];
  function pickProvider(id) {
    ai.provider = id; models = []; aiStatus = null; ai.model = '';
    ai.url = id === 'ollama' ? 'http://ollama:11434' : id === 'openai' ? 'https://api.openai.com/v1' : id === 'anthropic' ? 'https://api.anthropic.com' : '';
  }
  async function testAi() {
    aiStatus = { busy: true };
    try {
      const m = await post('/api/setup/test-ai', { ...ai, model: '' });
      models = m.models || [];
      if (!ai.model && models.length) ai.model = models[0];
      if (!ai.model) throw new Error(t('Connected, but no models were found.'));
      const r = await post('/api/setup/test-ai', ai);
      aiStatus = { ok: true, text: t('Connected – the model answered') };
    } catch (e) { aiStatus = { ok: false, text: e.message }; }
  }

  let catalogue = $state(null);
  let search = $state('');
  let langFilter = $state(['eng']);
  let chosen = $state(new Set());
  async function loadCatalogue() {
    if (catalogue) return;
    try {
      catalogue = await get('/api/setup/catalogue');
      const iso = { en: 'eng', da: 'dan' }[language] || 'eng';
      langFilter = [...new Set(['eng', iso])];
      const pre = new Set();
      for (const id of ['BSB', 'eng_kjv', 'ENGWEBP']) if (catalogue.some((c) => c.sourceId === id)) pre.add(id);
      chosen = pre;
    } catch (e) { error = e.message; catalogue = []; }
  }
  const langChips = $derived.by(() => {
    if (!catalogue) return [];
    const iso = { en: 'eng', da: 'dan' }[language] || 'eng';
    const names = new Map(catalogue.map((c) => [c.language, langName(c.language, c.languageName)]));
    return [...new Set(['eng', iso])].map((code) => ({ code, name: code === 'dan' ? 'Dansk' : code === 'eng' ? 'English' : names.get(code) || code }));
  });
  const shown = $derived.by(() => {
    if (!catalogue) return [];
    const q = search.trim().toLowerCase();
    return catalogue.filter((c) => (langFilter.includes('*') || langFilter.includes(c.language)) &&
      (!q || c.name.toLowerCase().includes(q) || c.shortName.toLowerCase().includes(q) || c.languageName.toLowerCase().includes(q)))
      .sort((a, b) => (chosen.has(b.sourceId) - chosen.has(a.sourceId)) || a.name.localeCompare(b.name)).slice(0, 200);
  });
  function toggleLang(code) { langFilter = langFilter.includes(code) ? langFilter.filter((x) => x !== code) : [...langFilter.filter((x) => x !== '*'), code]; }
  function toggleChosen(id) { const s = new Set(chosen); s.has(id) ? s.delete(id) : s.add(id); chosen = s; }

  let apiBible = $state({ key: '' });
  let uploads = $state({ enabled: true, who: 'everyone', visibility: 'private' });

  function validate() {
    error = '';
    if (step === 2) {
      if (!/^[a-zA-Z0-9._-]{2,32}$/.test(admin.username)) return (error = t('Pick a username of 2–32 letters, numbers, dots or dashes.')), false;
      if (admin.password.length < 8) return (error = t('The password must be at least 8 characters.')), false;
      if (admin.password !== admin.password2) return (error = t('The two passwords are not the same.')), false;
    }
    if (step === 3 && ai.provider !== 'off' && !ai.model) return (error = t('Test the connection and pick a model, or choose “No AI for now”.')), false;
    return true;
  }
  async function next() {
    if (!validate()) return;
    if (step < 5) { step++; if (step === 4) loadCatalogue(); return; }
    busy = true;
    try {
      await post('/api/setup', { mode, approval, serverName: serverName || 'OpenHolyBible', language, admin: { ...admin, displayName: admin.displayName || admin.username },
        ai, translations: [...chosen], apiBible, uploads });
      await refresh();
      navigate('/read', { replace: true });
    } catch (e) { error = e.message; } finally { busy = false; }
  }
  function back() { error = ''; if (step > 1) step--; }
</script>

<div class="wrap">
  <div class="card0">
    <aside>
      <div class="brand"><Logo /><span>OpenHolyBible</span></div>
      <ol>
        {#each STEPS as s, i}
          <li class:on={i + 1 === step} class:done={i + 1 < step}>
            <span class="dot">{#if i + 1 < step}<Icon name="check" size={14} stroke={3} />{:else}{i + 1}{/if}</span>{t(s)}
          </li>
        {/each}
      </ol>
      <p class="foot">{t('OpenHolyBible is released under the Unlicense. Each translation keeps its own licence.')}</p>
    </aside>
    <main>
      <div>
        <p class="eyebrow">{t('Step {n} of 5', { n: step })}</p>
        {#if step === 1}
          <h1 class="title">{t('How will this server be used?')}</h1>
          <p class="sub">{t('You can change this later in Admin › Server.')}</p>
        {:else if step === 2}
          <h1 class="title">{t('Create the admin account')}</h1>
          <p class="sub">{t("You'll use this to log in and manage the server.")}</p>
        {:else if step === 3}
          <h1 class="title">{t('Set up the AI assistant')}</h1>
          <p class="sub">{t('The AI explains passages, finds references and can translate or simplify pages.')}</p>
        {:else if step === 4}
          <h1 class="title">{t('Pick translations to download')}</h1>
          <p class="sub">{t('Each translation shows its licence and whether the AI may rewrite it.')}</p>
        {:else}
          <h1 class="title">{t('Extra sources')}</h1>
          <p class="sub">{t('Both are optional and can be changed later in Admin › Sources.')}</p>
        {/if}
      </div>

      {#if step === 1}
        <div class="grid" style="--min:240px;gap:16px">
          <label class="choice" class:sel={mode === 'private'}>
            <span class="row"><input type="radio" name="mode" value="private" bind:group={mode}><strong>{t('Private')}</strong><span class="badge b-key" style="margin-left:auto">{t('Invite only')}</span></span>
            <span class="desc">{t('Only people you invite can make an account. Good for your family, a church group or just you.')}</span>
          </label>
          <label class="choice" class:sel={mode === 'public'}>
            <span class="row"><input type="radio" name="mode" value="public" bind:group={mode}><strong>{t('Public')}</strong><span class="badge b-pd" style="margin-left:auto">{t('Open sign-up')}</span></span>
            <span class="desc">{t('Anyone who can reach this address can sign up. Good for a church website or a community server.')}</span>
            <span class="check"><input type="checkbox" bind:checked={approval} disabled={mode !== 'public'}>{t('New accounts need admin approval')}</span>
          </label>
        </div>
        <div class="grid" style="--min:220px;gap:16px">
          <label class="field">{t('Server name')}<input class="input" bind:value={serverName} placeholder="Our Family Bible" maxlength="60"></label>
          <label class="field">{t('App language')}<select class="input" bind:value={language}>{#each LANGUAGES as l}<option value={l.code}>{l.name}</option>{/each}</select></label>
        </div>
      {:else if step === 2}
        <div class="grid" style="--min:220px;gap:16px">
          <label class="field">{t('Display name')}<input class="input" bind:value={admin.displayName} autocomplete="name"></label>
          <label class="field">{t('Username')}<input class="input" bind:value={admin.username} autocomplete="username" autocapitalize="none"></label>
          <label class="field" style="grid-column:1/-1">{t('Email')} <span class="hint">{t('(optional, used for password reset if email is set up)')}</span><input class="input" type="email" bind:value={admin.email} placeholder="you@example.com"></label>
          <label class="field">{t('Password')}<input class="input" type="password" bind:value={admin.password} autocomplete="new-password"></label>
          <label class="field">{t('Repeat password')}<input class="input" type="password" bind:value={admin.password2} autocomplete="new-password"></label>
        </div>
        <div class="notice" role="note"><Icon name="shield" color="var(--accent)" /><span>{@html t('This is the <strong>admin</strong> account. Admins invite people, approve sign-ups, add translations and set up the AI. Every profile keeps its own reading place, bookmarks, notes and settings.')}</span></div>
      {:else if step === 3}
        <div class="grid" style="--min:230px">
          {#each PROVIDERS as p}
            <label class="choice small2" class:sel={ai.provider === p.id}>
              <span class="row" style="align-items:flex-start;flex-wrap:nowrap"><input type="radio" name="ai" checked={ai.provider === p.id} onchange={() => pickProvider(p.id)}>
                <span><strong>{t(p.name)}</strong><span class="desc" style="display:block">{t(p.desc)}</span></span></span>
            </label>
          {/each}
        </div>
        {#if ai.provider !== 'off'}
          <div class="grid aibox" style="--min:220px;gap:14px">
            <label class="field">{ai.provider === 'ollama' ? t('Ollama address') : t('API address')}<input class="input" bind:value={ai.url}></label>
            {#if ai.provider !== 'ollama'}<label class="field">{t('API key')}<input class="input" type="password" bind:value={ai.apiKey} placeholder={t('Paste your key')}></label>{/if}
            <label class="field">{t('Model')}
              {#if models.length}<select class="input" bind:value={ai.model}>{#each models as m}<option>{m}</option>{/each}</select>
              {:else}<select class="input" disabled><option>{t('Pick from models found on the server')}</option></select>{/if}
            </label>
            <div class="row" style="grid-column:1/-1;gap:14px">
              <button type="button" class="btn2 solid" onclick={testAi} disabled={aiStatus?.busy}>{aiStatus?.busy ? t('Testing…') : t('Test connection')}</button>
              {#if aiStatus && !aiStatus.busy}
                <span role="status" class="row" style="gap:8px;font-size:14px;font-weight:500;color:{aiStatus.ok ? 'var(--ok-strong)' : 'var(--accent)'}">
                  {#if aiStatus.ok}<span class="okdot"><Icon name="check" size={14} stroke={3} /></span>{:else}<Icon name="warn" size={18} />{/if}{aiStatus.text}</span>
              {/if}
            </div>
          </div>
        {/if}
        <p class="note">{t('The AI only gives Bible references it has checked against the text stored on this server, and every reference is a link you can tap. Copyrighted translations from API services are never sent to the AI.')}</p>
      {:else if step === 4}
        <div class="row">
          <label style="flex:1 1 220px"><span class="sr">{t('Search translations')}</span><input class="input" type="search" bind:value={search} placeholder={t('Search by name or language')}></label>
          {#each langChips as c}<button type="button" class="chip" aria-pressed={langFilter.includes(c.code)} onclick={() => toggleLang(c.code)}>{c.name}</button>{/each}
          <button type="button" class="chip" aria-pressed={langFilter.includes('*')} onclick={() => (langFilter = langFilter.includes('*') ? ['eng'] : ['*'])}>{t('All languages')}</button>
        </div>
        <div class="list">
          {#if !catalogue}<p class="note" style="padding:14px">{t('Loading the list of translations…')}</p>
          {:else if !shown.length}<p class="note" style="padding:14px">{t('No translations with a clear licence match this search.')}</p>{/if}
          {#each shown as c (c.sourceId)}
            <label class="trow">
              <input type="checkbox" checked={chosen.has(c.sourceId)} onchange={() => toggleChosen(c.sourceId)}>
              <span style="flex:1 1 200px;min-width:0"><strong>{c.name}</strong> <span class="meta">{c.shortName} · {langName(c.language, c.languageName)}{c.books && c.books < 66 ? ` · ${t("{n} books", { n: c.books })}` : ''}</span></span>
              <span class="row" style="gap:6px">
                <span class="badge {c.license.publicDomain ? 'b-pd' : c.license.derivatives ? 'b-cc' : 'b-nd'}">{t(c.license.label)}</span>
                {#if c.license.derivatives}<span class="badge b-pd">{t('AI rewrite allowed')}</span>{:else}<span class="badge b-nd">{t('No AI rewrite (licence)')}</span>{/if}
              </span>
            </label>
          {/each}
        </div>
        <p class="note">{t('Only translations whose licence lets them be shared are listed. Texts come from the Free Use Bible API and are stored on your server, so reading works offline.')} <strong style="color:var(--ink)">{t('{n} selected', { n: chosen.size })}</strong> – {t('add more any time under Translations.')}</p>
      {:else}
        <section class="card">
          <div class="head"><h2>{t('Bible API services')}</h2><span class="badge b-grey">{t('Optional')}</span></div>
          <p style="margin:0;font-size:14px;line-height:1.5;color:var(--muted)">{t("Add your own key to get licensed translations such as NIV, ESV and NLT. You follow that service's terms; API.Bible's free plan is non-commercial and allows up to three copyrighted Bibles.")}</p>
          <div class="grid" style="align-items:end">
            <label class="field">{t('Service')}<select class="input"><option>API.Bible</option></select></label>
            <label class="field">{t('API key')}<input class="input" type="password" bind:value={apiBible.key} placeholder={t('Paste your key')}></label>
          </div>
          <p class="row" style="margin:0;gap:8px;align-items:flex-start;font-size:13px;line-height:1.45;color:var(--warn2);flex-wrap:nowrap"><Icon name="info" size={16} stroke={2} /><span>{t('API translations are never sent to the AI. When you ask about them, the AI explains the same verses from the Berean Standard Bible. Translate and simplify are off for them.')}</span></p>
        </section>
        <section class="card">
          <Toggle bind:checked={uploads.enabled} label={t('Allow PDF uploads')} desc={t('People can add any Bible from a PDF. The AI checks whether it is a Bible.')} />
          <div class="grid">
            <label class="field">{t('Who can upload')}<select class="input" bind:value={uploads.who}><option value="everyone">{t('Everyone')}</option><option value="admins">{t('Admins only')}</option></select></label>
            <label class="field">{t('Uploads are visible to')}<select class="input" bind:value={uploads.visibility}><option value="private">{t('Only the uploader')}</option><option value="server">{t('Everyone on this server')}</option></select></label>
          </div>
        </section>
      {/if}

      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="row nav">
        {#if step > 1}<button type="button" class="btn2" onclick={back}>{t('Back')}</button>{:else}<span></span>{/if}
        <button type="button" class="btn" onclick={next} disabled={busy}>{step === 5 ? (busy ? t('Finishing…') : t('Finish setup')) : t('Continue')} <Icon name="arrow" size={16} stroke={2} /></button>
      </div>
    </main>
  </div>
</div>

<style>
  .wrap { min-height: 100vh; background: var(--leather); padding: 48px 24px; display: flex; align-items: center; justify-content: center; }
  .card0 { width: 100%; max-width: 980px; background: var(--paper); border-radius: 14px; box-shadow: 0 24px 60px rgba(0,0,0,.35); display: flex; flex-wrap: wrap; overflow: hidden; }
  aside { flex: 1 1 220px; background: var(--paper2); padding: 32px 28px; display: flex; flex-direction: column; gap: 28px; border-right: 1px solid var(--line2); }
  .brand { display: flex; align-items: center; gap: 10px; } .brand span { font-family: var(--serif); font-size: 22px; font-weight: 600; }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; font-size: 14px; }
  li { display: flex; gap: 10px; align-items: center; color: var(--muted2); }
  li.on { font-weight: 600; color: var(--ink); } li.done { color: var(--ink); }
  .dot { width: 26px; height: 26px; border-radius: 50%; border: 1.5px solid #A79A88; display: flex; align-items: center; justify-content: center; font-size: 13px; }
  li.on .dot { background: var(--accent); border-color: var(--accent); color: #fff; } li.done .dot { background: #D9C9AE; border-color: #D9C9AE; color: #2B2622; }
  .foot { margin: auto 0 0; font-size: 12px; line-height: 1.5; color: var(--muted2); }
  main { flex: 999 1 480px; min-width: 0; padding: 40px 44px; display: flex; flex-direction: column; gap: 22px; }
  @media (max-width: 560px) { main { padding: 28px 20px; } .wrap { padding: 16px 10px; } }
  .choice { display: flex; flex-direction: column; gap: 10px; padding: 20px; border: 1.5px solid var(--line); border-radius: 10px; background: var(--field); cursor: pointer; }
  .choice.small2 { padding: 14px 16px; }
  .choice.sel { border: 2px solid var(--accent); }
  .choice input[type=radio] { accent-color: var(--accent); width: 18px; height: 18px; margin: 2px 0 0; flex: none; }
  .choice strong { font-size: 15px; } .desc { font-size: 14px; line-height: 1.5; color: var(--muted); }
  .small2 .desc { font-size: 13px; }
  .aibox { padding: 18px; border-radius: 10px; background: var(--paper2); }
  .okdot { width: 22px; height: 22px; border-radius: 50%; background: var(--ok-strong); color: #fff; display: inline-flex; align-items: center; justify-content: center; }
  .chip { font: 500 13px var(--sans); padding: 8px 14px; min-height: 40px; border-radius: 99px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); cursor: pointer; }
  .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: #fff; }
  .list { border: 1.5px solid var(--line); border-radius: 10px; background: var(--field); max-height: 380px; overflow-y: auto; }
  .trow { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-bottom: 1px solid var(--line3); cursor: pointer; flex-wrap: wrap; }
  .trow input { accent-color: var(--accent); width: 18px; height: 18px; margin: 0; flex: none; }
  .trow strong { font-size: 15px; } .meta { color: var(--muted2); font-size: 14px; }
  .nav { justify-content: space-between; margin-top: auto; padding-top: 8px; }
</style>
