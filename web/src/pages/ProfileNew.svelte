<script>
  // New profile (also the first one on a new device): name, colour, an optional PIN, kid or grown-up, who looks after a kid.
  import { onMount, tick } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import Toggle from '../components/Toggle.svelte';
  import { get, post, put } from '../lib/api.js';
  import { session, refresh } from '../lib/session.svelte.js';
  import { navigate, route } from '../lib/router.svelte.js';
  import { t } from '../lib/i18n.js';

  const first = !!route.query.get('first');
  const COLORS = $derived(session.status?.profileColors || ['#7A2E24']);
  let name = $state(first ? '' : ''); let color = $state(''); let usePin = $state(!first); let kid = $state(false);
  let digits = $state(['', '', '', '']); let managedBy = $state(''); let profiles = $state([]);
  let error = $state(''); let busy = $state(false);
  let boxes = [];

  onMount(async () => {
    try { profiles = await get('/api/account/profiles'); } catch {}
    color = COLORS[(first ? 0 : profiles.length) % COLORS.length];
    managedBy = String(profiles.find((p) => p.current && !p.isChild)?.id || profiles.find((p) => !p.isChild)?.id || '');
  });
  const grownUps = $derived(profiles.filter((p) => !p.isChild && (p.displayName || p.current)));

  async function digit(i, e) {
    const v = e.target.value.replace(/\D/g, '').slice(-1);
    digits[i] = v;
    if (v && i < 3) { await tick(); boxes[i + 1]?.focus(); }
  }
  function back(i, e) { if (e.key === 'Backspace' && !digits[i] && i > 0) boxes[i - 1]?.focus(); }

  async function save(e) {
    e.preventDefault(); error = '';
    const pin = digits.join('');
    if (!name.trim()) { error = t('Give the profile a name.'); return; }
    if (usePin && !/^\d{4}$/.test(pin)) { error = t('The PIN must be 4 digits.'); return; }
    busy = true;
    try {
      if (first) {
        // the first profile on a device is the device's own (grown-up) profile
        await put('/api/me', { displayName: name.trim(), avatarColor: color });
        if (usePin) await put('/api/me/pin', { pin });
        await refresh();
        const then = route.query.get('then');
        const trs = await get('/api/translations');
        navigate(then === 'connect' ? '/connect' : trs.some((x) => x.status === 'ready') ? '/library' : '/translations?first=1');
      } else {
        await post('/api/family', { name: name.trim(), color, pin: usePin ? pin : null, kid, managedBy: kid && managedBy ? +managedBy : undefined });
        await refresh();
        navigate('/who');
      }
    } catch (err) { error = err.message; } finally { busy = false; }
  }
</script>

<div class="wrap">
  <header>
    {#if !first}<a href="/who" class="bk" aria-label={t('Back')}><Icon name="prev" /></a>{:else}<span class="bk"></span>{/if}
    <h1>{first ? t('Your profile') : t('New profile')}</h1><span class="bk"></span>
  </header>
  <form onsubmit={save}>
    {#if first}<p class="note intro">{t('Who will read on this device? You can add more profiles, for family or kids, later.')}</p>{/if}
    <div class="avwrap"><span class="av" style="background:{color}">{(name.trim() || '?')[0].toUpperCase()}</span></div>
    <label class="field">{t('Name')}<input class="input" bind:value={name} maxlength="40" placeholder={t('First name or nickname')} required></label>
    <div class="field"><span>{t('Colour')}</span>
      <div role="radiogroup" aria-label={t('Colour')} class="sw">{#each COLORS as c}<button type="button" role="radio" aria-checked={color === c} aria-label={c} style="background:{c}" onclick={() => (color = c)}></button>{/each}</div></div>
    <div>
      <Toggle checked={usePin} label={t('Use a PIN')} desc={t('Ask for a 4-digit PIN before opening this profile.')} onchange={(v) => (usePin = v)} />
      {#if usePin}
        <div class="pin" role="group" aria-label={t('4-digit PIN')}>
          {#each [0, 1, 2, 3] as i}<input bind:this={boxes[i]} type="password" inputmode="numeric" maxlength="2" aria-label={t('Digit {n}', { n: i + 1 })} value={digits[i]} oninput={(e) => digit(i, e)} onkeydown={(e) => back(i, e)}>{/each}
        </div>
      {/if}
      {#if !first}
        <Toggle checked={kid} label={t('Kid profile')} desc={t('Kids shelf and kid-friendly AI. A grown-up manages the PIN and settings.')} onchange={(v) => (kid = v)} />
        {#if kid && grownUps.length}<label class="field" style="padding-top:12px">{t('Managed by')}<select class="input" bind:value={managedBy}>{#each grownUps as g}<option value={String(g.id)}>{g.displayName || t('You')}</option>{/each}</select></label>{/if}
      {/if}
    </div>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn go" disabled={busy}>{first ? t('Continue') : t('Add profile')}</button>
  </form>
</div>

<style>
  .wrap { min-height: 100vh; background: var(--paper); display: flex; flex-direction: column; align-items: center; }
  header { width: 100%; max-width: 560px; display: flex; align-items: center; padding: 8px 8px 0; box-sizing: border-box; }
  .bk { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; color: var(--ink); }
  h1 { flex: 1; text-align: center; margin: 0; font-size: 16px; font-weight: 600; }
  form { width: 100%; max-width: 560px; flex: 1; padding: 14px 20px 22px; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; }
  .intro { margin: 0; text-align: center; }
  .avwrap { display: flex; justify-content: center; }
  .av { width: 84px; height: 84px; border-radius: 22px; color: #fff; display: flex; align-items: center; justify-content: center; font: 600 35px var(--sans); }
  .sw { display: flex; gap: 10px; flex-wrap: wrap; }
  .sw button { width: 36px; height: 36px; border-radius: 10px; border: 0; cursor: pointer; }
  .sw button[aria-checked='true'] { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--ink); }
  .pin { display: flex; gap: 10px; justify-content: center; padding: 12px 0 4px; }
  .pin input { width: 46px; height: 54px; border-radius: 10px; border: 1.5px solid var(--line); background: var(--field); text-align: center; font-size: 22px; color: var(--ink); box-sizing: border-box; }
  .go { margin-top: auto; }
</style>
