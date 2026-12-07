<script>
  import { t } from '../lib/i18n.js';
  let { tr, showExplain = true } = $props();
  const l = $derived(tr.license || {});
  const kind = $derived(tr.source === 'apibible' ? 'key' : tr.source === 'upload' ? 'grey' : l.publicDomain ? 'pd' : l.derivatives ? 'cc' : 'nd');
</script>
<span class="badge b-{kind}">{tr.source === 'apibible' ? t('Licensed via your API key') : tr.source === 'upload' ? t('Your upload') : t(l.label || 'Open licence')}</span>
{#if tr.source === 'apibible'}
  <span class="badge b-grey">{t('AI explains from BSB')}</span>
{:else if showExplain}
  <span class="badge b-pd">{t('AI explain')}</span>
{/if}
{#if tr.rules?.aiRewrite}<span class="badge b-pd">{t('AI rewrite')}</span>{:else}<span class="badge b-nd">{t('No AI rewrite')}</span>{/if}
