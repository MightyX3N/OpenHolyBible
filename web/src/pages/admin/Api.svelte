<script>
  import { onMount } from 'svelte';
  import AdminShell from '../../components/AdminShell.svelte';
  import Dialog from '../../components/Dialog.svelte';
  import { get, post, put, del } from '../../lib/api.js';
  import { t } from '../../lib/i18n.js';

  const SCOPES = ['users:read', 'users:write', 'groups:assign', 'invites:create', 'progress:read', 'limits:read'];
  let keys = $state([]); let hooks = $state(null); let error = $state('');
  let name = $state(''); let scopes = $state(['users:read', 'groups:assign']); let shownKey = $state(null);
  let hookDlg = $state(null); let shownSecret = $state(null); let detail = $state(null);
  async function load() { try { keys = await get('/api/admin/api-keys'); hooks = await get('/api/admin/webhooks'); } catch (e) { error = e.message; } }
  onMount(load);
  async function createKey() { error = ''; try { shownKey = (await post('/api/admin/api-keys', { name, scopes })).key; name = ''; load(); } catch (e) { error = e.message; } }
  async function saveHook(e) {
    e.preventDefault(); error = '';
    try {
      if (hookDlg.id) await put(`/api/admin/webhooks/${hookDlg.id}`, hookDlg);
      else shownSecret = (await post('/api/admin/webhooks', hookDlg)).secret;
      hookDlg = null; load();
    } catch (err) { error = err.message; }
  }
  async function test(h) { const r = await post(`/api/admin/webhooks/${h.id}/test`); alert(r.status === 'delivered' ? t('Delivered ({code}).', { code: r.code }) : t('Not delivered ({code}). It will not be retried.', { code: r.code ?? t('no answer') })); load(); }
  const when = (ms) => { if (!ms) return t('Never'); const d = (Date.now() - ms) / 86400e3; return d < 1 ? t('Today') : d < 2 ? t('Yesterday') : t('{n} days ago', { n: Math.floor(d) }); };
</script>

