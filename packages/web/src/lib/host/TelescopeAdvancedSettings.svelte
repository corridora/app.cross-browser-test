<script lang="ts">
  import { flushSync } from 'svelte';
  import type { Snippet } from 'svelte';
  import Tabs from '@corridora/design-system/components/Tabs.svelte';
  import SubPanel from '@corridora/design-system/components/SubPanel.svelte';
  import Tooltip from '@corridora/design-system/components/Tooltip.svelte';

  let { general, throttling, scripting, bulk, requests, browser }: {
    general: Snippet;
    throttling: Snippet;
    scripting: Snippet;
    bulk?: Snippet;
    requests?: Snippet;
    browser?: Snippet;
  } = $props();

  const idPrefix = $props.id();
  const tabs = $derived([
    { id: 'general', label: 'General', content: general, disabled: false },
    { id: 'throttling', label: 'Throttling', content: throttling, disabled: false },
    ...(requests ? [{ id: 'requests', label: 'Requests', content: requests, disabled: false }] : []),
    ...(browser ? [{ id: 'browser', label: 'Browser', content: browser, disabled: false }] : []),
    { id: 'scripting', label: 'Scripting', ariaLabel: 'Scripting (Undergoing internal testing)', unavailableHint: 'Undergoing internal testing', content: scripting, disabled: true },
    ...(bulk ? [{ id: 'bulk', label: 'Bulk testing', ariaLabel: 'Bulk testing (In development)', unavailableHint: 'In development', content: bulk, disabled: true }] : []),
  ]);
  let activeTab = $state('general');
  let expanded = $state(false);
  let unavailableAnchor = $state<HTMLButtonElement | null>(null);
  let unavailableOpen = $state(false);
  const unavailableHint = $derived(tabs.find(tab => unavailableAnchor?.id === `${idPrefix}-tab-${tab.id}`)?.unavailableHint ?? '');
  let revealingInvalid = false;

  // Use tab-bar hover events to show help for native disabled buttons.
  function showUnavailable(event: Event) {
    if (!(event.target instanceof Element) || event.target.closest('[role="tooltip"]')) return;
    unavailableAnchor = event.target.closest<HTMLButtonElement>('[role="tab"]:disabled');
    unavailableOpen = Boolean(unavailableAnchor);
  }

  function revealInvalid(event: Event) {
    if (revealingInvalid || !(event.target instanceof HTMLElement)) return;
    const tab = event.target.closest<HTMLElement>('[data-advanced-tab]')?.dataset.advancedTab;
    if (!tab || !tabs.some(option => option.id === tab && !option.disabled)) return;

    // Native form validation can report several fields during a single submission.
    revealingInvalid = true;
    setTimeout(() => { revealingInvalid = false; }, 0);
    flushSync(() => { expanded = true; activeTab = tab; });
  }
</script>

{#snippet emptyTrigger()}{/snippet}

<div class="advanced-settings" oninvalidcapture={revealInvalid}>
  <SubPanel title="Advanced settings" collapsible bind:expanded>
  <div class="settings">
    <div class="advanced-tabs" role="presentation" onpointerover={showUnavailable}
      onpointerleave={() => unavailableOpen = false} onfocusin={showUnavailable}
      onfocusout={() => unavailableOpen = false}>
      <Tabs {tabs} bind:value={activeTab} label="Advanced settings" {idPrefix} externalPanels/>
      <Tooltip content={unavailableHint} anchorElement={unavailableAnchor} bind:open={unavailableOpen} trigger={emptyTrigger}/>
    </div>
    <div class="tab-panels">
      {#each tabs as tab (tab.id)}
        <div class="cx-tab-panel" id={`${idPrefix}-panel-${tab.id}`} role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-${tab.id}`} tabindex="0" data-advanced-tab={tab.id}
          hidden={activeTab !== tab.id}>
          {#if !tab.disabled}{@render tab.content()}{/if}
        </div>
      {/each}
    </div>
  </div>
  </SubPanel>
</div>

<style>
  .advanced-settings { min-width: 0; }
  .settings { display: grid; gap: var(--space-3); min-width: 0; }
  .tab-panels { position: relative; min-width: 0; }
  .cx-tab-panel { position: absolute; inset: 0; overflow: auto; }
  .cx-tab-panel:not([hidden]) { display: grid; align-content: start; gap: var(--space-4); }
  /* Keep Throttling in flow to size every tab, including at narrower widths. */
  .cx-tab-panel[data-advanced-tab='throttling'] { position: relative; overflow: visible; }
  /* Override the shared [hidden] display rule while keeping the reference invisible. */
  .cx-tab-panel[data-advanced-tab='throttling'][hidden] { display: block !important; visibility: hidden; pointer-events: none; }
</style>
