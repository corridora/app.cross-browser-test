<script lang="ts">
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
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

  const definitions = [
    { id: 'small-slow', label: 'Small phone · poor connection', devices: ['iPhone SE'], cpu: 6,
      network: '3gslow', detail: '6× CPU slowdown · Slow 3G · 400 Kbps · 200 ms latency' },
    { id: 'budget-slow', label: 'Budget phone · slow connection', devices: ['Galaxy S5'], cpu: 4,
      network: '3g', detail: '4× CPU slowdown · 3G · 1.6 Mbps down · 150 ms latency' },
    { id: 'iphone-17-fast', label: 'iPhone 17 · high speed', devices: ['iPhone 17'], cpu: 1,
      network: 'fios', detail: 'Normal CPU speed · 20 Mbps down / 5 Mbps up · 2 ms latency' },
    { id: 'iphone-18-fast', label: 'iPhone 18 Pro · high speed', devices: ['iPhone 18 Pro', 'iPhone 17 Pro'], cpu: 1,
      network: 'fios', detail: 'Normal CPU speed · 20 Mbps down / 5 Mbps up · 2 ms latency' },
  ];
  const chromium = $derived(browsers.find(option => option.value === browser && supportsTelescopeCpuThrottle(option.value))
    ?? browsers.find(option => supportsTelescopeCpuThrottle(option.value)));
  const profiles = $derived(definitions.map(profile => ({ ...profile,
    device: profile.devices.map(name => devices.find(device => device.name === name)).find(Boolean),
  })));
  let selectedId = $state('');
  const defaults = $derived(!draft.device && !draft.connectionType && width === undefined && height === undefined && (cpuThrottle ?? 1) === 1);
  const selected = $derived(profiles.find(profile => profile.id === selectedId && profile.device
    && draft.device === profile.device.name && draft.connectionType === profile.network
    && width === undefined && height === undefined && cpuThrottle === profile.cpu
    && supportsTelescopeCpuThrottle(browser)));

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
    if (!profile?.device || !chromium) return;
    browser = chromium.value;
    draft.device = profile.device.name;
    draft.connectionType = profile.network;
    // Clear independent viewport overrides so the selected device supplies both dimensions.
    width = undefined;
    height = undefined;
    cpuThrottle = profile.cpu;
    selectedId = id;
  }
</script>

<fieldset class="quick-settings">
  <legend>Quick settings</legend>
  <p>Choose a device and connection together, then fine-tune in Advanced settings. Profiles use a Chromium browser for CPU and network emulation.</p>
  <div class="profiles">
    {#each profiles as profile (profile.id)}
      <div class="profile">
        <ButtonGroup label={profile.label} align="start" compact>
          <button type="button" disabled={disabled || !chromium || !profile.device}
            aria-pressed={selected?.id === profile.id} onclick={() => apply(profile.id)}>{profile.label}</button>
        </ButtonGroup>
        <p>{#if profile.device}{profile.device.width} × {profile.device.height} · {/if}{profile.detail}</p>
        {#if !profile.device}<p>Device profile unavailable at this location.</p>
        {:else if profile.device.name !== profile.devices[0]}<p>Approximation using {profile.device.name} emulation.</p>{/if}
      </div>
    {/each}
  </div>
  {#if !chromium}<p>These profiles require a Chromium browser installed at this location.</p>{/if}
  <div class="current-settings">
    <p role="status">Current settings: {selected?.label ?? (defaults ? 'Browser defaults' : 'Custom')}</p>
    <ButtonGroup label="Reset quick settings" align="start" compact>
      <button type="button" {disabled} onclick={() => apply('')}>Use browser defaults</button>
    </ButtonGroup>
  </div>
  <p>Device profiles emulate a mobile browser; CPU slowdown is relative to the test machine. High speed uses the FIOS network profile.</p>
</fieldset>

<style>
  .quick-settings { display: grid; gap: var(--space-3); min-width: 0; margin: 0; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--radius); }
  legend { padding-inline: var(--space-1); color: var(--ink); font-size: var(--font-size-ui); font-weight: 600; }
  p { margin: 0; color: var(--muted); font-size: var(--font-size-ui); }
  .profiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }
  .profile { display: grid; align-content: start; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--radius); min-width: 0; }
  .profile:has(button[aria-pressed="true"]) { background: var(--info-bg); }
  .profile button { max-width: 100%; height: auto; max-height: none; padding-block: var(--space-2); text-wrap: wrap; line-height: 1.3; }
  .current-settings { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); }
  @media (max-width: 700px) { .profiles { grid-template-columns: 1fr; } }
</style>
