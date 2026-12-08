<script>
  import AuthLayout from '../components/AuthLayout.svelte';
  import { post } from '../lib/api.js';
  import { refresh, session } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { t, LANGUAGES } from '../lib/i18n.js';
  let f = $state({ displayName: '', username: '', password: '', password2: '', email: '', language: session.status?.language || 'en' });
  let error = $state(''); let busy = $state(false); let pending = $state(false);
  async function submit(e) {
    e.preventDefault(); error = '';
    if (f.password !== f.password2) { error = t('The two passwords are not the same.'); return; }
    busy = true;
    try {
      const r = await post('/api/signup', f);
      if (r.pending) pending = true; else { await refresh(); navigate('/library'); }
    } catch (err) { error = err.message; } finally { busy = false; }
  }
</script>
<AuthLayout>
  {#if pending}
    <h1 class="title">{t('Thanks for signing up')}</h1>
    <p class="okbox">{t('An admin needs to approve your account. You can log in once you are approved.')}</p>
    <a class="btn" href="/login">{t('Back to log in')}</a>
  {:else}
    <div><h1 class="title">{t('Create your account')}</h1><p class="sub">{t('Your reading place, bookmarks, notes and settings are saved to your profile.')}</p></div>
    <form onsubmit={submit} style="display:flex;flex-direction:column;gap:16px">
      <div class="grid" style="--min:190px;gap:14px">
        <label class="field">{t('Display name')}<input class="input" bind:value={f.displayName} placeholder={t('Your name')} autocomplete="name"></label>
        <label class="field">{t('Username')}<input class="input" bind:value={f.username} placeholder="username" autocomplete="username" autocapitalize="none" required></label>
        <label class="field">{t('Password')}<input class="input" type="password" bind:value={f.password} autocomplete="new-password" required></label>
        <label class="field">{t('Repeat password')}<input class="input" type="password" bind:value={f.password2} autocomplete="new-password" required></label>
      </div>
      <label class="field">{t('Email')} <span class="hint">{t('(optional, for password reset)')}</span><input class="input" type="email" bind:value={f.email} placeholder="you@example.com"></label>
      <label class="field">{t('Language')}<select class="input" bind:value={f.language}>{#each LANGUAGES as l}<option value={l.code}>{l.name}</option>{/each}</select></label>
      {#if session.status?.approval}<p class="notice" role="note" style="margin:0;font-size:13px">{t('This server needs an admin to approve new accounts. You can log in once you are approved.')}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="btn" disabled={busy}>{t('Create account')}</button>
    </form>
    <p style="margin:0;font-size:14px;color:var(--muted);text-align:center">{t('Already have an account?')} <a href="/login">{t('Log in')}</a></p>
  {/if}
</AuthLayout>
