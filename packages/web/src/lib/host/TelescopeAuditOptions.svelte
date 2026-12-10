<script lang="ts">
  import TelescopeRunCheck from './TelescopeRunCheck.svelte';
  let { checked = $bindable(false), disabled = false }: { checked?: boolean; disabled?: boolean } = $props();
</script>
<TelescopeRunCheck label="Run Lighthouse audit" bind:checked {disabled}
  hint="Undergoing internal testing"/>
