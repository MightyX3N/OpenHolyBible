<script>
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Seg from '../components/Seg.svelte';
  import Dialog from '../components/Dialog.svelte';
  import { get, post, put, del } from '../lib/api.js';
  import { session, refresh, applyTheme } from '../lib/session.svelte.js';
  // the apps: the connected server
  let conn = $state(null); let syncing = $state(false);
  async function loadConn() { if (session.status?.app) try { conn = await get('/api/app/connection'); } catch {} }
  $effect(() => { if (session.status?.app) loadConn(); });
  async function syncNow() { syncing = true; try { await post('/api/app/sync'); await loadConn(); } finally { syncing = false; } }
  async function disconnect() { if (!confirm(t('Disconnect from {name}? Everything stays on this device.', { name: conn.name }))) return; await post('/api/app/disconnect'); await loadConn(); await refresh(); }
  import { navigate } from '../lib/router.svelte.js';
  import { t, LANGUAGES, langName } from '../lib/i18n.js';

  const s = $derived(session.settings || {});
  let progress = $state(null); let translations = $state([]);
  let displayName = $state(session.user?.displayName || ''); let language = $state(session.user?.language || 'en');
  let pw = $state(null); let marks = $state(null); let marksMode = $state('all');
  let error = $state(''); let saved = $state('');

  onMount(async () => {
    try {
      [progress, translations] = await Promise.all([get('/api/progress'), get('/api/translations')]);
      translations = translations.filter((x) => x.status === 'ready' && x.readable);
    } catch (e) { error = e.message; }
  });
  async function set(patch) { session.settings = await put('/api/me/settings', patch); applyTheme(); }
  async function saveAccount() {
    try { await put('/api/me', { displayName, language }); await refresh(); saved = t('Saved'); setTimeout(() => (saved = ''), 2000); } catch (e) { error = e.message; }
  }
  async function changePw(e) {
    e.preventDefault();
    if (pw.next !== pw.next2) { pw.error = t('The two passwords are not the same.'); return; }
    try { await post('/api/me/password', { current: pw.current, next: pw.next }); pw = null; saved = t('Password changed'); } catch (err) { pw.error = err.message; }
  }
  async function everywhere() { if (!confirm(t('Log out on all devices, including this one?'))) return; await post('/api/logout-everywhere'); await refresh(); navigate('/login'); }
  async function openMarks(mode) { marksMode = mode; marks = await get('/api/bookmarks'); }
  const shownMarks = $derived(marks ? (marksMode === 'notes' ? marks.filter((m) => m.note || m.color) : marks) : []);
  const progressLabel = $derived.by(() => {
    if (!progress) return null;
    const tr = translations.find((x) => x.id === progress.translationId);
    return tr ? `${progress.book} ${progress.chapter} · ${tr.shortName}` : null;
  });
  let bookName = $state('');
  $effect(() => { if (progress?.translationId) get(`/api/translations/${encodeURIComponent(progress.translationId)}/books`).then((d) => { bookName = d.books.find((b) => b.id === progress.book)?.name || progress.book; }).catch(() => {}); });

  const THEMES = [
    { id: 'book', name: 'Light', edge: '#EFEDE8', page: '#FFFDF8', ink: '#B9B3AA' },
    { id: 'modern', name: 'Clean', edge: '#F1F3F5', page: '#FFFFFF', ink: '#C9CDD3' },
    { id: 'night', name: 'Night', edge: '#121110', page: '#22201D', ink: '#6E675E' },
  ];
  const ANSWER_LANGS = ['', 'en', 'da', 'de', 'nl', 'sv', 'nb', 'fr', 'es', 'pt', 'it', 'pl', 'uk'];
  const ln = langName;
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <h1 class="title">{t('Settings')}</h1>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if saved}<p class="okbox" role="status">{saved}</p>{/if}
    <div class="cols">
      <div class="col">
        <section class="card"><h2>{t('Reading')}</h2>
          <div class="themes" role="radiogroup" aria-label={t('Theme')}>
            {#each THEMES as th}
              <label class="theme" class:sel={(s.theme || 'book') === th.id}>
                <span class="prev" aria-hidden="true" style="background:{th.edge}"><span style="background:{th.page}"><i style="background:{th.ink};width:80%"></i><i style="background:{th.ink};width:90%"></i><i style="background:{th.ink};width:60%"></i></span></span>
                <span class="row" style="gap:6px;font-size:14px;font-weight:500"><input type="radio" name="theme" checked={(s.theme || 'book') === th.id} onchange={() => set({ theme: th.id })}>{t(th.name)}</span>
              </label>
            {/each}
          </div>
          <Seg label={t('Hide the bars while reading')} value={s.fullPage || 'touch'} options={[{ value: 'touch', label: t('Phones & tablets') }, { value: 'always', label: t('Always') }, { value: 'never', label: t('Never') }]} onchange={(v) => set({ fullPage: v })} />
          <p class="note" style="margin-top:-6px">{t('Only the page while you read. Tap the page to show the buttons again; with a mouse, move to the top or bottom edge or press Esc.')}</p>
          <Seg label={t('Page turn')} value={s.turn || 'curl'} options={[{ value: 'curl', label: t('3D page curl') }, { value: 'slide', label: t('Slide') }, { value: 'scroll', label: t('Scroll') }]} onchange={(v) => set({ turn: v })} />
          <Seg label={t('Pages side by side')} value={s.pages || 'auto'} options={[{ value: 'auto', label: t('Auto from screen') }, { value: 'one', label: t('One') }, { value: 'two', label: t('Two') }]} onchange={(v) => set({ pages: v })} />
          <label class="field">{t('Text size')}<input type="range" min="14" max="32" value={s.textSize || 19} onchange={(e) => set({ textSize: +e.target.value })} style="accent-color:var(--accent);min-height:32px"></label>
          <Seg label={t('Text font')} value={s.font || 'serif'} options={[{ value: 'serif', label: t('Serif') }, { value: 'sans', label: t('Sans') }]} onchange={(v) => set({ font: v })} />
        </section>
        <section class="card"><h2>{t('Read aloud')}</h2>
          <Seg label={t('Preferred voice')} value={s.preferHuman === false ? 'ai' : 'human'} options={[{ value: 'human', label: t('Human when available') }, { value: 'ai', label: t('Always AI') }]} onchange={(v) => set({ preferHuman: v === 'human' })} />
          <label class="field">{t('Speed')}<select class="input" value={String(s.audioSpeed || 1)} onchange={(e) => set({ audioSpeed: +e.target.value })}>{#each ['0.75', '1', '1.25', '1.5'] as sp}<option value={sp}>{sp === '1' ? '1.0' : sp}×</option>{/each}</select></label>
          <label class="check"><input type="checkbox" checked={s.autoTurn !== false} onchange={(e) => set({ autoTurn: e.target.checked })}>{t('Turn pages automatically while reading aloud')}</label>
        </section>
      </div>
      <div class="col">
        <section class="card"><h2>{t('Reading progress')}</h2>
          <div class="row"><div style="flex:1 1 200px"><div style="font-weight:600">{progress ? `${bookName || progress.book} ${progress.chapter} · ${progressLabel?.split(' · ')[1] || ''}` : t('Not started yet')}</div>
            <div class="note">{t('Where you stopped. Saved to your profile, so it follows you to every device.')}</div></div>
            <a class="btn" href="/read">{t('Continue reading')}</a></div>
          <label class="field">{t('Default translation')}<select class="input" value={s.defaultTranslation || ''} onchange={(e) => set({ defaultTranslation: e.target.value })}>
            <option value="">{t('The first one available')}</option>{#each translations as x}<option value={x.id}>{x.name}{x.shortName && x.shortName !== x.name ? ` (${x.shortName})` : ''}</option>{/each}</select></label>
          <div class="row"><a class="btn2" href="/bookmarks">{t('Bookmarks')}</a><button type="button" class="btn2" onclick={() => openMarks('notes')}>{t('Highlights and notes')}</button>
            <a class="btn2" href="/api/me/export" download>{t('Export my data')}</a></div>
        </section>
        <section class="card"><h2>{t('AI helper')}</h2>
          <Seg label={t('Explanation length')} value={s.aiLength || 'short'} options={[{ value: 'short', label: t('Short') }, { value: 'long', label: t('Detailed') }]} onchange={(v) => set({ aiLength: v })} />
          <label class="field">{t('AI answers in')}<select class="input" value={s.aiLanguage || ''} onchange={(e) => set({ aiLanguage: e.target.value })}>{#each ANSWER_LANGS as l}<option value={l}>{l ? ln(l) : t('Same as app language')}</option>{/each}</select></label>
          <label class="field">{t('When I turn on rewrite, show it')}<select class="input" value={s.rewriteShow || 'side'} onchange={(e) => set({ rewriteShow: e.target.value })}><option value="side">{t('Side by side with the original')}</option><option value="replace">{t('Replace the page')}</option></select></label>
          <label class="check"><input type="checkbox" checked={s.goodToKnow !== false} onchange={(e) => set({ goodToKnow: e.target.checked })}>{t('Show “good to know” notes')}</label>
        </section>
        {#if session.status?.app && !session.user?.isChild}
          <section class="card"><h2>{t('Server')}</h2>
            {#if conn?.connected}
              <p class="note">{t('Connected to {name}', { name: conn.name })} · {conn.url.replace(/^https?:\/\//, '')} · {t('as {user}', { user: conn.account?.username })}</p>
              <ul class="links">{#each conn.links as l}<li>{t('{name}: synced {when}', { name: l.remoteName || '', when: l.lastSync ? new Date(l.lastSync).toLocaleString() : t('not yet') })}{#if l.error} · <span class="error-text">{l.error}</span>{/if}</li>{/each}</ul>
              <div class="row"><button type="button" class="btn2" onclick={syncNow} disabled={syncing}>{syncing ? t('Syncing…') : t('Sync now')}</button>
                <a class="btn2" href="/connect">{t('Link profiles again')}</a>
                <button type="button" class="btn2" onclick={disconnect}>{t('Disconnect')}</button></div>
            {:else}
              <p class="note">{t('On this device only. Connect to an OpenHolyBible server for the AI helper, AI voices, and to keep your place in sync on all your devices.')}</p>
              <div class="row"><a class="btn" href="/connect">{t('Connect to a server')}</a>{#if session.user?.role === 'admin'}<a class="btn2" href="/admin/sources">{t('Bible sources')}</a>{/if}</div>
            {/if}
          </section>
        {/if}
        <section class="card"><h2>{t('Account')}</h2>
          <div class="grid" style="--min:180px">
            <label class="field">{t('Display name')}<input class="input" bind:value={displayName} onchange={saveAccount}></label>
            <label class="field">{t('App language')}<select class="input" bind:value={language} onchange={saveAccount}>{#each LANGUAGES as l}<option value={l.code}>{l.name}</option>{/each}</select></label>
          </div>
          <div class="row">{#if session.user?.isAccount && !session.status?.app}<button type="button" class="btn2" onclick={() => (pw = { current: '', next: '', next2: '' })}>{t('Change password')}</button>{/if}
            {#if !session.status?.app}<button type="button" class="btn2" onclick={everywhere}>{t('Log out on all devices')}</button>{/if}<a class="btn2" href="/family">{t('Profiles')}</a>{#if session.user?.profiles > 1}<a class="btn2" href="/who?next=%2Fsettings">{t('Switch profile')}</a>{/if}</div>
        </section>
      </div>
    </div>
  </main>
</div>

{#if pw}
  <Dialog title={t('Change password')} onClose={() => (pw = null)}>
    <form onsubmit={changePw} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('Current password')}<input class="input" type="password" bind:value={pw.current} autocomplete="current-password" required></label>
      <label class="field">{t('New password')}<input class="input" type="password" bind:value={pw.next} autocomplete="new-password" required></label>
      <label class="field">{t('Repeat new password')}<input class="input" type="password" bind:value={pw.next2} autocomplete="new-password" required></label>
      {#if pw.error}<p class="error">{pw.error}</p>{/if}
      <button class="btn">{t('Change password')}</button>
    </form>
  </Dialog>
{/if}
{#if marks}
  <Dialog title={marksMode === 'notes' ? t('Highlights and notes') : t('Bookmarks')} wide onClose={() => (marks = null)}>
    {#if !shownMarks.length}<p class="note">{t('Nothing saved yet. Use the bookmark button while reading.')}</p>{/if}
    <ul class="mk">
      {#each shownMarks as m (m.id)}
        <li><a href={`/read?t=${encodeURIComponent(m.translation_id)}&b=${m.book_id}&c=${m.chapter}&v=${m.verse}`} onclick={() => (marks = null)}>{m.book_name || m.book_id} {m.chapter}:{m.verse}</a>
          {#if m.color}<span class="badge b-grey">{t(m.color[0].toUpperCase() + m.color.slice(1))}</span>{/if}
          {#if m.note}<p>{m.note}</p>{/if}
          <button type="button" class="small" onclick={async () => { await del(`/api/bookmarks/${m.id}`); marks = marks.filter((x) => x.id !== m.id); }}>{t('Remove')}</button></li>
      {/each}
    </ul>
  </Dialog>
{/if}

<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 20px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 20px; }
  .themes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .theme { min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1.5px solid var(--line2); border-radius: 14px; cursor: pointer; }
  .theme.sel { border: 2px solid var(--accent); }
  .theme input { accent-color: var(--accent); margin: 0; }
  .prev { height: 64px; border-radius: 6px; padding: 8px; display: flex; }
  .prev > span { flex: 1; border-radius: 3px; padding: 8px; display: flex; flex-direction: column; gap: 5px; }
  .prev i { display: block; height: 4px; border-radius: 2px; }
  .mk { list-style: none; margin: 0; padding: 0; }
  .mk li { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 10px 0; border-bottom: 1px solid var(--line3); }
  .mk a { font-weight: 600; } .mk p { flex-basis: 100%; margin: 0; font-family: var(--serif); font-size: 16px; }
  .mk .small { margin-left: auto; }
  .links { margin: 0; padding-left: 18px; font-size: 14px; color: var(--muted); }
  .error-text { color: var(--accent); }
</style>
