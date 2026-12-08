<script>
  import { onMount } from 'svelte';
  import AuthLayout from '../components/AuthLayout.svelte';
  import { get, post } from '../lib/api.js';
  import { refresh } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';
  let { code } = $props();
  let inv = $state(null); let error = $state(''); let busy = $state(false);
  let f = $state({ displayName: '', username: '', password: '', password2: '' });
  onMount(async () => { try { inv = await get(`/api/invites/${encodeURIComponent(code)}`); } catch (e) { error = e.message; } });
  const days = $derived(inv?.expiresAt ? Math.max(1, Math.round((inv.expiresAt - Date.now()) / 86400e3)) : null);
  async function submit(e) {
    e.preventDefault(); error = '';
    if (f.password !== f.password2) { error = t('The two passwords are not the same.'); return; }
    busy = true;
    try { await post(`/api/invites/${encodeURIComponent(code)}/accept`, f); await refresh(); navigate('/library', { replace: true }); }
    catch (err) { error = err.message; } finally { busy = false; }
  }
</script>
<AuthLayout>
  {#if inv}
    <div class="notice" style="align-items:center">
      <span class="avatar" style="width:40px;height:40px;background:var(--accent)">{inv.by?.[0] || '·'}</span>
      <span>{@html t('<strong>{by}</strong> invited you to <strong>{server}</strong>.', { by: inv.by || t('An admin'), server: inv.serverName })}<br><span style="color:var(--muted2)">{inv.once ? t('This invite works once') : t('This invite can be used again')}{days ? ` ${t('and expires in {n} days.', { n: days })}` : '.'}</span></span>
    </div>
    <div><h1 class="title">{t('Join {server}', { server: inv.serverName })}</h1><p class="sub">{t('Pick a name and password for your profile.')}</p></div>
    <form onsubmit={submit} style="display:flex;flex-direction:column;gap:16px">
      <div class="grid" style="--min:190px;gap:14px">
        <label class="field">{t('Display name')}<input class="input" bind:value={f.displayName} placeholder={t('Your name')}></label>
        <label class="field">{t('Username')}<input class="input" bind:value={f.username} placeholder="username" autocapitalize="none" required></label>
        <label class="field">{t('Password')}<input class="input" type="password" bind:value={f.password} autocomplete="new-password" required></label>
        <label class="field">{t('Repeat password')}<input class="input" type="password" bind:value={f.password2} autocomplete="new-password" required></label>
      </div>
      <label class="field">{t('Invite code')}<input class="input" value={inv.code} readonly style="background:var(--field-ro)"></label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="btn" disabled={busy}>{t('Join and start reading')}</button>
    </form>
  {:else if error}
    <h1 class="title">{t('Invite not working')}</h1><p class="error">{error}</p><a class="btn2" href="/login">{t('Go to log in')}</a>
  {/if}
</AuthLayout>
