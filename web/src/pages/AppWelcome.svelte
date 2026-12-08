<script>
  // First start of the app: use it on this device only, or connect to a server.
  import Logo from '../components/Logo.svelte';
  import Icon from '../lib/Icon.svelte';
  import { post } from '../lib/api.js';
  import { refresh } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t, uiLang } from '../lib/i18n.js';

  let busy = $state(false); let error = $state('');
  async function start(then) {
    busy = true; error = '';
    try { await post('/api/app/setup', { language: uiLang() }); await refresh(); navigate(then); }
    catch (e) { error = e.message; } finally { busy = false; }
  }
</script>

<div class="wrap">
  <main>
    <div class="hello"><Logo size={56} />
      <h1>{t('Welcome to OpenHolyBible')}</h1>
      <p>{t('Read the Bible and your own books with page turns, bookmarks and notes.')}</p></div>
    <h2>{t('How do you want to use it?')}</h2>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button type="button" class="choice primary" disabled={busy} onclick={() => start('/profiles/new?first=1')}>
      <span class="ic"><Icon name="device" size={22} /></span>
      <span><strong>{t('On this device only')}</strong><span class="d">{t('Everything stays on this device. Download Bibles, add your own books, make profiles for your family. No account needed.')}</span></span>
    </button>
    <button type="button" class="choice" disabled={busy} onclick={() => start('/profiles/new?first=1&then=connect')}>
      <span class="ic"><Icon name="server" size={22} /></span>
      <span><strong>{t('Connect to a server')}</strong><span class="d">{t('Use an OpenHolyBible server for the AI helper, AI voices, shared books, and to keep your place in sync on all your devices.')}</span></span>
    </button>
    <p class="foot">{t('You can connect to a server later in Settings. Your profiles and reading come along.')}</p>
  </main>
</div>

<style>
  .wrap { min-height: 100vh; background: var(--paper); display: flex; justify-content: center; }
  main { width: 100%; max-width: 520px; padding: clamp(40px, 8vh, 72px) 22px 26px; box-sizing: border-box; display: flex; flex-direction: column; gap: 18px; }
  .hello { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
  h1 { margin: 0; font-family: var(--serif); font-weight: 500; font-size: 34px; line-height: 1.1; }
  .hello p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted2); }
  h2 { margin: 10px 0 0; font-size: 15px; font-weight: 600; }
  .choice { display: flex; gap: 14px; align-items: flex-start; padding: 16px; border-radius: 12px; background: var(--field); border: 1.5px solid var(--line); color: var(--ink); text-align: left; font: inherit; cursor: pointer; }
  .choice.primary { background: var(--accent); border: 0; color: #fff; }
  .choice .ic { flex: none; width: 40px; height: 40px; border-radius: 10px; background: var(--paper2); display: flex; align-items: center; justify-content: center; color: var(--ink); }
  .choice.primary .ic { background: rgba(255,255,255,.14); color: #fff; }
  .choice > span:last-child { display: flex; flex-direction: column; gap: 4px; }
  .choice strong { font-size: 16px; }
  .d { font-size: 13px; line-height: 1.45; color: var(--muted2); }
  .choice.primary .d { color: #F1DCD6; }
  .foot { margin: auto 0 0; font-size: 12px; line-height: 1.5; color: var(--muted2); text-align: center; }
</style>
