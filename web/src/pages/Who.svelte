<script>
  // "Who's reading?": the profiles of this account, and the PIN pad for a profile that has a PIN.
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import Logo from '../components/Logo.svelte';
  import { get, post } from '../lib/api.js';
  import { session, refresh } from '../lib/session.svelte.js';
  import { navigate, route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let profiles = $state([]); let error = $state(''); let picked = $state(null); let pin = $state(''); let busy = $state(false);

  onMount(async () => { try { profiles = await get('/api/account/profiles'); } catch (e) { error = e.message; } });

  const next = () => route.query.get('next') || '/library';
  async function open(p) {
    error = '';
    if (p.hasPin && !p.current) { picked = p; pin = ''; return; }
    await go(p, '');
  }
  async function go(p, code) {
    busy = true;
    try { await post('/api/account/switch', { id: p.id, pin: code }); await refresh(); navigate(next()); }
    catch (e) { error = e.message; pin = ''; } finally { busy = false; }
  }
  function key(k) {
    error = '';
    if (k === 'del') { pin = pin.slice(0, -1); return; }
    if (pin.length >= 4) return;
    pin += k;
    if (pin.length === 4) go(picked, pin);
  }
  function onKey(e) {
    if (!picked) return;
    if (/^\d$/.test(e.key)) key(e.key);
    else if (e.key === 'Backspace') key('del');
    else if (e.key === 'Escape') picked = null;
  }
  const canManage = $derived(!session.user?.isChild);
</script>

<svelte:window onkeydown={onKey} />

<div class="who">
  {#if !picked}
    <main class="pick">
      <Logo size={40} />
      <h1>{t("Who's reading?")}</h1>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <ul>
        {#each profiles as p (p.id)}
          <li><button type="button" onclick={() => open(p)} disabled={busy}>
            <span class="av" style="background:{p.avatarColor}">{p.displayName[0]?.toUpperCase()}{#if p.hasPin}<span class="lock" aria-label={t('Has a PIN')}><Icon name="lock" size={15} /></span>{/if}</span>
            <strong>{p.displayName}</strong>
            <span class="sub">{p.isChild ? t('Kids') : p.lastRead || ''}</span>
          </button></li>
        {/each}
        {#if canManage}
          <li><a href="/profiles/new" class="add"><span class="av dash"><Icon name="plus" size={34} /></span><strong>{t('Add profile')}</strong></a></li>
        {/if}
      </ul>
      {#if profiles.some((p) => p.hasPin)}<p class="note"><Icon name="lock" size={13} /> {t('Profiles with a lock ask for their PIN.')}</p>{/if}
      {#if canManage}<a href="/family" class="btn2">{t('Manage profiles')}</a>{/if}
      {#if session.status?.app}
        <p class="note">{#if session.status.app.connected}{t('Connected to {name}', { name: session.status.app.server.name })}{:else}{t('On this device only')}{#if canManage} · <a href="/connect">{t('Connect to a server')}</a>{/if}{/if}</p>
      {/if}
    </main>
  {:else}
    <main class="pinpad">
      <span class="av big" style="background:{picked.avatarColor}">{picked.displayName[0]?.toUpperCase()}</span>
      <h1 class="name">{picked.displayName}</h1>
      <p class="note">{t('Enter your PIN')}</p>
      <div class="dots" aria-label={t('{n} of 4 digits', { n: pin.length })}>{#each [0, 1, 2, 3] as i}<span class:on={i < pin.length}></span>{/each}</div>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="keys">
        {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as k}<button type="button" onclick={() => key(k)} disabled={busy}>{k}</button>{/each}
        <span></span><button type="button" onclick={() => key('0')} disabled={busy}>0</button>
        <button type="button" class="del" aria-label={t('Delete')} onclick={() => key('del')}>⌫</button>
      </div>
      <p class="forgot">{t('Forgot PIN? Ask the account owner to reset it')}</p>
      <button type="button" class="back" onclick={() => { picked = null; error = ''; }}>{t('Back to profiles')}</button>
    </main>
  {/if}
</div>

<style>
  .who { min-height: 100vh; background: var(--bg); display: flex; justify-content: center; }
  main { width: 100%; max-width: 760px; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; }
  .pick { padding: clamp(40px, 8vh, 80px) 20px 24px; gap: 22px; }
  h1 { margin: 0; text-align: center; font: 700 32px/1.15 var(--sans); letter-spacing: -.02em; }
  ul { list-style: none; margin: 0; padding: 0; width: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 14px 6px; }
  li > button, li > a { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 6px; background: none; border: 0; color: var(--ink); text-decoration: none; cursor: pointer; font: inherit; border-radius: 14px; }
  li > button:hover .av, li > a:hover .av, li > button:focus-visible .av { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--ink); }
  strong { font-size: 15px; }
  .sub { font-size: 12px; color: var(--muted2); min-height: 1em; }
  .av { position: relative; width: 92px; height: 92px; border-radius: 50%; color: #fff; display: flex; align-items: center; justify-content: center; font: 600 39px var(--sans); }
  .av.dash { background: none; border: 2px dashed var(--line); color: var(--muted); box-sizing: border-box; }
  .add { color: var(--muted) !important; }
  .lock { position: absolute; right: -4px; bottom: -4px; width: 30px; height: 30px; border-radius: 50%; background: var(--paper); border: 1.5px solid var(--line); color: var(--muted); display: flex; align-items: center; justify-content: center; }
  .note { margin: 0; text-align: center; font-size: 13px; color: var(--muted2); display: flex; align-items: center; gap: 4px; }
  .pinpad { max-width: 380px; padding: clamp(40px, 8vh, 64px) 28px 28px; gap: 16px; }
  .av.big { width: 88px; height: 88px; font-size: 37px; }
  .name { font: 600 20px var(--sans); }
  .dots { display: flex; gap: 16px; padding: 6px 0 10px; }
  .dots span { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line); box-sizing: border-box; }
  .dots span.on { background: var(--ink); border-color: var(--ink); }
  .keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; width: 100%; }
  .keys button { height: 64px; border-radius: 50%; width: 64px; justify-self: center; border: 0; background: var(--paper); box-shadow: var(--shadow); font: 500 24px var(--sans); color: var(--ink); cursor: pointer; }
  .keys button:active { background: var(--paper2); }
  .keys .del { background: transparent; }
  .forgot { margin: auto 0 0; padding-top: 18px; font-size: 14px; color: var(--accent); text-align: center; }
  .back { font-size: 14px; color: var(--muted); background: none; border: 0; text-decoration: underline; cursor: pointer; padding: 8px; min-height: 44px; }
</style>
