<script>
  import { onMount } from 'svelte';
  import AdminShell from '../../components/AdminShell.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import Dialog from '../../components/Dialog.svelte';
  import { get, post, put, del } from '../../lib/api.js';
  import { t } from '../../lib/i18n.js';

  let groups = $state([]); let sel = $state(null); let g = $state(null); let error = $state(''); let ok = $state('');
  let translations = $state([]); let adding = $state(false); let newName = $state(''); let newDlg = $state(false);
  async function load(keep = true) {
    try {
      groups = await get('/api/admin/groups');
      translations = (await get('/api/translations')).filter((x) => x.status === 'ready');
      const id = keep && sel ? sel : groups.find((x) => !x.builtin)?.id ?? groups[0]?.id;
      pick(id);
    } catch (e) { error = e.message; }
  }
  function pick(id) { sel = id; const x = groups.find((y) => y.id === id); g = x ? JSON.parse(JSON.stringify({ ...x, features: { readAloud: true, aiRewrite: true, pdfUpload: true, ...x.features } })) : null; }
  onMount(() => load(false));
  const flash = (m) => { ok = m; setTimeout(() => (ok = ''), 2500); };
  const everyone = $derived(groups.find((x) => x.builtin));
  const num = (v) => (v === '' || v == null ? undefined : +v);

  async function save() {
    error = '';
    try {
      await put(`/api/admin/groups/${g.id}`, { name: g.name, description: g.description, buyable: g.buyable, curatedOnly: g.curatedOnly, aiStyle: g.aiStyle,
        limits: { aiQuestionsPerDay: num(g.limits.aiQuestionsPerDay), voiceMinutesPerDay: num(g.limits.voiceMinutesPerDay), uploadMb: num(g.limits.uploadMb) },
        features: g.features, accessLink: g.accessLink, priority: g.priority });
      flash(t('Group saved.')); load();
    } catch (e) { error = e.message; }
  }
  async function create(e) { e.preventDefault(); try { const r = await post('/api/admin/groups', { name: newName }); newDlg = false; newName = ''; sel = r.id; load(); } catch (err) { error = err.message; } }
  async function removeGroup() { if (!confirm(t('Delete the group {name}? Members keep their accounts.', { name: g.name }))) return; await del(`/api/admin/groups/${g.id}`); sel = null; load(false); }
  async function lock(tid) { error = ''; try { await post(`/api/admin/groups/${g.id}/books`, { translationId: tid }); adding = false; load(); } catch (e) { error = e.message; adding = false; } }
  async function unlock(tid) { await del(`/api/admin/groups/${g.id}/books/${tid}`); load(); }
  const lockable = $derived(g ? translations.filter((x) => !g.books.some((b) => b.id === x.id)) : []);
  const desc = (x) => x.builtin ? t('Everyone who has an account') : x.aiStyle === 'kids' ? t("Children's library and kid-friendly AI") : x.buyable ? t('Set by your payment system through the API') : x.description || t('{n} members', { n: x.members });
</script>

