<script>
  // A book cover: the picture from the file when there is one, otherwise a cloth cover made from the title.
  let { title = '', sub = '', src = null, w = 132, h = 192, progress = null, badge = '' } = $props();

  // colours come from the title, so every book keeps its own look without a fixed list per book
  function hue(s) { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.codePointAt(0)) >>> 0; return x % 360; }
  const hh = $derived(hue(title));
  let broken = $state(false);
  // type and spacing follow the cover's own size
  const fs = $derived(Math.max(10, Math.round(w / 8.2)));
</script>

<span class="cover" class:tiny={w < 60} style="width:{w}px;height:{h}px" aria-hidden="true">
  {#if src && !broken}
    <img {src} alt="" loading="lazy" onerror={() => (broken = true)}>
  {:else}
    <span class="cloth" style="background-color:hsl({hh} 34% 27%)"></span>
    {#if w >= 60}
      <span class="txt" style="padding:0 {Math.round(w * 0.12)}px">
        <span class="t" style="font-size:{fs}px">{title}</span>
        {#if sub}<span class="s" style="font-size:{Math.max(8, Math.round(fs * 0.6))}px">{sub}</span>{/if}
      </span>
    {:else}
      <span class="rule"></span>
    {/if}
  {/if}
  {#if progress != null}<span class="pr"><span style="width:{Math.max(2, Math.min(100, progress))}%"></span></span>{/if}
  {#if badge}<span class="bd">{badge}</span>{/if}
</span>

<style>
  .cover { position: relative; display: block; flex: none; border-radius: 3px 6px 6px 3px; overflow: hidden; background: var(--paper2);
    box-shadow: 0 1px 2px rgba(0,0,0,.25), 0 10px 20px -8px rgba(0,0,0,.4); }
  .cover.tiny { border-radius: 2px 4px 4px 2px; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cloth { position: absolute; inset: 0; background-image: repeating-linear-gradient(45deg, rgba(255,255,255,.025) 0 2px, rgba(0,0,0,.03) 2px 4px); }
  .txt { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: #F4ECDD; }
  .t { font-family: var(--serif); font-weight: 500; line-height: 1.15; padding: .5em 0; border-top: 1px solid rgba(244,236,221,.5); border-bottom: 1px solid rgba(244,236,221,.5);
    overflow: hidden; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; max-width: 100%; overflow-wrap: anywhere; }
  .s { margin-top: .8em; font-family: var(--sans); letter-spacing: .04em; opacity: .8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .rule { position: absolute; left: 15%; right: 15%; top: 45%; height: 1px; background: rgba(244,236,221,.5); box-shadow: 0 6px 0 rgba(244,236,221,.5); }
  .cover::after { content: ''; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(90deg, rgba(0,0,0,.25) 0, rgba(255,255,255,.08) 4%, rgba(0,0,0,0) 9%); }
  .pr { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(0,0,0,.25); z-index: 1; }
  .pr span { display: block; height: 4px; background: #F3DFA8; }
  .bd { position: absolute; top: 8px; right: 8px; font: 600 10px var(--sans); padding: 3px 7px; border-radius: 99px; background: var(--paper); color: var(--ink); z-index: 1; }
</style>
