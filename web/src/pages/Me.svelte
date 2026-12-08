<script>
  // Phones: the last tab. You, your profiles, settings and everything to manage.
  import Topbar from '../components/Topbar.svelte';
  import Icon from '../lib/Icon.svelte';
  import { session, refresh } from '../lib/session.svelte.js';
  import { navigate } from '../lib/router.svelte.js';
  import { post } from '../lib/api.js';
  import { t } from '../lib/i18n.js';
  const kid = $derived(!!session.user?.isChild);
  const rows = $derived([
    ...(session.user?.effective?.features?.pdfUpload && !kid ? [{ href: '/upload', icon: 'plus', label: t('Add a book'), sub: t('EPUB, Bible files or PDF') }] : []),
    ...(!kid ? [{ href: '/translations', icon: 'book', label: t('Bibles'), sub: t('Get Bibles from the free catalogue') }] : []),
    ...(!kid ? [{ href: '/family', icon: 'users', label: t('Profiles'), sub: t('Everyone who reads with this account') }] : []),
    ...(!kid ? [{ href: '/settings', icon: 'settings', label: t('Settings'), sub: t('Reading, AI helper, read aloud') }] : []),
    ...(session.user?.role === 'admin' && !session.status?.app ? [{ href: '/admin/users', icon: 'shield', label: t('Admin'), sub: t('People, sources, voices and groups') }] : []),
  ]);
  async function logout() { await post('/api/logout'); await refresh(); navigate('/login'); }
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <div class="you">
      <span class="av" style="background:{session.user?.avatarColor}">{session.user?.displayName?.[0]?.toUpperCase()}</span>
      <div><h1 class="title">{session.user?.displayName}</h1><p class="note">{session.status?.serverName || 'OpenHolyBible'}</p></div>
    </div>
    {#if session.user?.profiles > 1}<a class="btn2 solid sw" href="/who?next=%2Flibrary">{t('Switch profile')}</a>{/if}
    {#if rows.length}
      <div class="list">
        {#each rows as r}<a class="lrow" href={r.href}><span class="ic"><Icon name={r.icon} /></span><span class="lt"><b>{r.label}</b><span>{r.sub}</span></span><span class="chev"><Icon name="next" size={18} /></span></a>{/each}
      </div>
    {/if}
    {#if !session.status?.app}<div class="list"><button type="button" class="lrow out" onclick={logout}><span class="ic"><Icon name="logout" /></span><span class="lt"><b>{t('Log out')}</b></span></button></div>{/if}
  </main>
</div>

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .page-main { max-width: 720px; }
  .you { display: flex; align-items: center; gap: 16px; }
  .av { width: 64px; height: 64px; border-radius: 50%; color: #fff; display: flex; align-items: center; justify-content: center; font: 600 26px var(--sans); flex: none; }
  .sw { align-self: flex-start; }
  .ic { width: 34px; height: 34px; border-radius: 9px; background: var(--fill); color: var(--accent); display: flex; align-items: center; justify-content: center; flex: none; }
  .out b { color: var(--accent); }
</style>
