<script>
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Toggle from '../components/Toggle.svelte';
  import Dialog from '../components/Dialog.svelte';
  import { get, post, put, del } from '../lib/api.js';
  import { session } from '../lib/session.svelte.js';
  import { t } from '../lib/i18n.js';

  let kids = $state([]); let groups = $state([]); let error = $state(''); let ok = $state('');
  let name = $state(''); let pin = $state(''); let groupId = $state('');
  let managing = $state(null);
  let pinDlg = $state(null);

  async function load() {
    try {
      kids = await get('/api/family');
      if (session.user?.role === 'admin') { groups = (await get('/api/admin/groups')).filter((g) => !g.builtin); groupId ||= String(groups.find((g) => g.aiStyle === 'kids')?.id || ''); }
      if (managing) managing = kids.find((k) => k.id === managing.id) || null;
      else managing = kids[0] || null;
    } catch (e) { error = e.message; }
  }
  onMount(load);
  async function add(e) {
    e.preventDefault(); error = '';
    try { await post('/api/family', { name, pin, groupId: groupId ? +groupId : undefined }); name = ''; pin = ''; ok = t('Child profile added. It shows on the profile picker.'); await load(); managing = kids[kids.length - 1]; }
    catch (err) { error = err.message; }
  }
  async function setKid(patch) { await put(`/api/family/${managing.id}`, { settings: patch }); await load(); }
  async function changePin(e) { e.preventDefault(); try { await put(`/api/family/${managing.id}`, { pin: pinDlg.pin }); pinDlg = null; ok = t('PIN changed.'); } catch (err) { pinDlg.error = err.message; } }
  async function remove() { if (!confirm(t('Remove {name}’s profile? Their bookmarks and reading place are deleted.', { name: managing.displayName }))) return; await del(`/api/family/${managing.id}`); managing = null; load(); }
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <div><a href="/settings" style="font-size:14px;font-weight:500">‹ {t('My settings')}</a><h1 class="title" style="margin-top:6px">{t('Family')}</h1><p class="sub">{t('Create and manage profiles for your children.')}</p></div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
    <div class="cols">
      <div class="col">
        <section class="card"><h2>{t('Child profiles')}</h2>
          {#if !kids.length}<p class="note">{t('No child profiles yet.')}</p>{/if}
          <ul class="kids">
            {#each kids as k (k.id)}
              <li><span class="avatar" style="width:44px;height:44px;font-size:18px;background:{k.avatarColor}">{k.displayName[0]}</span>
                <div style="flex:1 1 200px"><div style="font-weight:600">{k.displayName}</div><div class="note">{k.lastRead ? t('Reading: {where}', { where: k.lastRead }) : t('Not started')} · {t('logs in with a PIN')}</div></div>
                {#each k.groups as g}<span class="badge b-cc">{g.name}</span>{/each}
                <button type="button" class="small" aria-pressed={managing?.id === k.id} style={managing?.id === k.id ? 'border-color:var(--accent)' : ''} onclick={() => (managing = k)}>{t('Manage')}</button></li>
            {/each}
          </ul>
        </section>
        <section class="card"><h2>{t('Add a child')}</h2>
          <form onsubmit={add} style="display:flex;flex-direction:column;gap:14px">
            <div class="grid" style="--min:180px">
              <label class="field">{t('Name')}<input class="input" bind:value={name} placeholder={t('First name or nickname')} required maxlength="40"></label>
              <label class="field">{t('4-digit PIN')}<input class="input" type="password" inputmode="numeric" pattern={"[0-9]{4}"} maxlength="4" bind:value={pin} placeholder="••••" required></label>
              {#if groups.length}<label class="field">{t('Group')}<select class="input" bind:value={groupId}><option value="">{t('None')}</option>{#each groups as g}<option value={String(g.id)}>{g.name}</option>{/each}</select></label>{/if}
            </div>
            <p class="note" style="color:var(--muted)">{t("No email or other personal details are needed. Only you and the admins can change a child's profile.")}</p>
            <button class="btn" style="align-self:flex-start">{t('Add child')}</button>
          </form>
        </section>
      </div>
      <div class="col">
        {#if managing}
          {@const ks = managing.settings || {}}
          <section class="card"><div class="head"><h2>{t('{name}’s settings', { name: managing.displayName })}</h2>{#each managing.groups as g}<span class="badge b-cc">{g.name}</span>{/each}</div>
            <div class="grid" style="--min:180px">
              <label class="field">{t('Text size')}<input type="range" min="14" max="32" value={ks.textSize || 24} onchange={(e) => setKid({ textSize: +e.target.value })} style="accent-color:var(--accent);min-height:32px"></label>
              <label class="field">{t('Read-aloud voice')}<select class="input" value={ks.preferHuman === false ? 'ai' : 'human'} onchange={(e) => setKid({ preferHuman: e.target.value === 'human' })}><option value="human">{t('Human when available')}</option><option value="ai">{t('Always AI')}</option></select></label>
            </div>
            <Toggle checked={ks.aiOff !== true} label={t('AI helper')} desc={t("Uses the group's AI style, for example short, simple answers for kids.")} onchange={(v) => setKid({ aiOff: !v })} />
            <Toggle checked={(ks.fullPage || 'always') !== 'never'} label={t('Full page mode')} desc={t('Only the page; controls behind the handle.')} onchange={(v) => setKid({ fullPage: v ? 'always' : 'never' })} />
            <div class="row" style="padding:12px 14px;border-radius:10px;background:var(--paper)"><span style="flex:1 1 200px;font-size:14px"><strong>{t('Reading progress:')}</strong> {managing.lastRead || t('Not started')} · {t('bookmarks {n}', { n: managing.bookmarks })}</span>
              <button type="button" class="small" onclick={() => (pinDlg = { pin: '' })}>{t('Change PIN')}</button><button type="button" class="small" onclick={remove}>{t('Remove profile')}</button></div>
          </section>
        {/if}
      </div>
    </div>
  </main>
</div>
{#if pinDlg}
  <Dialog title={t('Change PIN')} onClose={() => (pinDlg = null)}>
    <form onsubmit={changePin} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('New 4-digit PIN')}<input class="input" type="password" inputmode="numeric" maxlength="4" bind:value={pinDlg.pin} required></label>
      {#if pinDlg.error}<p class="error">{pinDlg.error}</p>{/if}<button class="btn">{t('Save')}</button></form>
  </Dialog>
{/if}
<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 20px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 20px; }
  .kids { list-style: none; margin: 0; padding: 0; } .kids li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid var(--line3); }
</style>
