<script>
  import { onMount } from 'svelte';
  import AuthLayout from '../components/AuthLayout.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get, post } from '../lib/api.js';
  import { refresh, session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let profiles = $state(null);
  let picked = $state(null); // profile or 'other'
  let username = $state(''); let password = $state(''); let remember = $state(true);
  let error = $state(''); let busy = $state(false);
  onMount(async () => {
    try { const p = await get('/api/profiles'); profiles = p.enabled ? p.profiles : []; } catch { profiles = []; }
    if (profiles.length) picked = profiles.find((p) => p.username === localStorageGet('ohb:last')) || profiles[0];
  });
  function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
  function choose(p) { picked = p; error = ''; password = ''; }
  const usingPicker = $derived(profiles?.length && picked && picked !== 'other');
  async function submit(e) {
    e.preventDefault(); error = ''; busy = true;
    const u = usingPicker ? picked.username : username;
    try {
      await post('/api/login', usingPicker && picked.isChild ? { username: u, pin: password, remember } : { username: u, password, remember });
      try { localStorage.setItem('ohb:last', u); } catch {}
      await refresh(); navigate('/library', { replace: true });
    } catch (err) { error = err.message; } finally { busy = false; }
  }
</script>
<AuthLayout>
  {#if profiles === null}
    <p class="note">{t('Loading…')}</p>
  {:else if profiles.length}
    <div><h1 class="title">{t("Who's reading?")}</h1><p class="sub">{t('Pick your profile. Each one opens where that person stopped reading.')}</p></div>
    <div class="grid" style="--min:120px">
      {#each profiles as p (p.username)}
        <button type="button" class="prof" aria-pressed={picked === p} onclick={() => choose(p)}>
          <span class="pa" style="background:{p.avatarColor}">{p.displayName[0]?.toUpperCase()}</span>
          <span class="pn">{p.displayName}</span>
          {#if p.isChild}<span class="pl"><span class="badge b-cc">{t('Kids')}</span> PIN</span>{:else}<span class="pl">{p.lastRead || t('Not started')}</span>{/if}
        </button>
      {/each}
      <button type="button" class="prof other" aria-pressed={picked === 'other'} onclick={() => choose('other')}><Icon name="plus" size={26} />{t('Other account')}</button>
    </div>
  {:else}
    <div><h1 class="title">{t('Log in')}</h1><p class="sub">{session.status?.serverName}</p></div>
  {/if}

  {#if profiles !== null}
    <form onsubmit={submit} style="display:flex;flex-direction:column;gap:16px">
      {#if !usingPicker}
        <label class="field">{t('Username')}<input class="input" bind:value={username} autocomplete="username" autocapitalize="none" required></label>
      {/if}
      {#if usingPicker && picked.isChild}
        <label class="field">{t('PIN for {name}', { name: picked.displayName })}<input class="input" type="password" inputmode="numeric" maxlength="4" bind:value={password} autocomplete="off" required></label>
      {:else}
        <label class="field">{usingPicker ? t('Password for {name}', { name: picked.displayName }) : t('Password')}<input class="input" type="password" bind:value={password} autocomplete="current-password" required></label>
      {/if}
      <label class="check"><input type="checkbox" bind:checked={remember}>{t('Keep me logged in on this device')}</label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="btn" disabled={busy}>{t('Log in')}</button>
    </form>
    {#if session.status?.mode === 'public'}
      <p style="margin:0;font-size:14px;color:var(--muted);text-align:center">{t('New here?')} <a href="/signup">{t('Sign up')}</a></p>
    {/if}
  {/if}
</AuthLayout>
<style>
  .prof { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 10px; border-radius: 12px; border: 1.5px solid var(--line); background: var(--field); cursor: pointer; min-height: 44px; color: var(--ink); }
  .prof[aria-pressed='true'] { border: 2px solid var(--accent); }
  .prof.other { border-style: dashed; justify-content: center; background: transparent; color: var(--muted); font-size: 14px; }
  .pa { width: 52px; height: 52px; border-radius: 50%; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 600; font-size: 20px; }
  .pn { font-weight: 600; font-size: 15px; } .pl { font-size: 12px; color: var(--muted2); display: flex; gap: 4px; align-items: center; }
</style>
