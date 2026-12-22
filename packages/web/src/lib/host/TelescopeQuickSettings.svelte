<script lang="ts">
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
  import SubPanel from '@corridora/design-system/components/SubPanel.svelte';
  import SelectField from '@corridora/design-system/components/SelectField.svelte';
  import { MOBILE_TEST_PRESETS } from '@corridora/design-system/mobile-presets';
  import type { TelescopeDeviceProfile } from './telescope-capture-options.ts';
  import type { TelescopeCaptureDraft } from './telescope-capture-controls.ts';
  import { supportsTelescopeCpuThrottle } from '../shared/telescope-run-options.ts';

  let { draft = $bindable(), browser = $bindable(), width = $bindable(), height = $bindable(),
    cpuThrottle = $bindable(), devices, browsers, disabled = false }: {
    draft: TelescopeCaptureDraft;
    browser: string;
    width?: number;
    height?: number;
    cpuThrottle?: number;
    devices: TelescopeDeviceProfile[];
    browsers: { value: string; label: string }[];
    disabled?: boolean;
  } = $props();

  const definitions = MOBILE_TEST_PRESETS;
  function compatibleBrowser(engine: string) {
    return browsers.find(option => option.value === browser && (engine === 'webkit' ? option.value === 'safari' : supportsTelescopeCpuThrottle(option.value)))
      ?? browsers.find(option => engine === 'webkit' ? option.value === 'safari' : supportsTelescopeCpuThrottle(option.value));
  }
  const profiles = $derived(definitions.map(profile => ({ ...profile,
    device: profile.devices.map(name => devices.find(device => device.name === name)).find(Boolean),
  })));
  let selectedId = $state('android-lower-v1');
  let expanded = $state(false);
  const defaults = $derived(!draft.device && !draft.connectionType && width === undefined && height === undefined && (cpuThrottle ?? 1) === 1);
  const selected = $derived(profiles.find(profile => profile.id === selectedId && profile.device
    && draft.device === profile.device.name && draft.connectionType === (profile.engine === 'webkit' ? '' : 'conservative-mobile')
    && width === undefined && height === undefined && cpuThrottle === profile.cpu
    && (profile.engine === 'webkit' ? browser === 'safari' : supportsTelescopeCpuThrottle(browser))));

  function apply(id: string) {
    if (disabled) return;
    if (!id) {
      draft.device = '';
      draft.connectionType = '';
      width = undefined;
      height = undefined;
      cpuThrottle = 1;
      selectedId = '';
      return;
    }
    const profile = profiles.find(profile => profile.id === id);
    const compatible = profile ? compatibleBrowser(profile.engine) : null;
    if (!profile?.device || !compatible) return;
    browser = compatible.value;
    draft.device = profile.device.name;
    if (profile.engine === 'webkit') draft.connectionType = ''; // Explicit layout-only mode has no performance conditioning.
    // Clear independent viewport overrides so the selected device supplies both dimensions.
    width = undefined;
    height = undefined;
    cpuThrottle = profile.cpu;
    selectedId = id;
  }
</script>

<SubPanel title="Quick settings" collapsible bind:expanded>
<div class="quick-settings" role="group" aria-label="Quick settings">
  <p>Choose an emulated device. Android presets keep your selected network; CPU slowdown is host-relative and uncalibrated. iPhone choices explicitly use WebKit layout-only mode without CPU/network conditioning.</p>
  <div class="profiles">
    {#each profiles as profile (profile.id)}
      <div class="profile">
        <ButtonGroup label={profile.label} align="start" compact>
          <button type="button" disabled={disabled || !compatibleBrowser(profile.engine) || !profile.device}
            aria-pressed={selected?.id === profile.id} onclick={() => apply(profile.id)}>{profile.label}</button>
        </ButtonGroup>
        <p>{#if profile.device}{profile.device.width} × {profile.device.height} · {/if}{profile.detail}</p>
        {#if !profile.device}<p>Device profile unavailable at this location.</p>
        {:else if profile.device.name !== profile.devices[0]}<p>Approximation using {profile.device.name} emulation.</p>{/if}
      </div>
    {/each}
  </div>
  <SelectField label="Connection" bind:value={draft.connectionType} disabled={disabled || browser === 'safari'}
    options={[{ value: 'conservative-mobile', label: 'Conservative mobile · 9/3 Mbps · 100 ms RTT' },
      { value: 'faster', label: 'Faster connection · 20/5 Mbps · 40 ms RTT' }, { value: '', label: 'Unthrottled · diagnostic' },
      ...(!['conservative-mobile', 'faster', ''].includes(draft.connectionType) ? [{ value: draft.connectionType, label: `Custom · ${draft.connectionType}` }] : [])]}/>
  <p>Switching to an iPhone layout clears unsupported CPU/network settings. These modes do not reproduce physical iPhone performance.</p>
  <div class="current-settings">
    <p role="status">Current settings: {selected?.label ?? (defaults ? 'Browser defaults' : selectedId ? `Custom — based on ${definitions.find(profile => profile.id === selectedId)?.label ?? 'selected profile'}` : 'Custom')}</p>
    <ButtonGroup label="Reset quick settings" align="start" compact>
      <button type="button" disabled={disabled || !compatibleBrowser('chromium')} onclick={() => {
        const compatible = compatibleBrowser('chromium'); if (!compatible) return;
        browser = compatible.value; draft.device = ''; width = 1366; height = 768; cpuThrottle = 1; selectedId = '';
      }}>Desktop layout</button>
      <button type="button" {disabled} onclick={() => apply('')}>Use browser defaults</button>
    </ButtonGroup>
  </div>
  <p>Emulated device profiles configure a desktop browser. They do not reproduce a phone’s CPU, GPU, memory, thermals, operating system or radio.</p>
</div>
</SubPanel>

<style>
  .quick-settings { display: grid; gap: var(--space-3); min-width: 0; }
  p { margin: 0; color: var(--muted); font-size: var(--font-size-ui); }
  .profiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
  .profile { display: grid; align-content: start; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--radius); min-width: 0; }
  .profile:has(button[aria-pressed="true"]) { background: var(--info-bg); }
  .profile button { max-width: 100%; height: auto; max-height: none; padding-block: var(--space-2); text-wrap: wrap; line-height: 1.3; }
  .current-settings { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); }
  @media (max-width: 700px) { .profiles { grid-template-columns: 1fr; } }
</style>
