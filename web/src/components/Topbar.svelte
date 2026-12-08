<script>
  // The app frame: a sidebar on wide screens, tabs at the bottom on narrow ones. Every page shows it.
  import { onMount, onDestroy } from 'svelte';
  import Logo from './Logo.svelte';
  import Icon from '../lib/Icon.svelte';
  import { route, navigate } from '../lib/router.svelte.js';
  import { session, refresh } from '../lib/session.svelte.js';
  import { post } from '../lib/api.js';
  import { t } from '../lib/i18n.js';

  let open = $state(false);
  const kid = $derived(!!session.user?.isChild);
  const main = $derived([
    { label: t('Library'), href: '/library', icon: 'library', match: ['/library', '/read'] },
    { label: t('Search'), href: '/search', icon: 'search' },
    { label: t('Bookmarks'), href: '/bookmarks', icon: 'bookmark' },
    ...(session.user?.effective?.features?.pdfUpload && !kid ? [{ label: t('Add a book'), href: '/upload', icon: 'plus' }] : []),
  ]);
  const manage = $derived([
    ...(!kid ? [{ label: t('Bibles'), href: '/translations', icon: 'book' }] : []),
    ...(!kid ? [{ label: t('Profiles'), href: '/family', icon: 'users', match: ['/family', '/profiles'] }] : []),
    ...(!kid ? [{ label: t('Settings'), href: '/settings', icon: 'settings' }] : []),
    // the apps have no server to run: their few server settings (Bible sources) are under Settings
    ...(session.user?.role === 'admin' && !session.status?.app ? [{ label: t('Admin'), href: '/admin/users', icon: 'shield', match: ['/admin'] }] : []),
  ]);
  const isOn = (it) => (it.match || [it.href]).some((m) => route.path === m || route.path.startsWith(`${m}/`));
  const meOn = $derived(['/me', '/settings', '/family', '/translations', '/upload', '/profiles'].some((m) => route.path === m || route.path.startsWith(`${m}/`)) || route.path.startsWith('/admin'));
  async function logout() { await post('/api/logout'); await refresh(); navigate('/login'); }
  onMount(() => document.body.classList.add('shell'));
  onDestroy(() => document.body.classList.remove('shell'));
</script>

<svelte:window onclick={(e) => { if (open && !e.target.closest?.('.who')) open = false; }} />

<aside class="side" aria-label={t('Main')}>
  <a href="/library" class="brand"><Logo /><span>{session.status?.serverName || 'OpenHolyBible'}</span></a>
  <nav>
    {#each main as it}<a href={it.href} class="nav" class:on={isOn(it)} aria-current={isOn(it) ? 'page' : undefined}><Icon name={it.icon} />{it.label}</a>{/each}
    {#if manage.length}<p class="navh">{session.status?.app ? t('This device') : t('Manage')}</p>{/if}
    {#each manage as it}<a href={it.href} class="nav" class:on={isOn(it)} aria-current={isOn(it) ? 'page' : undefined}><Icon name={it.icon} />{it.label}</a>{/each}
  </nav>
  <div class="who">
    <button type="button" class="me" aria-expanded={open} onclick={() => (open = !open)}>
      <span class="av" style="background:{session.user?.avatarColor}">{session.user?.displayName?.[0]?.toUpperCase()}</span>
      <span class="mt"><b>{session.user?.displayName}</b><span>{session.user?.profiles > 1 ? t('Switch profile') : t('Your account')}</span></span>
      <Icon name="up" size={16} />
    </button>
    {#if open}
      <div class="menu" role="menu">
        {#if session.user?.profiles > 1}<a href="/who?next={encodeURIComponent(route.path)}" role="menuitem">{t('Switch profile')}</a>{/if}
        {#if !session.status?.app}<button type="button" role="menuitem" onclick={logout}>{t('Log out')}</button>{/if}
      </div>
    {/if}
  </div>
</aside>

<nav class="tabs" aria-label={t('Main')}>
  {#each main.filter((x) => x.href !== '/upload') as it}
    <a href={it.href} class="tab" class:on={isOn(it)} aria-current={isOn(it) ? 'page' : undefined}><Icon name={it.icon} size={25} />{it.label}</a>
  {/each}
  <a href="/me" class="tab" class:on={meOn} aria-current={route.path === '/me' ? 'page' : undefined}>
    <span class="tav" style="background:{session.user?.avatarColor}">{session.user?.displayName?.[0]?.toUpperCase()}</span>{session.user?.displayName}</a>
</nav>

<style>
  .side { position: fixed; left: 0; top: 0; bottom: 0; width: var(--side); z-index: 50; background: var(--paper2); border-right: 1px solid var(--line2); display: flex; flex-direction: column; padding: 20px 14px 14px; gap: 2px; overflow-y: auto; }
  .brand { display: flex; align-items: center; gap: 10px; padding: 4px 10px 22px; text-decoration: none; color: var(--ink); }
  .brand span { font: 700 16px/1.2 var(--sans); letter-spacing: -.01em; }
  .side nav { display: flex; flex-direction: column; gap: 2px; }
  .nav { display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 0 12px; border-radius: 10px; text-decoration: none; color: var(--muted); font: 500 15px var(--sans); }
  .nav :global(svg) { color: var(--muted2); flex: none; }
  .nav:hover { background: var(--line3); color: var(--ink); }
  .nav.on { background: var(--paper); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.06); }
  .nav.on :global(svg) { color: var(--accent); }
  .navh { margin: 0; padding: 20px 12px 6px; font: 600 11px var(--sans); letter-spacing: .08em; text-transform: uppercase; color: var(--muted2); }
  .who { margin-top: auto; position: relative; padding-top: 12px; }
  .me { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; background: var(--paper); border: 0; cursor: pointer; text-align: left; color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.05); }
  .me :global(svg) { color: var(--muted2); }
  .av, .tav { width: 34px; height: 34px; border-radius: 50%; color: #fff; display: flex; align-items: center; justify-content: center; font: 600 15px var(--sans); flex: none; }
  .mt { flex: 1; min-width: 0; } .mt b { display: block; font: 600 14px var(--sans); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .mt span { font-size: 12px; color: var(--muted2); }
  .menu { position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); background: var(--paper); border-radius: 14px; box-shadow: 0 10px 30px rgba(0,0,0,.18); padding: 6px; display: flex; flex-direction: column; }
  .menu a, .menu button { text-align: left; padding: 10px 12px; min-height: 44px; border-radius: 10px; background: none; border: 0; color: var(--ink); text-decoration: none; font: 500 14px var(--sans); cursor: pointer; display: flex; align-items: center; }
  .menu a:hover, .menu button:hover { background: var(--bg); }
  .tabs { display: none; }
  @media (max-width: 899px) {
    .side { display: none; }
    .tabs { display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; height: calc(var(--tabs) + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom);
      background: var(--paper); background: color-mix(in srgb, var(--paper) 94%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-top: 1px solid var(--line2); }
    .tab { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; text-decoration: none; color: var(--muted2); font: 500 11px var(--sans); }
    .tab.on { color: var(--accent); }
    .tav { width: 25px; height: 25px; font-size: 12px; }
    .tab.on .tav { box-shadow: 0 0 0 2px var(--paper), 0 0 0 3.5px var(--accent); }
    .tab { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  }
</style>