<AdminShell active="groups">
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if ok}<p class="okbox" role="status">{ok}</p>{/if}
  <section class="card"><h2>{t('Groups')}</h2>
    <div class="grid">
      {#each groups as x (x.id)}
        <button type="button" class="gc" aria-pressed={sel === x.id} onclick={() => pick(x.id)}>
          <span class="row" style="gap:8px"><strong>{x.builtin && x.name === 'Everyone' ? t('Everyone') : x.name}</strong><span class="badge b-grey">{x.builtin ? t('Default') : x.aiStyle === 'kids' ? t('Managed by parents') : x.buyable ? t('Can be bought') : t('{n} members', { n: x.members })}</span></span>
          <span class="d">{desc(x)}</span></button>
      {/each}
      <button type="button" class="btn2" style="border-style:dashed" onclick={() => (newDlg = true)}>{t('New group')}</button>
    </div>
  </section>

  {#if g}
    <section class="card">
      <div class="head"><h2>{g.builtin && g.name === 'Everyone' ? t('Everyone') : g.name}</h2>{#if g.buyable}<span class="badge b-key">{t('Can be bought')}</span>{/if}{#if g.aiStyle === 'kids'}<span class="badge b-grey">{t('Managed by parents')}</span>{/if}</div>
      {#if !g.builtin}
        <label class="field">{t('Name')}<input class="input" bind:value={g.name} maxlength="40"></label>
        <Toggle bind:checked={g.buyable} label={t('Membership can be bought')} desc={g.buyable ? t("Lets a payment or donation system add people through the API. Non-commercial translations can't be locked to this group.") : t('Off. Admins (or parents, for kids) add people to this group.')} />
        <Toggle bind:checked={g.curatedOnly} label={t("Show members only this group's books")} desc={t('Members see a small, chosen shelf instead of every translation.')} />
      {:else}
        <p class="note">{t('Everyone with an account is in this group. Its limits are the starting point; other groups can allow more.')}</p>
      {/if}
      <div class="grid" style="--min:200px">
        <label class="field">{t('AI helper style')}<select class="input" bind:value={g.aiStyle} onchange={() => { if (g.aiStyle === 'kids') { g.features.aiRewrite = false; g.features.pdfUpload = false; } }}><option value="normal">{t('Normal')}</option><option value="kids">{t('Explain for children (short and simple)')}</option><option value="off">{t('Off')}</option></select>
          {#if g.aiStyle === 'kids'}<span class="hint">{t('Stays on Bible topics and keeps answers age-appropriate')}</span>{/if}</label>
        <label class="field">{t('AI helper questions')}<span class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="number" min="0" bind:value={g.limits.aiQuestionsPerDay}><span class="u">{t('per day')}</span></span>
          {#if !g.builtin}<span class="hint">{t('Everyone: {n} per day', { n: everyone?.limits?.aiQuestionsPerDay ?? 20 })}</span>{/if}</label>
        <label class="field">{t('New AI voice audio')}<span class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="number" min="0" bind:value={g.limits.voiceMinutesPerDay}><span class="u">{t('min per day')}</span></span><span class="hint">{t('Saved audio is always free to play')}</span></label>
        <label class="field">{t('PDF upload size')}<span class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="number" min="0" bind:value={g.limits.uploadMb}><span class="u">MB</span></span>
          {#if !g.builtin}<span class="hint">{t('Everyone: {n} MB', { n: everyone?.limits?.uploadMb ?? 50 })}</span>{/if}</label>
        {#if !g.builtin}<label class="field">{t('Voice queue priority')}<select class="input" bind:value={g.priority}><option value={1}>{t('High')}</option><option value={0}>{t('Normal')}</option></select><span class="hint">{t('Goes ahead of Normal when busy')}</span></label>{/if}
      </div>
      {#if !g.builtin}
        <h3 class="h3">{t('Features for this group')}</h3>
        <Toggle bind:checked={g.features.readAloud} label={t('Read aloud')} desc={t('Human voice when available, otherwise AI voice.')} />
        <Toggle bind:checked={g.features.aiRewrite} label={t('AI translate / simplify')} />
        <Toggle bind:checked={g.features.pdfUpload} label={t('PDF upload')} />
        <h3 class="h3">{g.curatedOnly ? t("Books on this group's shelf") : t('Books only this group can read')}</h3>
        <ul class="bl">
          {#each g.books as b}<li><div style="flex:1 1 240px"><div style="font-weight:600">{b.name}</div><div class="note">{b.source === 'upload' ? (b.rightsConfirmed ? t('Upload · you confirmed you hold the rights') : t('Upload')) : t(b.license?.label)}</div></div>
            <span class="badge b-key">{g.curatedOnly ? t('On the shelf') : t('Locked to this group')}</span><button type="button" class="small" onclick={() => unlock(b.id)}>{t('Remove')}</button></li>{/each}
          {#if !g.books.length}<li class="note">{t('No books yet.')}</li>{/if}
        </ul>
        <div class="row"><button type="button" class="btn2" onclick={() => (adding = true)}>{g.curatedOnly ? t('Add a book to the shelf') : t('Lock a book to this group')}</button></div>
        <label class="field">{t('“How to get access” link for people outside the group')}<input class="input" type="url" bind:value={g.accessLink} placeholder="https://your-shop-or-donation-page"></label>
      {/if}
      <div class="row" style="justify-content:space-between">{#if !g.builtin}<button type="button" class="btn2" onclick={removeGroup}>{t('Delete group')}</button>{:else}<span></span>{/if}<button type="button" class="btn" onclick={save}>{t('Save group')}</button></div>
    </section>
  {/if}
</AdminShell>

{#if adding}
  <Dialog title={g.curatedOnly ? t('Add a book to the shelf') : t('Lock a book to this group')} onClose={() => (adding = false)}>
    {#if g.buyable}<p class="note">{t('This group can be bought, so translations whose licence forbids commercial use cannot be added.')}</p>{/if}
    <p class="note">{t('For your own uploads you are responsible for having the rights.')}</p>
    <ul class="bl" style="max-height:50vh;overflow:auto">
      {#each lockable as x}
        {@const blocked = g.buyable && !(x.rules?.lockToBuyable)}
        <li><div style="flex:1"><div style="font-weight:600">{x.name}</div><div class="note">{blocked ? (x.source === 'upload' ? t('Confirm on its upload page that you hold the rights before locking it to a group that can be bought.') : t("Can't be locked here: its licence ({lic}) forbids commercial use, and this group can be bought.", { lic: x.license?.label ? t(x.license.label) : t('unknown') })) : x.source === 'upload' ? t('Your upload') : t(x.license?.label)}</div></div>
          {#if blocked}<span class="badge b-nd">{t('Not allowed')}</span>{:else}<button type="button" class="small" onclick={() => lock(x.id)}>{t('Add')}</button>{/if}</li>
      {/each}
    </ul>
  </Dialog>
{/if}
{#if newDlg}
  <Dialog title={t('New group')} onClose={() => (newDlg = false)}>
    <form onsubmit={create} style="display:flex;flex-direction:column;gap:14px"><label class="field">{t('Name')}<input class="input" bind:value={newName} required maxlength="40" placeholder={t('For example Supporter or Kids')}></label><button class="btn">{t('Create group')}</button></form>
  </Dialog>
{/if}

<style>
  .gc { text-align: left; display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border-radius: 10px; border: 1.5px solid var(--line); background: var(--field); color: var(--ink); cursor: pointer; min-height: 44px; }
  .gc[aria-pressed='true'] { border: 2px solid var(--accent); }
  .gc strong { font-size: 15px; } .d { font-size: 13px; color: var(--muted2); }
  .u { font-size: 14px; font-weight: 400; white-space: nowrap; }
  .bl { list-style: none; margin: 0; padding: 0; } .bl li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid var(--line3); }
</style>
