<script>
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Toggle from '../components/Toggle.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get, post, put, del } from '../lib/api.js';
  import { session, refresh } from '../lib/session.svelte.js';
  import { route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  let kids = $state([]); let groups = $state([]); let error = $state(''); let ok = $state('');
  let all = $state([]); // everyone in the account, the account itself first
  let name = $state(''); let pin = $state(''); let groupId = $state('');
  let usePin = $state(true); let isKid = $state(true); let color = $state(''); let managedBy = $state('');
  let addForm = $state();
  const COLORS = $derived(session.status?.profileColors || ['#7A2E24']);
  const grownUps = $derived(all.filter((p) => !p.isChild));
  let managing = $state(null);
  let adding = $state(false);
  let pinDlg = $state(null);
  let winW = $state(innerWidth);
  const wide = $derived(winW >= 1100);
  const selId = $derived(adding ? 'add' : managing?.id ?? null);
  function pick(p) { adding = false; const k = kids.find((x) => x.id === p.id); managing = k || { ...p, own: true }; }

  async function load() {
    try {
      [kids, all] = await Promise.all([get('/api/family'), get('/api/account/profiles')]);
      color ||= COLORS[(all.length) % COLORS.length];
      managedBy ||= String(session.user?.isChild ? '' : session.user?.id || '');
      if (session.user?.role === 'admin') { groups = (await get('/api/admin/groups')).filter((g) => !g.builtin); groupId ||= String(groups.find((g) => g.aiStyle === 'kids')?.id || ''); }
      if (managing && !managing.own) managing = kids.find((k) => k.id === managing.id) || null;
      else if (managing?.own) managing = { ...(all.find((x) => x.id === managing.id) || managing), own: true };
    } catch (e) { error = e.message; }
  }
  onMount(async () => { await load(); if (route.query.get('add')) adding = true; });
  async function add(e) {
    e.preventDefault(); error = '';
    if (usePin && !/^\d{4}$/.test(pin)) { error = t('The PIN must be 4 digits.'); return; }
    try {
      await post('/api/family', { name, pin: usePin ? pin : null, kid: isKid, color, managedBy: isKid && managedBy ? +managedBy : undefined, groupId: isKid && groupId ? +groupId : undefined });
      ok = t('{name} was added. Choose the profile under “Who’s reading?”.', { name }); name = ''; pin = ''; color = ''; await load(); adding = false; managing = kids[kids.length - 1] || null; await refresh();
    }
    catch (err) { error = err.message; }
  }
  async function setKid(patch) { await put(`/api/family/${managing.id}`, { settings: patch }); await load(); }
  async function changePin(e) { e.preventDefault(); if (pinDlg.me) return myPin(e); try { await put(`/api/family/${managing.id}`, { pin: pinDlg.pin }); pinDlg = null; ok = t('PIN changed.'); await load(); } catch (err) { pinDlg.error = err.message; } }
  async function setProfile(patch) { error = ''; try { await put(`/api/family/${managing.id}`, patch); await load(); } catch (err) { error = err.message; } }
  async function removePin() { await setProfile({ pin: null }); ok = t('PIN removed.'); }
  async function myPin(e) { e.preventDefault(); try { await put('/api/me/pin', { pin: pinDlg.pin || null }); pinDlg = null; ok = t('PIN changed.'); await load(); await refresh(); } catch (err) { pinDlg.error = err.message; } }
  async function remove() { if (!confirm(t('Remove {name}’s profile? Their bookmarks and reading place are deleted.', { name: managing.displayName }))) return; await del(`/api/family/${managing.id}`); managing = null; await load(); await refresh(); }
</script>

<svelte:window bind:innerWidth={winW} />

{#snippet addPanel()}
  <form onsubmit={add} class="pform">
    <div class="phead">
      <span class="avatar big" style="background:{color}">{(name || '?')[0].toUpperCase()}</span>
      <label class="field" style="flex:1">{t('Name')}<input class="input" bind:value={name} placeholder={t('First name or nickname')} required maxlength="40"></label>
    </div>
    <div class="field">{t('Colour')}<div role="radiogroup" aria-label={t('Colour')} class="swatches">
      {#each COLORS as c}<button type="button" role="radio" aria-checked={color === c} aria-label={c} style="background:{c}" onclick={() => (color = c)}></button>{/each}</div></div>
    <div class="list opts">
      <div class="opt"><Toggle checked={usePin} label={t('Use a PIN')} desc={t('Ask for a 4-digit PIN before opening this profile.')} onchange={(v) => (usePin = v)} />
        {#if usePin}<label class="field" style="padding:4px 0 6px">{t('4-digit PIN')}<input class="input" type="password" inputmode="numeric" pattern={"[0-9]{4}"} maxlength="4" bind:value={pin} placeholder="••••" style="max-width:180px;letter-spacing:.3em"></label>{/if}</div>
      <div class="opt"><Toggle checked={isKid} label={t('Kid profile')} desc={t('Kids shelf and kid-friendly AI. A grown-up manages the PIN and settings.')} onchange={(v) => (isKid = v)} />
        {#if isKid}
          <div class="grid" style="--min:160px;padding:4px 0 6px">
            <label class="field">{t('Managed by')}<select class="input" bind:value={managedBy}>{#each grownUps as g}<option value={String(g.id)}>{g.displayName}</option>{/each}</select></label>
            {#if groups.length}<label class="field">{t('Group')}<select class="input" bind:value={groupId}><option value="">{t('None')}</option>{#each groups as g}<option value={String(g.id)}>{g.name}</option>{/each}</select></label>{/if}
          </div>
        {/if}</div>
    </div>
    <p class="note">{t('No email or other personal details are needed.')}</p>
    <button class="btn" style="align-self:flex-start">{t('Add profile')}</button>
  </form>
{/snippet}

{#snippet managePanel()}
  {@const ks = managing.settings || {}}
  <div class="pform">
    <div class="phead">
      <span class="avatar big" style="background:{managing.avatarColor}">{managing.displayName[0]}</span>
      <div style="flex:1;min-width:0"><h2 class="pname">{managing.displayName}</h2>
        <p class="note">{managing.lastRead ? t('Reading: {where}', { where: managing.lastRead }) : t('Not started')}{managing.bookmarks != null ? ` · ${t('bookmarks {n}', { n: managing.bookmarks })}` : ''}</p>
        <div class="badges">{#if managing.isChild}<span class="badge b-nd">{t('Kid')}</span>{/if}{#if managing.hasPin}<span class="badge b-grey">{t('PIN')}</span>{/if}{#each managing.groups || [] as g}<span class="badge b-cc">{g.name}</span>{/each}</div></div>
    </div>
    {#if managing.own}
      <p class="note">{t('This is you. Your reading settings are under Settings.')}</p>
      <div class="row"><button type="button" class="btn2" onclick={() => (pinDlg = { pin: '', me: true })}>{managing.hasPin ? t('Change PIN') : t('Add a PIN')}</button><a class="btn2" href="/settings">{t('Settings')}</a></div>
    {:else}
      <div class="field">{t('Colour')}<div role="radiogroup" aria-label={t('Colour')} class="swatches">
        {#each COLORS as c}<button type="button" role="radio" aria-checked={managing.avatarColor === c} aria-label={c} style="background:{c}" onclick={() => setProfile({ color: c })}></button>{/each}</div></div>
      <div class="list opts">
        <div class="opt"><Toggle checked={managing.isChild} label={t('Kid profile')} desc={t('Kids shelf and kid-friendly AI. A grown-up manages the PIN and settings.')} onchange={(v) => setProfile({ kid: v })} />
          {#if managing.isChild}<label class="field" style="padding:4px 0 6px">{t('Managed by')}<select class="input" value={String(managing.managedBy || '')} onchange={(e) => setProfile({ managedBy: +e.target.value })}>{#each grownUps as g}<option value={String(g.id)}>{g.displayName}</option>{/each}</select></label>{/if}</div>
        {#if managing.isChild}
          <div class="opt"><label class="field">{t('Text size')}<input type="range" min="14" max="32" value={ks.textSize || 24} onchange={(e) => setKid({ textSize: +e.target.value })} style="accent-color:var(--accent);min-height:32px"></label></div>
          <div class="opt"><label class="field">{t('Read-aloud voice')}<select class="input" value={ks.preferHuman === false ? 'ai' : 'human'} onchange={(e) => setKid({ preferHuman: e.target.value === 'human' })}><option value="human">{t('Human when available')}</option><option value="ai">{t('Always AI')}</option></select></label></div>
          <div class="opt"><Toggle checked={ks.aiOff !== true} label={t('AI helper')} desc={t("Uses the group's AI style, for example short, simple answers for kids.")} onchange={(v) => setKid({ aiOff: !v })} /></div>
          <div class="opt"><Toggle checked={(ks.fullPage || 'always') !== 'never'} label={t('Hide the bars while reading')} desc={t('Only the page; a tap shows the buttons.')} onchange={(v) => setKid({ fullPage: v ? 'always' : 'never' })} /></div>
        {:else}<div class="opt"><p class="note" style="margin:6px 0">{t('{name} changes their own reading settings when using the profile.', { name: managing.displayName })}</p></div>{/if}
      </div>
      <div class="row">
        <button type="button" class="btn2" onclick={() => (pinDlg = { pin: '' })}>{managing.hasPin ? t('Change PIN') : t('Add a PIN')}</button>
        {#if managing.hasPin}<button type="button" class="btn2" onclick={removePin}>{t('Remove PIN')}</button>{/if}
        <button type="button" class="btn2 danger" onclick={remove}>{t('Remove profile')}</button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="app"><Topbar />
  <main class="page-main">
    <header class="ph"><div><h1 class="title">{t('Profiles')}</h1><p class="sub">{t('Everyone who reads with this account. Each profile has its own place, bookmarks, settings and groups. Kid profiles are looked after by a grown-up.')}</p></div>
      <button type="button" class="btn" onclick={() => { adding = true; managing = null; }}><Icon name="plus" size={18} />{t('Add a profile')}</button></header>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
    <div class="wrap" class:open={wide && selId != null}>
      <ul class="tiles">
        {#each all as p (p.id)}
          <li><button type="button" class="tile" aria-pressed={selId === p.id} onclick={() => pick(p)}>
            <span class="avatar tav" style="background:{p.avatarColor}">{p.displayName[0]}{#if p.hasPin}<span class="lock"><Icon name="lock" size={12} stroke={2.2} /></span>{/if}</span>
            <b>{p.displayName}{p.current ? ` · ${t('you')}` : ''}</b>
            <span class="note">{p.lastRead ? p.lastRead : t('Not started')}</span>
            <span class="badges">{#if p.isChild}<span class="badge b-nd">{t('Kid')}</span>{/if}{#if p.isAccount}<span class="badge b-grey">{t('the account')}</span>{/if}</span>
          </button></li>
        {/each}
        <li><button type="button" class="tile add" aria-pressed={adding} onclick={() => { adding = true; managing = null; }}><span class="avatar tav"><Icon name="plus" size={28} /></span><b>{t('Add a profile')}</b><span class="note">{t('For someone else who reads here')}</span></button></li>
      </ul>
      {#if wide && selId != null}
        <section class="card panel">
          <button type="button" class="x iconbtn" aria-label={t('Close')} onclick={() => { adding = false; managing = null; }}><Icon name="close" /></button>
          {#if adding}<h2>{t('Add a profile')}</h2>{@render addPanel()}{:else if managing}{@render managePanel()}{/if}
        </section>
      {/if}
    </div>
  </main>
</div>
{#if !wide && adding}<Dialog title={t('Add a profile')} onClose={() => (adding = false)}>{@render addPanel()}</Dialog>{/if}
{#if !wide && managing && !adding}<Dialog title={managing.displayName} onClose={() => (managing = null)}>{@render managePanel()}</Dialog>{/if}
{#if pinDlg}
  <Dialog title={t('Change PIN')} onClose={() => (pinDlg = null)}>
    <form onsubmit={changePin} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('New 4-digit PIN')}<input class="input" type="password" inputmode="numeric" maxlength="4" bind:value={pinDlg.pin} required={!pinDlg.me}></label>
      {#if pinDlg.me}<p class="note">{t('Leave it empty to remove your PIN.')}</p>{/if}
      {#if pinDlg.error}<p class="error">{pinDlg.error}</p>{/if}<button class="btn">{t('Save')}</button></form>
  </Dialog>
{/if}
<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .ph { display: flex; align-items: flex-end; gap: 20px; flex-wrap: wrap; justify-content: space-between; }
  .ph > div { flex: 1 1 420px; }
  .wrap { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; align-items: start; }
  .wrap.open { grid-template-columns: minmax(0, 1fr) clamp(360px, 32vw, 440px); }
  .tiles { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 18px; }
  @media (max-width: 640px) { .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; } }
  .tile { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; padding: 24px 14px 18px; border-radius: 18px; border: 2px solid transparent; background: var(--paper); box-shadow: var(--shadow); cursor: pointer; color: var(--ink); font: inherit; }
  .tile:hover { transform: translateY(-1px); }
  .tile[aria-pressed='true'] { border-color: var(--accent); }
  .tile b { font-size: 16px; font-weight: 600; margin-top: 6px; }
  .tile .note { font-size: 13px; }
  .tav { position: relative; width: 84px; height: 84px; font-size: 34px; }
  .lock { position: absolute; right: -2px; bottom: -2px; width: 26px; height: 26px; border-radius: 50%; background: var(--paper); color: var(--ink); display: flex; align-items: center; justify-content: center; box-shadow: 0 1px 3px rgba(0,0,0,.2); }
  .tile.add { background: transparent; box-shadow: none; border: 2px dashed var(--line); }
  .tile.add .tav { background: var(--fill); color: var(--muted); }
  .badges { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; min-height: 22px; }
  .panel { position: sticky; top: 24px; padding: 24px; gap: 16px; }
  .panel .x { position: absolute; top: 12px; right: 12px; }
  .pform { display: flex; flex-direction: column; gap: 16px; }
  .phead { display: flex; gap: 16px; align-items: center; }
  .phead .badges { justify-content: flex-start; margin-top: 6px; }
  .avatar.big { width: 72px; height: 72px; font-size: 30px; flex: none; }
  .pname { margin: 0; font-size: 22px !important; }
  .opts { box-shadow: none; background: var(--bg); }
  .opt { padding: 8px 14px; }
  .swatches { display: flex; gap: 10px; flex-wrap: wrap; padding-top: 2px; }
  .swatches button { width: 38px; height: 38px; border-radius: 50%; border: 0; cursor: pointer; }
  .swatches button[aria-checked='true'] { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--ink); }
  .danger { color: var(--accent); }
</style>
