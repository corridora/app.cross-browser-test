<script lang="ts">
  import SelectField from '@corridora/design-system/components/SelectField.svelte';
  import TelescopeRunCheck from './TelescopeRunCheck.svelte';
  import TelescopeAuditOptions from './TelescopeAuditOptions.svelte';
  import TelescopePublicResultField from './TelescopePublicResultField.svelte';

  let { lighthouseMode = $bindable<"first-step" | "per-step">("first-step"), lighthouse = $bindable(false), repeatView = $bindable(false), publicResult = $bindable(false), disabled = false, sharingDisabled = false, lighthouseAvailable = false }: {
    lighthouse?: boolean;
    lighthouseMode?: "first-step" | "per-step";
    repeatView?: boolean;
    publicResult?: boolean;
    disabled?: boolean;
    sharingDisabled?: boolean;
    lighthouseAvailable?: boolean;
  } = $props();
</script>

<fieldset class="run-checks">
  <legend>Extra</legend>
  <div class="checks">
    <TelescopeAuditOptions bind:checked={lighthouse} disabled={disabled || !lighthouseAvailable} available={lighthouseAvailable}/>
    {#if lighthouse}<SelectField label="Lighthouse steps" bind:value={lighthouseMode} {disabled}
      options={[{ value: 'first-step', label: 'First step only' }, { value: 'per-step', label: 'Every step' }]}/>{/if}
    <TelescopeRunCheck label="Repeat view" bind:checked={repeatView} {disabled}
      hint="Run a second view in the same browser session. Cache reuse depends on the location request-routing policy. Each repeat view counts as a test step. Scripted navigations in the repeat view also count."/>
    <TelescopePublicResultField bind:checked={publicResult} disabled={disabled || sharingDisabled}/>
  </div>
</fieldset>

<style>
  .run-checks { min-width: 0; margin: 0; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--radius); }
  legend { padding-inline: var(--space-1); color: var(--ink); font-size: var(--font-size-ui); font-weight: 600; }
  .checks { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3) var(--space-5); }
</style>
