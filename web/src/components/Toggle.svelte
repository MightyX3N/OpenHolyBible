<script>
  let { checked = $bindable(false), label, desc = '', disabled = false, onchange } = $props();
</script>
<label class="toggle">
  <input type="checkbox" bind:checked {disabled} onchange={() => onchange?.(checked)}>
  <span class="track" aria-hidden="true"></span>
  <span><span class="t1">{label}</span>{#if desc}<span class="t2">{desc}</span>{/if}</span>
</label>
