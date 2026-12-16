<script lang="ts">
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';
  let { checked = $bindable(false), disabled = false, available = true }: { checked?: boolean; disabled?: boolean; available?: boolean } = $props();
</script>

<CheckboxField label="Run Lighthouse audit"
  hint={available ? 'Run a separate desktop Chromium audit on the first step or every step. Each audit deducts one additional test step. Requires a page without authentication or request modifications.' : 'Lighthouse is unavailable at this location. Choose another location to include an audit.'}
  hintDisplay="tooltip" bind:checked {disabled}/>
