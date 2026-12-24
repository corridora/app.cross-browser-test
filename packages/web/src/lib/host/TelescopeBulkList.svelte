<script lang="ts">
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import { readBulkList, type BulkList } from '../shared/telescope-bulk.ts';
  import { telescopeWorkspaceHref } from './telescope-workspace.ts';
  import { telescopeLocationHref } from '../location-paths.ts';
  let { workspace, base = '' }: { workspace?: string; base?: string } = $props();
  let list = $state<BulkList | null>(null),
    error = $state('');
  $effect(() => {
    const scope = workspace;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    list = null;
    error = '';
    async function refresh() {
      try {
        const response = await fetch(telescopeLocationHref('/cbt/managed-api/bulk', base), {
          headers: scope ? { 'x-corridora-tenant-id': scope } : {},
          signal: controller.signal,
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if ([401, 403, 404, 410].includes(response.status)) {
            list = null;
            error = 'Recent bulk lists are unavailable in this workspace.';
            return;
          }
          throw new Error();
        }
        const next = readBulkList(await response.json());
        if (!next) throw new Error();
        if (controller.signal.aborted) return;
        list = next;
        error = '';
      } catch {
        if (controller.signal.aborted) return;
        error = 'Recent bulk lists are unavailable.';
      }
      timer = setTimeout(() => void refresh(), 30000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
</script>
<Panel title="Recent bulk lists">
 {#if error}<p role="status">{error}</p>{:else if !list}<p role="status">Loading bulk lists…</p>{:else if !list.submissions.length}<p>No recent bulk lists in this workspace at this location.</p>{:else}
 <ul aria-label="Recent bulk lists">{#each list.submissions as row (row.bulkId)}<li><a href={telescopeWorkspaceHref(telescopeLocationHref(`/cbt/runs/${row.bulkId}?bulk=1`,base),workspace)}>{new Date(row.createdAt).toLocaleString()} · {row.urlCount} URLs</a> · {row.waiting} waiting · {row.blocked} blocked · {row.deductedUnits}/{row.estimatedUnits} steps deducted{row.cancelled?' · cancelled':''}</li>{/each}</ul>
 {/if}
</Panel>
<style>p,li{color:var(--muted);line-height:var(--line-height-lead);}li{margin-block:var(--space-2);overflow-wrap:anywhere;}</style>
