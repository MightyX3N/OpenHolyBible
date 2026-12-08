<script>
  // A book cover: the picture from the file when there is one, otherwise a cloth cover made from the title.
  let { title = '', sub = '', src = null, w = 132, h = 192, progress = null, badge = '' } = $props();

  // colours come from the title, so every book keeps its own look without a fixed list per book
  function hue(s) { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.codePointAt(0)) >>> 0; return x % 360; }
  const hh = $derived(hue(title));
  const c1 = $derived(`hsl(${hh} 42% 30%)`);
  const c2 = $derived(`hsl(${(hh + 12) % 360} 48% 14%)`);
  let broken = $state(false);
  const small = $derived(w <= 110);
</script>

<span class="cover" class:tiny={w < 60} style="width:{w}px;height:{h}px" aria-hidden="true">
  {#if src && !broken}
    <img {src} alt="" loading="lazy" onerror={() => (broken = true)}>
  {:else}
    <span class="cloth" style="background:linear-gradient(160deg, {c1}, {c2})"></span>
    {#if w >= 60}
      <span class="frame"></span>
      <span class="t" style="font-size:{small ? 14 : 17}px">{title}</span>
      {#if sub}<span class="s">{sub}</span>{/if}
    {/if}
  {/if}
  {#if progress != null}<span class="pr"><span style="width:{Math.max(2, Math.min(100, progress))}%"></span></span>{/if}
  {#if badge}<span class="bd">{badge}</span>{/if}
</span>

<style>
  .cover.tiny { border-radius: 2px 4px 4px 2px; box-shadow: none; }
  .cover { position: relative; display: block; flex: none; border-radius: 3px 6px 6px 3px; overflow: hidden; box-shadow: 0 10px 18px rgba(0,0,0,.35), inset 4px 0 0 rgba(0,0,0,.18); background: var(--paper2); }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cloth { position: absolute; inset: 0; }
  .frame { position: absolute; inset: 10px; border: 1px solid rgba(255,255,255,.35); border-radius: 3px; }
  .t { position: absolute; left: 14px; right: 14px; top: 26px; font: 500 17px/1.15 var(--serif); color: #fff; text-align: center; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; }
  .s { position: absolute; left: 14px; right: 14px; bottom: 20px; font: 500 10px var(--sans); letter-spacing: .08em; text-transform: uppercase; color: rgba(255,255,255,.8); text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pr { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(0,0,0,.25); }
  .pr span { display: block; height: 4px; background: var(--hl); }
  .bd { position: absolute; top: 8px; right: 8px; font: 600 10px var(--sans); padding: 3px 6px; border-radius: 99px; background: var(--field); color: var(--ink); }
  .cover::after { content: ''; position: absolute; inset: 0; box-shadow: inset 4px 0 0 rgba(0,0,0,.18); pointer-events: none; }
</style>
