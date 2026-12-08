<script>
  // Connect the app to an OpenHolyBible server: find it, log in, then choose what happens to each profile on this device.
  import { onMount } from 'svelte';
  import Logo from '../components/Logo.svelte';
  import Icon from '../lib/Icon.svelte';
  import { post } from '../lib/api.js';
  import { refresh } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let step = $state('address'); // address | login | link
  let address = $state(''); let found = $state(null); let error = $state(''); let busy = $state(false);
  let username = $state(''); let password = $state('');
  let result = $state(null); let choices = $state({});
  let winW = $state(typeof innerWidth === 'number' ? innerWidth : 1200);
  let recent = $state([]);
  onMount(() => { try { recent = JSON.parse(localStorage.getItem('ohb.recentServers') || '[]'); } catch {} });

  let probeTimer;
  function typed() {
    found = null; error = '';
    clearTimeout(probeTimer);
    if (address.trim().length > 3) probeTimer = setTimeout(probe, 600);
  }
  async function probe() {
    try { found = await post('/api/app/probe', { url: address.trim() }); error = ''; } catch (e) { found = null; error = e.message; }
  }
  async function connect(e) {
    e?.preventDefault();
    if (!found) { busy = true; await probe(); busy = false; }
    if (found) step = 'login';
  }
  async function login(e) {
    e.preventDefault(); error = ''; busy = true;
    try {
      result = await post('/api/app/connect', { url: found.url, username, password, name: found.name });
      try { localStorage.setItem('ohb.recentServers', JSON.stringify([{ name: found.name, url: found.url, mode: found.mode }, ...recent.filter((r) => r.url !== found.url)].slice(0, 5))); } catch {}
      // a profile with the same name on the server is linked to it; the others are added to the account
      const next = {};
      for (const p of result.local) {
        const same = result.remote.find((r) => r.displayName.toLowerCase() === (p.displayName || '').toLowerCase());
        next[p.id] = same ? `link:${same.id}` : 'new';
      }
      choices = next; step = 'link';
    } catch (err) { error = err.message; } finally { busy = false; }
  }
  async function linkAll() {
    busy = true; error = '';
    try {
      const links = result.local.map((p) => {
        const c = choices[p.id];
        if (c === 'new' || c === 'local') return { local: p.id, action: c };
        const id = +c.split(':')[1];
        return { local: p.id, action: 'link', remote: id, remoteName: result.remote.find((r) => r.id === id)?.displayName };
      });
      await post('/api/app/link', { links });
      await refresh(); navigate('/library');
    } catch (err) { error = err.message; } finally { busy = false; }
  }
  const pickRecent = (r) => { address = r.url; found = { url: r.url, name: r.name, mode: r.mode }; step = 'login'; };
  const modeText = (m) => (m === 'public' ? t('Public') : t('Private, invite only'));
  const localText = (p) => [p.isChild ? t('Kid profile') : null, p.lastRead, p.bookmarks ? t('{n} bookmarks', { n: p.bookmarks }) : null, p.hasPin ? t('PIN') : null].filter(Boolean).join(' · ') || t('Not started');
</script>

<svelte:window bind:innerWidth={winW} />

