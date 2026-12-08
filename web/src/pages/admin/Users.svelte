<script>
  import { onMount } from 'svelte';
  import AdminShell from '../../components/AdminShell.svelte';
  import Dialog from '../../components/Dialog.svelte';
  import { get, post, put, del } from '../../lib/api.js';
  import { session } from '../../lib/session.svelte.js';
  import { t } from '../../lib/i18n.js';

  let users = $state([]); let invites = $state([]); let groups = $state([]); let server = $state(null); let error = $state('');
  let inv = $state({ role: 'reader', once: true, days: 7 });
  let newCode = $state(null); let showQr = $state(false); let manage = $state(null);
  async function load() {
    try { [users, invites, groups, server] = await Promise.all([get('/api/admin/users'), get('/api/admin/invites'), get('/api/admin/groups'), get('/api/admin/server')]); }
    catch (e) { error = e.message; }
  }
  onMount(load);
  const link = (c) => `${location.origin}/join/${c}`;
  async function create() { try { const r = await post('/api/admin/invites', inv); newCode = r.code; load(); } catch (e) { error = e.message; } }
  async function copy(text) { try { await navigator.clipboard.writeText(text); } catch { prompt(t('Copy this link'), text); } }
  async function approve(u, status) { await put(`/api/admin/users/${u.id}`, { status }); load(); }
  async function saveManage() { await put(`/api/admin/users/${manage.id}`, { role: manage.role, status: manage.status === 'pending' ? undefined : manage.status, groups: manage.groupIds }); manage = null; load(); }
  async function removeUser() { if (!confirm(t('Delete {name} and all their data?', { name: manage.displayName }))) return; await del(`/api/admin/users/${manage.id}`); manage = null; load(); }
  const when = (ms) => { if (!ms) return t('Never'); const d = (Date.now() - ms) / 86400e3; return d < 0.01 ? t('Now') : d < 1 ? t('Today') : d < 2 ? t('Yesterday') : d < 7 ? t('This week') : d < 14 ? t('Last week') : new Date(ms).toLocaleDateString(); };
  const pending = $derived(users.filter((u) => u.status === 'pending'));
  const people = $derived(users.filter((u) => u.status !== 'pending'));
</script>

