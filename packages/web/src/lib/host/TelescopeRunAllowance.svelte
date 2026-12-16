<script lang="ts">
  import Tooltip from '@corridora/design-system/components/Tooltip.svelte';
  type QuotaWindow = { limit: string | null; used: number; resetsAt: string };
  let { quota, loading = false, error = '', anonymous = false, onretry }: {
    quota?: { daily: QuotaWindow; monthly: QuotaWindow };
    loading?: boolean;
    anonymous?: boolean;
    error?: string;
    onretry?: () => void;
  } = $props();

  function remaining(window: QuotaWindow): string {
    if (window.limit === null) return 'Unlimited';
    const balance = BigInt(window.limit) - BigInt(window.used);
    return (balance > 0n ? balance : 0n).toLocaleString();
  }
</script>

<div class="allowance" role="status" aria-label="Test steps remaining" aria-live="polite" aria-busy={loading}>
  <dl>
    <div><dt>Test steps remaining today <Tooltip content={anonymous ? "Anonymous test steps are limited by browser and network across locations. Daily and monthly limits reset in UTC." : "Balances are test steps shared by UI and API tests in this workspace."} label="About Test steps remaining today"/></dt><dd> {quota ? remaining(quota.daily) : '—'}</dd></div>
    <div><dt>Test steps remaining this month <Tooltip content={anonymous ? "Anonymous test steps are limited by browser and network across locations. Daily and monthly limits reset in UTC." : "Balances are test steps shared by UI and API tests in this workspace."} label="About Test steps remaining this month"/></dt><dd> {quota ? remaining(quota.monthly) : '—'}</dd></div>
    {#if loading && !quota}<div><dt>Loading your step allowance…</dt></div>{/if}
    {#if error && onretry}<div><dt><button type="button" class="btn-secondary btn-sm" onclick={onretry}>Refresh allowance</button></dt></div>{/if}
  </dl>
</div>

<style>
  .allowance { display: grid; gap: var(--space-2); min-width: 0; }
  dl { display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-6); margin: 0; }
  dl div { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); }
  dt { display: inline-flex; align-items: center; gap: var(--space-2); }
  dd { margin: 0; font-weight: 600; }
  p { margin: 0; color: var(--muted); font-size: var(--font-size-meta); line-height: var(--line-height-lead); }
  button { justify-self: start; }
</style>
