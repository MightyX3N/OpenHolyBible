<script>
  import Logo from './Logo.svelte';
  import { route, navigate } from '../lib/router.svelte.js';
  import { session, refresh } from '../lib/session.svelte.js';
  import { post } from '../lib/api.js';
  import { t } from '../lib/i18n.js';
  // compact: only the account button (its menu then also holds the main links), for pages with their own header on phones
  let { compact = false } = $props();
  let open = $state(false);
  const items = $derived([
    { label: t('Read'), href: '/read' },
    { label: t('Translations'), href: '/translations' },
    ...(session.user?.effective?.features?.pdfUpload && !session.user?.isChild ? [{ label: t('Upload'), href: '/upload' }] : []),
    ...(!session.user?.isChild ? [{ label: t('Settings'), href: '/settings' }] : []),
    // the apps have no server to run: their few server settings (Bible sources) are under Settings
    ...(session.user?.role === 'admin' && !session.status?.app ? [{ label: t('Admin'), href: '/admin/users' }] : []),
  ]);
  const active = (h) => route.path === h || (h === '/read' && route.path === '/library') || (h !== '/read' && route.path.startsWith(h.split('/').slice(0, 2).join('/')));
  async function logout() { await post('/api/logout'); await refresh(); navigate('/login'); }
</script>
{#snippet account()}
  <div class="me">
    <button type="button" class="av" style="background:{session.user?.avatarColor}" aria-label={t('Account: {name}', { name: session.user?.displayName })} aria-expanded={open} onclick={() => (open = !open)}>{session.user?.displayName?.[0]?.toUpperCase()}</button>
    {#if open}
      <div class="menu" role="menu">
        <p>{session.user?.displayName}</p>
        {#if compact}{#each items as it}<a href={it.href} role="menuitem" onclick={() => (open = false)}>{it.label}</a>{/each}{/if}
        {#if !session.user?.isChild}<a href="/settings" role="menuitem" onclick={() => (open = false)}>{t('My settings')}</a>{/if}
        {#if session.user?.profiles > 1}<a href="/who?next={encodeURIComponent(route.path)}" role="menuitem" onclick={() => (open = false)}>{t('Switch profile')}</a>{/if}
        {#if !session.user?.isChild}<a href="/family" role="menuitem" onclick={() => (open = false)}>{t('Profiles')}</a>{/if}
        <button type="button" role="menuitem" onclick={logout}>{t('Log out')}</button>
      </div>
    {/if}
  </div>
{/snippet}
{#if compact}{@render account()}{:else}
<header class="top">
  <a href="/read" class="brand"><Logo /><span>{session.status?.serverName || 'OpenHolyBible'}</span></a>
  <nav aria-label="Main">
    {#each items as it}<a href={it.href} class:on={active(it.href)} aria-current={active(it.href) ? 'page' : undefined}>{it.label}</a>{/each}
  </nav>
  {@render account()}
</header>
{/if}
<style>
  .top { display: flex; align-items: center; gap: 24px; flex-wrap: wrap; padding: 14px var(--pad); background: var(--paper); border-bottom: 1px solid var(--line2); position: relative; z-index: 20; }
  .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--ink); }
  .brand span { font-family: var(--serif); font-size: 21px; font-weight: 600; }
  nav { display: flex; gap: 20px; flex-wrap: wrap; }
  nav a { text-decoration: none; font-size: 14px; padding: 6px 2px; color: var(--muted); border-bottom: 2px solid transparent; }
  nav a.on { font-weight: 600; color: var(--ink); border-bottom-color: var(--accent); }
  .me { margin-left: auto; position: relative; z-index: 30; }
  .av { width: 40px; height: 40px; border-radius: 50%; border: 0; color: #fff; font: 600 15px var(--sans); cursor: pointer; }
  .menu { position: absolute; right: 0; top: 48px; background: var(--field); border: 1px solid var(--line2); border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.15); padding: 6px; min-width: 200px; display: flex; flex-direction: column; }
  .menu p { margin: 6px 10px 8px; font-weight: 600; font-size: 14px; }
  .menu a, .menu button { text-align: left; padding: 10px; min-height: 44px; border-radius: 6px; background: none; border: 0; color: var(--ink); text-decoration: none; font-size: 14px; cursor: pointer; }
  .menu a:hover, .menu button:hover { background: var(--paper2); }
</style>
