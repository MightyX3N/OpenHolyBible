<script>
  // Every bookmark and highlight, newest first, grouped by Bible or book. Tap one to read there.
  import { onMount } from 'svelte';
  import Topbar from '../components/Topbar.svelte';
  import Icon from '../lib/Icon.svelte';
  import { get, del } from '../lib/api.js';
  import { t } from '../lib/i18n.js';

  let marks = $state(null); let error = $state('');
  onMount(load);
  async function load() { try { marks = await get('/api/bookmarks'); } catch (e) { error = e.message; } }
  const groups = $derived.by(() => {
    const out = new Map();
    for (const m of marks || []) { const k = m.translation_id; if (!out.has(k)) out.set(k, { name: m.translation_name || k, doc: m.translation_kind === 'document', list: [] }); out.get(k).list.push(m); }
    return [...out.entries()];
  });
  async function remove(m) { await del(`/api/bookmarks/${m.id}`); marks = marks.filter((x) => x.id !== m.id); }
  const COLORS = { yellow: '#F3DFA8', green: '#BEE0BE', blue: '#BED2EC' };
</script>

<div class="app"><Topbar />
  <main class="page-main">
    <h1 class="title">{t('Bookmarks')}</h1>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if marks && !marks.length}
      <div class="empty"><Icon name="bookmark" size={40} /><h2>{t('No bookmarks yet')}</h2><p class="note">{t('While reading, tap a verse and then the bookmark to keep it here, with a colour or a note.')}</p></div>
    {/if}
    {#each groups as [tid, g] (tid)}
      <section class="grp">
        <div class="sec-h"><h2>{g.name}</h2></div>
        <div class="list">
          {#each g.list as m (m.id)}
            <div class="bm">
              <a class="lrow" href="/read?t={encodeURIComponent(tid)}&b={m.book_id}&c={m.chapter}&v={m.verse}">
                <span class="dot" style="background:{COLORS[m.color] || 'var(--line)'}"></span>
                <span class="lt"><b>{g.doc ? m.book_name || m.book_id : `${m.book_name || m.book_id} ${m.chapter}:${m.verse}`}</b>
                  {#if m.text}<span class="vt">{m.text}</span>{/if}
                  {#if m.note}<span class="nt">{m.note}</span>{/if}</span>
              </a>
              <button type="button" class="iconbtn" aria-label={t('Remove bookmark')} onclick={() => remove(m)}><Icon name="trash" size={18} /></button>
            </div>
          {/each}
        </div>
      </section>
    {/each}
  </main>
</div>

<style>
  .app { min-height: 100dvh; display: flex; flex-direction: column; }
  .grp { display: flex; flex-direction: column; gap: 12px; max-width: 900px; }
  .bm { display: flex; align-items: center; padding-right: 8px; }
  .bm .lrow { align-items: flex-start; padding: 14px 16px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 6px; flex: none; }
  .lt b { color: var(--accent); font-size: 14px !important; }
  .vt { font-family: var(--serif); font-size: 16px !important; line-height: 1.5; color: var(--ink) !important; margin-top: 2px; display: -webkit-box !important; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .nt { font-style: italic; margin-top: 4px; }
  .bm .iconbtn { color: var(--muted2); }
  .empty { margin: 8vh auto 0; max-width: 440px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--muted2); }
  .empty h2 { margin: 6px 0 0; color: var(--ink); font-size: 22px; }
</style>
