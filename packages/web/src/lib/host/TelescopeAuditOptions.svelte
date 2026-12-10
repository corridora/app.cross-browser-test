<script lang="ts">
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';
  let { checked = $bindable(false), disabled = false }: { checked?: boolean; disabled?: boolean } = $props();
</script>

<CheckboxField label="Run Lighthouse audit" hint="Undergoing internal testing" hintDisplay="tooltip" bind:checked {disabled}/>
