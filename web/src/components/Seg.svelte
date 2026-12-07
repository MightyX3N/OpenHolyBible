<script>
  let { label, options, value = $bindable(), onchange } = $props();
</script>
<div style="display:flex;flex-direction:column;gap:6px">
  <span style="font-size:13px;font-weight:500">{label}</span>
  <div class="seg" role="group" aria-label={label}>
    {#each options as o}
      <button type="button" aria-pressed={value === o.value} onclick={() => { value = o.value; onchange?.(o.value); }}>{o.label}</button>
    {/each}
  </div>
</div>
