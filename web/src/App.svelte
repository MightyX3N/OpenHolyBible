<script>
  import { onMount } from 'svelte';
  import { route, navigate, match } from './lib/router.svelte.js';
  import { session, refresh } from './lib/session.svelte.js';
  import Setup from './pages/Setup.svelte';
  import Signup from './pages/Signup.svelte';
  import Invite from './pages/Invite.svelte';
  import Login from './pages/Login.svelte';
  import Reader from './pages/Reader.svelte';
  import Library from './pages/Library.svelte';
  import Search from './pages/Search.svelte';
  import Bookmarks from './pages/Bookmarks.svelte';
  import Me from './pages/Me.svelte';
  import Who from './pages/Who.svelte';
  import { t } from './lib/i18n.js';
  import AppWelcome from './pages/AppWelcome.svelte';
  import ProfileNew from './pages/ProfileNew.svelte';
  import Connect from './pages/Connect.svelte';
  import Translations from './pages/Translations.svelte';
  import Upload from './pages/Upload.svelte';
  import Settings from './pages/Settings.svelte';
  import Family from './pages/Family.svelte';
  import AdminUsers from './pages/admin/Users.svelte';
  import AdminSources from './pages/admin/Sources.svelte';
  import AdminAudio from './pages/admin/Audio.svelte';
  import AdminGroups from './pages/admin/Groups.svelte';
  import AdminApi from './pages/admin/Api.svelte';

  let error = $state('');
  onMount(async () => { try { await refresh(); } catch (e) { error = e.message; } });

  const PUBLIC = ['/login', '/signup', '/setup'];
  const view = $derived.by(() => {
    if (!session.loaded) return { c: null };
    const s = session.status;
    const p = route.path;
    if (!s.setupDone) return { c: s.app ? AppWelcome : Setup };
    let m;
    if ((m = match('/join/:code', p))) return { c: Invite, props: { code: m.code } };
    if (!session.user) {
      if (s.app) return { c: null, closed: true }; // the app opens itself with its own key
      if (p === '/signup' && s.mode === 'public') return { c: Signup };
      return { c: Login };
    }
    if (p === '/who') return { c: Who };
    if (p === '/profiles/new') return { c: ProfileNew };
    // an account with several profiles asks who is reading first
    if (session.user.chooseProfile && p !== '/family' && p !== '/profiles/new') return { redirect: `/who?next=${encodeURIComponent(p === '/' || PUBLIC.includes(p) ? '/library' : p + (location.search || ''))}` };
    if (p === '/' || PUBLIC.includes(p)) return { redirect: '/library' };
    if (p === '/read') return { c: Reader };
    if (p === '/library') return { c: Library };
    if (p === '/search') return { c: Search };
    if (p === '/bookmarks') return { c: Bookmarks };
    if (p === '/me') return { c: Me };
    if (p === '/connect' && s.app) return { c: Connect };
    if (p === '/translations') return { c: Translations };
    if (p === '/upload') return { c: Upload };
    if ((m = match('/upload/:id', p))) return { c: Upload, props: { id: m.id } };
    if (p === '/settings') return { c: Settings };
    if (p === '/family') return { c: Family };
    if (p.startsWith('/admin') && session.user.role !== 'admin') return { redirect: '/library' };
    if (p === '/admin' || p === '/admin/users') return { c: AdminUsers };
    if (p === '/admin/sources') return { c: AdminSources };
    if (p === '/admin/audio') return { c: AdminAudio };
    if (p === '/admin/groups') return { c: AdminGroups };
    if (p === '/admin/api') return { c: AdminApi };
    return { redirect: '/library' };
  });
  $effect(() => { if (view.redirect) navigate(view.redirect, { replace: true }); });
</script>

{#if error}
  <p class="error" style="margin:24px">{error}</p>
{:else if view.c}
  {@const C = view.c}
  <C {...(view.props || {})} />
{:else if view.closed}
  <p class="note" style="margin:48px 24px;text-align:center">{t('Close OpenHolyBible and open it again.')}</p>
{/if}
