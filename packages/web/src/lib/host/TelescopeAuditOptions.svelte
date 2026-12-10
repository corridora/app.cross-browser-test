<script lang="ts">
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';
  import Tooltip from '@corridora/design-system/components/Tooltip.svelte';
  let { checked = $bindable(false), disabled = false }: { checked?: boolean; disabled?: boolean } = $props();
</script>

<Tooltip content="Undergoing internal testing">
  {#snippet trigger(props)}
    <div class="audit-option" role="presentation"
      onpointerenter={props.onpointerenter} onpointerleave={props.onpointerleave}>
      <CheckboxField label="Run Lighthouse audit" bind:checked {disabled}/>
      <sup class="check-help">
        <button type="button" class="cx-tooltip-trigger" aria-label="About Run Lighthouse audit" {...props}>?</button>
      </sup>
    </div>
  {/snippet}
</Tooltip>

<style>
  .audit-option { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
  .check-help { align-self: flex-start; font-size: inherit; line-height: 1; }
  .cx-tooltip-trigger { position: relative; top: -0.4em; vertical-align: super; }
</style>
