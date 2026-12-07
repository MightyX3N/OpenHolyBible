<script>
  import Topbar from './Topbar.svelte';
  import { route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';
  let { children, active } = $props();
  const items = [
    ['users', 'Users & invites', '/admin/users'], ['sources', 'Sources & API keys', '/admin/sources'], ['ai', 'AI', '/admin/sources#ai'],
    ['audio', 'Read aloud', '/admin/audio'], ['groups', 'Groups & limits', '/admin/groups'], ['api', 'API & webhooks', '/admin/api'],
    ['uploads', 'Uploads', '/admin/sources#uploads'], ['server', 'Server', '/admin/sources#server'],
  ];
</script>
<div class="app"><Topbar />
  <main class="page-main">
    <h1 class="title">{t('Admin')}</h1>
    <div class="row" style="align-items:flex-start;gap:24px">
      <nav aria-label={t('Admin')}>
        {#each items as [id, label, href]}<a {href} class:on={active === id} aria-current={active === id ? 'page' : undefined}
          onclick={() => { if (href.includes('#') && route.path === href.split('#')[0]) setTimeout(() => document.getElementById(href.split('#')[1])?.scrollIntoView({ behavior: 'smooth' }), 0); }}>{t(label)}</a>{/each}
      </nav>
      <div class="content">{@render children()}</div>
    </div>
  </main>
</div>
<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  nav { flex: 1 1 200px; display: flex; flex-direction: column; gap: 4px; }
  nav a { text-decoration: none; font-size: 14px; padding: 10px 14px; min-height: 44px; display: flex; align-items: center; border-radius: 8px; color: var(--ink); font-weight: 500; }
  nav a:hover { background: var(--paper2); color: var(--ink); }
  nav a.on { background: var(--accent); color: #fff; font-weight: 600; }
  .content { flex: 999 1 600px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
  @media (max-width: 860px) { nav { flex-direction: row; flex-wrap: wrap; flex-basis: 100%; } }
</style>
