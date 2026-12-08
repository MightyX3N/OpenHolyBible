<script>
  import Logo from './Logo.svelte';
  import { session } from '../lib/session.svelte.js';
  import { t } from '../lib/i18n.js';
  let { children } = $props();
</script>
<div class="auth">
  <section class="side">
    <div class="brand"><Logo color="#E9D9B8" /><span>{session.status?.serverName}</span></div>
    <blockquote>Thy word is a lamp unto my feet, and a light unto my path.<footer>Psalm 119:105 · KJV</footer></blockquote>
    <p class="by">{t('Powered by OpenHolyBible')}</p>
  </section>
  <main><div class="inner">{@render children()}</div></main>
</div>
<style>
  .auth { min-height: 100vh; display: flex; flex-wrap: wrap; background: var(--bg); }
  .side { flex: 1 1 360px; background: var(--paper2); color: var(--ink); border-right: 1px solid var(--line2); padding: clamp(32px, 6vw, 72px); display: flex; flex-direction: column; justify-content: space-between; gap: 40px; }
  .brand { display: flex; align-items: center; gap: 10px; } .brand span { font: 700 18px var(--sans); letter-spacing: -.01em; }
  blockquote { margin: 0; font-family: var(--serif); font-size: clamp(28px, 3.2vw, 40px); line-height: 1.25; font-style: italic; }
  footer { margin-top: 16px; font-family: var(--sans); font-style: normal; font-size: 14px; color: var(--muted2); }
  .by { margin: 0; font-size: 13px; color: var(--muted2); }
  main { flex: 999 1 420px; min-width: 0; padding: clamp(32px, 6vw, 72px) clamp(20px, 5vw, 64px); display: flex; align-items: center; justify-content: center; }
  .inner { width: 100%; max-width: 460px; display: flex; flex-direction: column; gap: 20px; }
  @media (max-width: 700px) {
    .side { flex-basis: 100%; padding: 20px 20px 22px; gap: 14px; }
    blockquote { font-size: 19px; line-height: 1.3; } footer, .by { display: none; }
    main { padding: 24px 20px 32px; align-items: flex-start; }
  }
</style>