<div class="wrap" class:dark={winW >= 700}>
  {#if step !== 'link'}
    <div class="card" class:two={winW >= 700}>
      <section class="main">
        {#if winW >= 700}<div class="brand"><Logo /><span>OpenHolyBible</span></div>{:else}<div class="mid"><Logo size={52} /></div>{/if}
        {#if step === 'address'}
          <div class:mid={winW < 700}><h1>{t('Connect to your server')}</h1><p class="sub">{t('Type the address of an OpenHolyBible server. The admin can find it on the invite page.')}</p></div>
          <form onsubmit={connect} class="col">
            <label class="field">{t('Server address')}<input class="input" type="url" inputmode="url" placeholder="https://bible.example.com" bind:value={address} oninput={typed} required></label>
            {#if found}
              <div class="found" role="status"><span class="ok"><Icon name="check" size={14} stroke={3} /></span><span><strong>{t('Found: {name}', { name: found.name })}</strong>{t('OpenHolyBible server')} · {modeText(found.mode)}</span></div>
            {/if}
            {#if error}<p class="error" role="alert">{error}</p>{/if}
            <button class="btn" disabled={busy || !address.trim()}>{t('Connect')}</button>
          </form>
        {:else}
          <div><h1>{t('Log in to {name}', { name: found.name })}</h1><p class="sub">{found.url.replace(/^https?:\/\//, '')}</p></div>
          <form onsubmit={login} class="col">
            <label class="field">{t('Username')}<input class="input" autocomplete="username" bind:value={username} required></label>
            <label class="field">{t('Password')}<input class="input" type="password" autocomplete="current-password" bind:value={password} required></label>
            {#if error}<p class="error" role="alert">{error}</p>{/if}
            <button class="btn" disabled={busy}>{busy ? t('Logging in…') : t('Log in')}</button>
            <button type="button" class="linkbtn" onclick={() => { step = 'address'; error = ''; }}>{t('Another server')}</button>
          </form>
        {/if}
      </section>
      {#if winW >= 700}
        <section class="side">
          <h2>{t('Recent servers')}</h2>
          {#if recent.length}
            <ul>{#each recent as r}<li><button type="button" onclick={() => pickRecent(r)}><span class="lg"><Logo size={22} /></span><span class="rt"><strong>{r.name}</strong><span>{r.url.replace(/^https?:\/\//, '')}</span></span><span class="badge b-grey">{r.mode === 'public' ? t('Public') : t('Private')}</span></button></li>{/each}</ul>
          {:else}<p class="note">{t('Servers you connect to are listed here.')}</p>{/if}
          <p class="note foot">{t('You can disconnect or switch servers any time in Settings.')}</p>
        </section>
      {:else}
        <p class="note foot">{t('You can disconnect or switch servers any time in Settings.')}</p>
      {/if}
    </div>
  {:else}
    <div class="card link" role="dialog" aria-labelledby="lp">
      <div class="found" role="status"><span class="ok"><Icon name="check" size={14} stroke={3} /></span><span>{@html t('Logged in to <strong>{server}</strong> as <strong>{user}</strong>', { server: found.name.replace(/</g, '&lt;'), user: result.account.username.replace(/</g, '&lt;') })}</span></div>
      <h1 id="lp">{t('Bring your profiles along?')}</h1>
      <p class="sub">{t('This device has {n} profiles. Choose what happens to each one. Linked profiles merge their reading place (the newest wins), bookmarks and notes.', { n: result.local.length })}</p>
      <ul class="rows">
        {#each result.local as p}
          <li><span class="av" style="background:{p.avatarColor}">{(p.displayName || '?')[0].toUpperCase()}</span>
            <span class="who"><strong>{p.displayName || t('You')}</strong><span>{localText(p)}</span></span>
            <label class="field pickwhat"><span class="sr">{t('What to do with {name}', { name: p.displayName })}</span>
              <select class="input" bind:value={choices[p.id]}>
                <option value="new">{t('Add to my account as a new profile')}</option>
                {#each result.remote as r}<option value={`link:${r.id}`}>{t('Link to “{name}” on the server', { name: r.displayName })}</option>{/each}
                <option value="local">{t('Keep on this device only')}</option>
              </select></label></li>
        {/each}
      </ul>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="row end"><button type="button" class="btn2" onclick={() => navigate('/library')}>{t('Not now')}</button><button type="button" class="btn" disabled={busy} onclick={linkAll}>{busy ? t('Connecting…') : t('Connect profiles')}</button></div>
    </div>
  {/if}
</div>

<style>
  .wrap { min-height: 100vh; background: var(--paper); display: flex; align-items: flex-start; justify-content: center; }
  .wrap.dark { background: var(--leather); align-items: center; padding: 32px; box-sizing: border-box; }
  .card { width: 100%; max-width: 520px; background: var(--paper); display: flex; flex-direction: column; }
  .dark .card { border-radius: 14px; box-shadow: 0 24px 60px rgba(0,0,0,.35); overflow: hidden; }
  .card.two { max-width: 860px; flex-direction: row; flex-wrap: wrap; }
  .main { flex: 1 1 360px; padding: 36px 40px; box-sizing: border-box; display: flex; flex-direction: column; gap: 18px; }
  .wrap:not(.dark) .main { padding: 48px 22px 18px; }
  .brand { display: flex; align-items: center; gap: 10px; } .brand span { font-family: var(--serif); font-size: 22px; font-weight: 600; }
  .mid { display: flex; flex-direction: column; align-items: center; text-align: center; }
  h1 { margin: 0; font-family: var(--serif); font-weight: 500; font-size: 34px; line-height: 1.15; }
  .sub { margin: 8px 0 0; font-size: 14px; line-height: 1.5; color: var(--muted2); }
  .col { display: flex; flex-direction: column; gap: 14px; }
  .found { display: flex; gap: 12px; align-items: center; padding: 12px 14px; border-radius: 10px; background: var(--ok-bg); color: var(--ok); font-size: 14px; line-height: 1.4; }
  .found strong { display: block; }
  .ok { width: 26px; height: 26px; border-radius: 50%; background: var(--ok-strong); color: #fff; display: flex; align-items: center; justify-content: center; flex: none; }
  .linkbtn { background: none; border: 0; color: var(--muted); text-decoration: underline; cursor: pointer; font: inherit; font-size: 14px; min-height: 44px; }
  .side { flex: 1 1 300px; padding: 36px 32px; box-sizing: border-box; background: var(--paper2); border-left: 1px solid var(--line2); display: flex; flex-direction: column; gap: 14px; }
  .side h2 { margin: 0; font-size: 15px; }
  .side ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .side li button { width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 14px; min-height: 44px; border-radius: 10px; background: var(--field); border: 1.5px solid var(--line); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
  .lg { width: 38px; height: 38px; border-radius: 10px; background: var(--paper2); display: flex; align-items: center; justify-content: center; flex: none; }
  .rt { flex: 1; min-width: 0; } .rt strong { display: block; font-size: 15px; } .rt span { font-size: 13px; color: var(--muted2); }
  .foot { margin: auto 0 0; font-size: 12px; line-height: 1.5; text-align: center; padding: 0 22px 20px; }
  .side .foot { padding: 0; text-align: left; }
  .card.link { max-width: 760px; padding: 32px 36px; box-sizing: border-box; gap: 14px; }
  .wrap:not(.dark) .card.link { padding: 32px 20px; }
  .rows { list-style: none; margin: 0; padding: 0; }
  .rows li { display: flex; align-items: center; gap: 14px; padding: 14px 0; border-bottom: 1px solid var(--line3); flex-wrap: wrap; }
  .av { width: 48px; height: 48px; border-radius: 12px; color: #fff; display: flex; align-items: center; justify-content: center; font: 600 20px var(--sans); flex: none; }
  .who { flex: 1 1 160px; } .who strong { display: block; font-size: 15px; } .who span { font-size: 13px; color: var(--muted2); }
  .pickwhat { flex: 1 1 260px; }
  .end { justify-content: flex-end; gap: 10px; }
</style>
