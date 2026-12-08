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
  let pinDlg = $state(null);

  async function load() {
    try {
      [kids, all] = await Promise.all([get('/api/family'), get('/api/account/profiles')]);
      color ||= COLORS[(all.length) % COLORS.length];
      managedBy ||= String(session.user?.isChild ? '' : session.user?.id || '');
      if (session.user?.role === 'admin') { groups = (await get('/api/admin/groups')).filter((g) => !g.builtin); groupId ||= String(groups.find((g) => g.aiStyle === 'kids')?.id || ''); }
      if (managing) managing = kids.find((k) => k.id === managing.id) || null;
      else managing = kids[0] || null;
    } catch (e) { error = e.message; }
  }
  onMount(async () => { await load(); if (route.query.get('add')) addForm?.scrollIntoView({ block: 'center' }); });
  async function add(e) {
    e.preventDefault(); error = '';
    if (usePin && !/^\d{4}$/.test(pin)) { error = t('The PIN must be 4 digits.'); return; }
    try {
      await post('/api/family', { name, pin: usePin ? pin : null, kid: isKid, color, managedBy: isKid && managedBy ? +managedBy : undefined, groupId: isKid && groupId ? +groupId : undefined });
      ok = t('{name} was added. Choose the profile under “Who’s reading?”.', { name }); name = ''; pin = ''; color = ''; await load(); managing = kids[kids.length - 1]; await refresh();
    }
    catch (err) { error = err.message; }
  }
  async function setKid(patch) { await put(`/api/family/${managing.id}`, { settings: patch }); await load(); }
  async function changePin(e) { e.preventDefault(); if (pinDlg.me) return myPin(e); try { await put(`/api/family/${managing.id}`, { pin: pinDlg.pin }); pinDlg = null; ok = t('PIN changed.'); await load(); } catch (err) { pinDlg.error = err.message; } }
  async function setProfile(patch) { error = ''; try { await put(`/api/family/${managing.id}`, patch); await load(); } catch (err) { error = err.message; } }
  async function removePin() { await setProfile({ pin: null }); ok = t('PIN removed.'); }
  async function myPin(e) { e.preventDefault(); try { await put('/api/me/pin', { pin: pinDlg.pin || null }); pinDlg = null; ok = t('PIN changed.'); await load(); await refresh(); } catch (err) { pinDlg.error = err.message; } }
  async function remove() { if (!confirm(t('Remove {name}’s profile? Their bookmarks and reading place are deleted.', { name: managing.displayName }))) return; await del(`/api/family/${managing.id}`); managing = null; load(); }
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <div><a href="/settings" style="font-size:14px;font-weight:500">‹ {t('My settings')}</a><h1 class="title" style="margin-top:6px">{t('Profiles')}</h1><p class="sub">{t('Everyone who reads with this account. Each profile has its own place, bookmarks, settings and groups. Kid profiles are looked after by a grown-up.')}</p></div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
    <div class="cols">
      <div class="col">
        <section class="card"><h2>{t('Profiles in this account')}</h2>
          <ul class="kids">
            {#each all as p (p.id)}
              {@const k = kids.find((x) => x.id === p.id)}
              <li><span class="avatar" style="width:44px;height:44px;font-size:18px;background:{p.avatarColor}">{p.displayName[0]}</span>
                <div style="flex:1 1 200px"><div style="font-weight:600">{p.displayName}{p.current ? ` · ${t('you')}` : ''}</div>
                  <div class="note">{p.lastRead ? t('Reading: {where}', { where: p.lastRead }) : t('Not started')}{p.isAccount ? ` · ${t('the account')}` : ''}{p.isChild ? ` · ${t('looked after by {name}', { name: all.find((x) => x.id === p.managedBy)?.displayName || '—' })}` : ''}</div></div>
                {#if p.isChild}<span class="badge b-nd">{t('Kid')}</span>{/if}
                {#if p.hasPin}<span class="badge b-grey"><Icon name="lock" size={12} /> {t('PIN')}</span>{/if}
                {#each k?.groups || [] as g}<span class="badge b-cc">{g.name}</span>{/each}
                {#if k}<button type="button" class="small" aria-pressed={managing?.id === p.id} style={managing?.id === p.id ? 'border-color:var(--accent)' : ''} onclick={() => (managing = k)}>{t('Manage')}</button>
                {:else if p.current}<button type="button" class="small" onclick={() => (pinDlg = { pin: '', me: true })}>{p.hasPin ? t('Change PIN') : t('Add a PIN')}</button>{/if}</li>
            {/each}
          </ul>
        </section>
        <section class="card" bind:this={addForm}><h2>{t('Add a profile')}</h2>
          <form onsubmit={add} style="display:flex;flex-direction:column;gap:14px">
            <div class="row" style="gap:14px;align-items:flex-end">
              <span class="avatar" style="width:64px;height:64px;font-size:26px;border-radius:16px;background:{color}">{(name || '?')[0].toUpperCase()}</span>
              <label class="field" style="flex:1 1 200px">{t('Name')}<input class="input" bind:value={name} placeholder={t('First name or nickname')} required maxlength="40"></label>
            </div>
            <div class="field">{t('Colour')}<div role="radiogroup" aria-label={t('Colour')} class="swatches">
              {#each COLORS as c}<button type="button" role="radio" aria-checked={color === c} aria-label={c} style="background:{c}" onclick={() => (color = c)}></button>{/each}</div></div>
            <div>
              <Toggle checked={usePin} label={t('Use a PIN')} desc={t('Ask for a 4-digit PIN before opening this profile.')} onchange={(v) => (usePin = v)} />
              {#if usePin}<label class="field" style="padding:10px 0 4px">{t('4-digit PIN')}<input class="input" type="password" inputmode="numeric" pattern={"[0-9]{4}"} maxlength="4" bind:value={pin} placeholder="••••" style="max-width:180px;letter-spacing:.3em"></label>{/if}
              <Toggle checked={isKid} label={t('Kid profile')} desc={t('Kids shelf and kid-friendly AI. A grown-up manages the PIN and settings.')} onchange={(v) => (isKid = v)} />
              {#if isKid}
                <div class="grid" style="--min:180px;padding-top:12px">
                  <label class="field">{t('Managed by')}<select class="input" bind:value={managedBy}>{#each grownUps as g}<option value={String(g.id)}>{g.displayName}</option>{/each}</select></label>
                  {#if groups.length}<label class="field">{t('Group')}<select class="input" bind:value={groupId}><option value="">{t('None')}</option>{#each groups as g}<option value={String(g.id)}>{g.name}</option>{/each}</select></label>{/if}
                </div>
              {/if}
            </div>
            <p class="note" style="color:var(--muted)">{t('No email or other personal details are needed.')}</p>
            <button class="btn" style="align-self:flex-start">{t('Add profile')}</button>
          </form>
        </section>
      </div>
      <div class="col">
        {#if managing}
          {@const ks = managing.settings || {}}
          <section class="card"><div class="head"><h2>{t('{name}’s settings', { name: managing.displayName })}</h2>{#each managing.groups as g}<span class="badge b-cc">{g.name}</span>{/each}</div>
            <!-- a grown-up profile keeps its own settings; a kid's are set here by a grown-up -->
            {#if managing.isChild}
            <div class="grid" style="--min:180px">
              <label class="field">{t('Text size')}<input type="range" min="14" max="32" value={ks.textSize || 24} onchange={(e) => setKid({ textSize: +e.target.value })} style="accent-color:var(--accent);min-height:32px"></label>
              <label class="field">{t('Read-aloud voice')}<select class="input" value={ks.preferHuman === false ? 'ai' : 'human'} onchange={(e) => setKid({ preferHuman: e.target.value === 'human' })}><option value="human">{t('Human when available')}</option><option value="ai">{t('Always AI')}</option></select></label>
            </div>
            <Toggle checked={ks.aiOff !== true} label={t('AI helper')} desc={t("Uses the group's AI style, for example short, simple answers for kids.")} onchange={(v) => setKid({ aiOff: !v })} />
            <Toggle checked={(ks.fullPage || 'always') !== 'never'} label={t('Full page mode')} desc={t('Only the page; controls behind the handle.')} onchange={(v) => setKid({ fullPage: v ? 'always' : 'never' })} />
            {:else}<p class="note">{t('{name} changes their own reading settings when using the profile.', { name: managing.displayName })}</p>{/if}
            <Toggle checked={managing.isChild} label={t('Kid profile')} desc={t('Kids shelf and kid-friendly AI. A grown-up manages the PIN and settings.')} onchange={(v) => setProfile({ kid: v })} />
            {#if managing.isChild}<label class="field">{t('Managed by')}<select class="input" value={String(managing.managedBy || '')} onchange={(e) => setProfile({ managedBy: +e.target.value })}>{#each grownUps as g}<option value={String(g.id)}>{g.displayName}</option>{/each}</select></label>{/if}
            <div class="field">{t('Colour')}<div role="radiogroup" aria-label={t('Colour')} class="swatches">
              {#each COLORS as c}<button type="button" role="radio" aria-checked={managing.avatarColor === c} aria-label={c} style="background:{c}" onclick={() => setProfile({ color: c })}></button>{/each}</div></div>
            <div class="row" style="padding:12px 14px;border-radius:10px;background:var(--paper)"><span style="flex:1 1 200px;font-size:14px"><strong>{t('Reading progress:')}</strong> {managing.lastRead || t('Not started')} · {t('bookmarks {n}', { n: managing.bookmarks })}</span>
              <button type="button" class="small" onclick={() => (pinDlg = { pin: '' })}>{managing.hasPin ? t('Change PIN') : t('Add a PIN')}</button>
              {#if managing.hasPin}<button type="button" class="small" onclick={removePin}>{t('Remove PIN')}</button>{/if}
              <button type="button" class="small" onclick={remove}>{t('Remove profile')}</button></div>
          </section>
        {/if}
      </div>
    </div>
  </main>
</div>
{#if pinDlg}
  <Dialog title={t('Change PIN')} onClose={() => (pinDlg = null)}>
    <form onsubmit={changePin} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('New 4-digit PIN')}<input class="input" type="password" inputmode="numeric" maxlength="4" bind:value={pinDlg.pin} required={!pinDlg.me}></label>
      {#if pinDlg.me}<p class="note">{t('Leave it empty to remove your PIN.')}</p>{/if}
      {#if pinDlg.error}<p class="error">{pinDlg.error}</p>{/if}<button class="btn">{t('Save')}</button></form>
  </Dialog>
{/if}
<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 20px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 20px; }
  .swatches { display: flex; gap: 10px; flex-wrap: wrap; padding-top: 2px; }
  .swatches button { width: 36px; height: 36px; border-radius: 10px; border: 0; cursor: pointer; }
  .swatches button[aria-checked='true'] { box-shadow: 0 0 0 3px var(--field), 0 0 0 5px var(--ink); }
  .kids { list-style: none; margin: 0; padding: 0; } .kids li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid var(--line3); }
</style>
