<script lang="ts">
  import { page } from '$app/state';
  import { base } from '$app/paths';
  import Panel from '@corridora/design-system/components/Panel.svelte';

  let { traceUrl, active = true }: { traceUrl?: string | null; active?: boolean } = $props();
  let opened = $state(false);
  const trace = $derived.by(() => {
    if (!traceUrl) return null;
    try {
      const url = new URL(traceUrl, page.url);
      return url.origin === page.url.origin && !url.username && !url.password
        && /\/playwright-trace\.zip$/.test(url.pathname) ? url.href : null;
    } catch { return null; }
  });
  const viewer = $derived(trace ? `${base}/cbt-trace-viewer/index.html?trace=${encodeURIComponent(trace)}` : null);
  $effect(() => { trace; opened = false; });
</script>

<Panel title="Playwright report">
  {#if viewer && trace}
    <p>Playwright Trace Viewer shows the captured browser actions, snapshots, console and network activity for the full test session.</p>
    <div class="trace-actions">
      <button type="button" aria-expanded={opened} onclick={() => opened = !opened}>{opened ? 'Close trace report' : 'Show trace report'}</button>
      <a href={viewer} target="_blank" rel="noopener noreferrer">Open Trace Viewer</a>
      <a href={trace} download="playwright-trace.zip">Download trace</a>
    </div>
    {#if opened && active}
      <iframe title="Playwright Trace Viewer" src={viewer} referrerpolicy="no-referrer"></iframe>
    {/if}
  {:else}
    <p>No Playwright trace report is available for this result or your access level. Enable Include Playwright report under Advanced settings → General → Capture for a future test.</p>
  {/if}
</Panel>

<style>
  .trace-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-4, 1rem); }
  iframe { box-sizing: border-box; display: block; width: 100%; height: min(75dvh, 54rem); min-height: 24rem; margin-top: var(--space-4, 1rem); border: 1px solid var(--line); border-radius: var(--radius-md); }
</style>