<AdminShell active="users">
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if server}
    <div class="row" style="padding:14px 18px;border-radius:12px;background:var(--paper2)">
      <span style="font-size:14px">{@html server.mode === 'private' ? t('This server is <strong>Private</strong>. Only invited people can make an account.') : server.approval ? t('This server is <strong>Public</strong>. New accounts need your approval.') : t('This server is <strong>Public</strong>. Anyone can sign up.')}</span>
      <a href="/admin/sources#server" style="margin-left:auto;font-size:14px;font-weight:600">{server.mode === 'private' ? t('Change to public') : t('Change to private')}</a>
    </div>
  {/if}
  <section class="card"><h2>{t('Invite someone')}</h2>
    <div class="grid" style="--min:150px;align-items:end">
      <label class="field">{t('Role')}<select class="input" bind:value={inv.role}><option value="reader">{t('Reader')}</option><option value="admin">{t('Admin')}</option></select></label>
      <label class="field">{t('Can be used')}<select class="input" bind:value={inv.once}><option value={true}>{t('Once')}</option><option value={false}>{t('Many times')}</option></select></label>
      <label class="field">{t('Expires after')}<select class="input" bind:value={inv.days}><option value={7}>{t('{n} days', { n: 7 })}</option><option value={30}>{t('{n} days', { n: 30 })}</option><option value={0}>{t('Never')}</option></select></label>
      <button type="button" class="btn" onclick={create}>{t('Create invite link')}</button>
    </div>
    {#if newCode}
      <div class="row"><label style="flex:1 1 260px"><span class="sr">{t('Invite link')}</span><input class="input" readonly value={link(newCode)} style="background:var(--field-ro)"></label>
        <button type="button" class="btn2" onclick={() => copy(link(newCode))}>{t('Copy link')}</button><button type="button" class="btn2" onclick={() => (showQr = true)}>{t('Show QR code')}</button></div>
    {/if}
  </section>
  {#if pending.length}
    <section class="card"><div class="head"><h2>{t('Waiting for approval')}</h2><span class="badge b-nd">{pending.length}</span></div>
      {#each pending as u}<div class="row"><span class="avatar" style="background:{u.avatarColor}">{u.displayName[0]}</span><strong style="flex:1">{u.displayName} <span class="note">@{u.username}</span></strong>
        <button type="button" class="small" onclick={() => approve(u, 'active')}>{t('Approve')}</button><button type="button" class="small" onclick={async () => { await del(`/api/admin/users/${u.id}`); load(); }}>{t('Decline')}</button></div>{/each}
    </section>
  {/if}
  <section class="card"><div class="head"><h2>{t('People')}</h2><span class="badge b-grey">{t('{n} people', { n: people.length })}</span></div>
    <div class="scrollx"><table class="t"><thead><tr><th scope="col">{t('Name')}</th><th scope="col">{t('Role')}</th><th scope="col">{t('Reading')}</th><th scope="col">{t('Last active')}</th><th scope="col"><span class="sr">{t('Actions')}</span></th></tr></thead><tbody>
      {#each people as u (u.id)}
        <tr><td><span class="row" style="gap:10px;flex-wrap:nowrap"><span class="avatar" style="background:{u.avatarColor}">{u.displayName[0]}</span><strong>{u.displayName}</strong>{#if u.isChild}<span class="badge b-cc">{t('Kids')}</span>{/if}{#if u.accountName}<span class="note" style="white-space:nowrap">{t('profile of {name}', { name: u.accountName })}</span>{/if}{#if u.status === 'disabled'}<span class="badge b-nd">{t('Turned off')}</span>{/if}</span></td>
          <td><span class="badge {u.role === 'admin' ? 'b-key' : 'b-grey'}">{u.role === 'admin' ? t('Admin') : t('Reader')}</span></td>
          <td>{u.reading || '–'}</td><td>{when(u.lastActive)}</td>
          <td style="text-align:right"><button type="button" class="small" onclick={() => (manage = { ...u, groupIds: u.groups.map((g) => g.id) })}>{t('Manage')}</button></td></tr>
      {/each}
    </tbody></table></div>
  </section>
  <section class="card"><h2>{t('Open invites')}</h2>
    {#if !invites.length}<p class="note">{t('No open invites.')}</p>{/if}
    {#each invites as i}<div class="row" style="font-size:14px"><code style="padding:4px 8px;border-radius:6px;background:var(--paper2)">{i.code}</code>
      <span>{i.role === 'admin' ? t('Admin') : t('Reader')} · {i.once ? t('once') : t('many times')}{i.expiresAt ? ` · ${t('expires in {n} days', { n: Math.max(1, Math.round((i.expiresAt - Date.now()) / 86400e3)) })}` : ''}</span>
      <button type="button" class="small" style="margin-left:auto" onclick={() => copy(link(i.code))}>{t('Copy link')}</button>
      <button type="button" class="small" onclick={async () => { await del(`/api/admin/invites/${i.code}`); load(); }}>{t('Cancel invite')}</button></div>{/each}
    {#if session.status?.mode !== 'public'}<p class="note">{t('On a public server, people waiting for approval show here with Approve and Decline buttons.')}</p>{/if}
  </section>
</AdminShell>

{#if showQr && newCode}
  <Dialog title={t('Invite QR code')} onClose={() => (showQr = false)}>
    <img src={`/api/admin/invites/${newCode}/qr?base=${encodeURIComponent(location.origin)}`} alt={t('QR code for the invite link')} style="width:min(320px,100%);align-self:center;border-radius:12px">
    <p class="note" style="text-align:center">{link(newCode)}</p>
  </Dialog>
{/if}
{#if manage}
  <Dialog title={manage.displayName} onClose={() => (manage = null)}>
    <label class="field">{t('Role')}<select class="input" bind:value={manage.role} disabled={manage.id === session.user.id}><option value="reader">{t('Reader')}</option><option value="admin">{t('Admin')}</option></select></label>
    <label class="field">{t('Account')}<select class="input" bind:value={manage.status}><option value="active">{t('Active')}</option><option value="disabled">{t('Turned off')}</option></select></label>
    <fieldset style="border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:4px"><legend style="font-size:13px;font-weight:600;margin-bottom:6px">{t('Groups')}</legend>
      {#each groups.filter((g) => !g.builtin) as g}<label class="check"><input type="checkbox" checked={manage.groupIds.includes(g.id)} onchange={(e) => (manage.groupIds = e.target.checked ? [...manage.groupIds, g.id] : manage.groupIds.filter((x) => x !== g.id))}>{g.name}</label>{/each}
    </fieldset>
    <div class="row" style="justify-content:space-between">{#if manage.id !== session.user.id}<button type="button" class="btn2" onclick={removeUser}>{t('Delete user')}</button>{:else}<span></span>{/if}<button type="button" class="btn" onclick={saveManage}>{t('Save')}</button></div>
  </Dialog>
{/if}
