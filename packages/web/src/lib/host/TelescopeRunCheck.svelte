<script lang="ts">
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';

  let { label, hint, checked = $bindable(false), disabled = false }: {
    label: string;
    hint: string;
    checked?: boolean;
    disabled?: boolean;
  } = $props();
</script>

<CheckboxField {label} {hint} hintDisplay="tooltip" bind:checked {disabled}/>