<AdminShell active="api">
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <section class="card"><h2>{t('API keys')}</h2>
    <ul class="kl">
      {#each keys as k (k.id)}<li><div style="flex:1 1 220px"><div style="font-weight:600">{k.name}</div><div class="note">{k.prefix}… · {t('Last used')} {when(k.last_used).toLowerCase()}</div></div>
        <div class="row" style="gap:6px">{#each k.scopes as s}<span class="badge b-grey">{s}</span>{/each}</div>
        <button type="button" class="small" onclick={async () => { if (confirm(t('Revoke this key? Systems using it stop working.'))) { await del(`/api/admin/api-keys/${k.id}`); load(); } }}>{t('Revoke')}</button></li>{/each}
      {#if !keys.length}<li class="note">{t('No keys yet.')}</li>{/if}
    </ul>
    <div class="newkey">
      <label class="field" style="grid-column:1/-1">{t('New key name')}<input class="input" bind:value={name} placeholder={t('What is this key for?')}></label>
      <span style="grid-column:1/-1;font-size:13px;font-weight:600;margin-top:8px">{t('Allowed to')}</span>
      {#each SCOPES as s}<label class="check" style="min-height:32px;color:var(--ink)"><input type="checkbox" checked={scopes.includes(s)} onchange={(e) => (scopes = e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))}><code>{s}</code></label>{/each}
      <button type="button" class="btn" style="grid-column:1/-1;justify-self:start;margin-top:8px" onclick={createKey} disabled={!name || !scopes.length}>{t('Create key')}</button>
    </div>
    <p class="note">{@html t('The key is shown once. Full documentation is at <a href="/api/docs" target="_blank">/api/docs</a> on your server.')}</p>
  </section>

  {#if hooks}
    <section class="card"><h2>{t('Webhooks')}</h2>
      {#each hooks.hooks as h (h.id)}
        <div class="hk">
          <div class="row" style="gap:10px"><code style="font-size:14px;word-break:break-all">{h.url}</code><span class="badge {h.active ? 'b-pd' : 'b-grey'}">{h.active ? t('Active') : t('Paused')}</span>
            <span class="row" style="margin-left:auto"><button type="button" class="small" onclick={() => (hookDlg = { ...h })}>{t('Edit')}</button><button type="button" class="small" onclick={() => test(h)}>{t('Send test')}</button>
              <button type="button" class="small" onclick={async () => { if (confirm(t('Delete this webhook?'))) { await del(`/api/admin/webhooks/${h.id}`); load(); } }}>{t('Delete')}</button></span></div>
          <div class="row" style="gap:6px">{#each h.events as e}<span class="badge b-grey">{e}</span>{/each}</div>
          <span class="note">{t("Every delivery is signed with this webhook's secret (…{end}), so the receiver can check it really came from your server.", { end: h.secretEnd })}</span>
        </div>
      {/each}
      <button type="button" class="btn2" style="align-self:flex-start" onclick={() => (hookDlg = { url: '', events: ['user.created', 'user.limit_reached', 'group.changed'], active: true })}>{t('Add webhook')}</button>
      <h3 class="h3">{t('Recent deliveries')}</h3>
      {#if !hooks.deliveries.length}<p class="note">{t('Nothing sent yet.')}</p>{:else}
        <div class="scrollx"><table class="t"><thead><tr><th scope="col">{t('Event')}</th><th scope="col">{t('Result')}</th><th scope="col">{t('When')}</th><th scope="col"><span class="sr">{t('Actions')}</span></th></tr></thead><tbody>
          {#each hooks.deliveries as d (d.id)}
            <tr><td><code>{d.event}</code>{d.data?.username ? ` · ${d.data.username}` : ''}</td>
              <td><span class="badge {d.status === 'delivered' ? 'b-pd' : d.status === 'pending' ? 'b-grey' : 'b-nd'}">{d.status === 'delivered' ? `${d.code} OK` : d.status === 'retrying' ? t('Failed · retrying') : d.status === 'failed' ? t('Failed') : t('Waiting')}</span></td>
              <td>{when(d.at)}</td>
              <td style="text-align:right">{#if d.status === 'delivered'}<button type="button" class="small" onclick={() => (detail = d)}>{t('Details')}</button>{:else}<button type="button" class="small" onclick={async () => { await post(`/api/admin/webhook-deliveries/${d.id}/retry`); load(); }}>{t('Retry now')}</button>{/if}</td></tr>
          {/each}
        </tbody></table></div>
      {/if}
    </section>
  {/if}
</AdminShell>

{#if shownKey}
  <Dialog title={t('Your new API key')} onClose={() => (shownKey = null)}>
    <p class="warnbox">{t('Copy it now. It is not shown again.')}</p>
    <input class="input" readonly value={shownKey} onfocus={(e) => e.target.select()} style="font-family:monospace">
    <button type="button" class="btn" onclick={() => navigator.clipboard?.writeText(shownKey)}>{t('Copy')}</button>
  </Dialog>
{/if}
{#if shownSecret}
  <Dialog title={t('Webhook signing secret')} onClose={() => (shownSecret = null)}>
    <p class="warnbox">{t('Give this secret to the system that receives the webhook, so it can check signatures. It is not shown again.')}</p>
    <input class="input" readonly value={shownSecret} onfocus={(e) => e.target.select()} style="font-family:monospace">
  </Dialog>
{/if}
{#if hookDlg}
  <Dialog title={hookDlg.id ? t('Edit webhook') : t('Add webhook')} onClose={() => (hookDlg = null)}>
    <form onsubmit={saveHook} style="display:flex;flex-direction:column;gap:14px">
      <label class="field">{t('Address that receives the events')}<input class="input" type="url" bind:value={hookDlg.url} required placeholder="https://"></label>
      <fieldset style="border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:4px"><legend style="font-size:13px;font-weight:600;margin-bottom:6px">{t('Events')}</legend>
        {#each hooks.events as e}<label class="check" style="color:var(--ink)"><input type="checkbox" checked={hookDlg.events.includes(e)} onchange={(ev) => (hookDlg.events = ev.target.checked ? [...hookDlg.events, e] : hookDlg.events.filter((x) => x !== e))}><code>{e}</code></label>{/each}</fieldset>
      {#if hookDlg.id}<label class="check" style="color:var(--ink)"><input type="checkbox" bind:checked={hookDlg.active}>{t('Active')}</label>{/if}
      <button class="btn">{t('Save')}</button>
    </form>
  </Dialog>
{/if}
{#if detail}
  <Dialog title={detail.event} onClose={() => (detail = null)}><pre style="margin:0;white-space:pre-wrap;font-size:13px;background:var(--paper2);padding:12px;border-radius:8px">{JSON.stringify(detail.data, null, 2)}</pre></Dialog>
{/if}

<style>
  .kl { list-style: none; margin: 0; padding: 0; } .kl li { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid var(--line3); }
  .newkey { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 4px 12px; padding: 14px; border-radius: 10px; background: var(--paper); }
  .hk { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line3); }
</style>
