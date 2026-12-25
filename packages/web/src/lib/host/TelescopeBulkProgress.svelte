<script lang="ts">
  import { onDestroy } from 'svelte';
  import { goto } from '$app/navigation';
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
  import DataTable from '@corridora/design-system/components/DataTable.svelte';
  import {
    CBT_BULK_POLICY_MESSAGE,
    readBulkProgress,
    type BulkProgress,
    type BulkChild,
  } from '../shared/telescope-bulk.ts';
  import { telescopeWorkspaceHref } from './telescope-workspace.ts';
  import { telescopeLocationHref } from '../location-paths.ts';
  let {
    id,
    workspace,
    base = '',
    resultsHref,
    retryAvailable = false,
  }: { id: string; workspace?: string; base?: string; resultsHref: string; retryAvailable?: boolean } = $props();
  let progress = $state<BulkProgress | null>(null),
    error = $state(''),
    busy = $state(false),
    version = $state(0);
  let retryKeys = new Map<string, string>();
  let actionController: AbortController | undefined;
  let loadedIdentity = '';
  onDestroy(() => actionController?.abort());
  const labels = {
    pending: 'Waiting for hourly bucket',
    blocked: 'Blocked',
    admitted: 'Admitted',
    cancelled: 'Cancelled before admission',
    expired: 'Backlog expired',
  };
  const reasons = {
    quota: 'Run allowance or FPS limit',
    location: 'Selected location unavailable',
    capacity: 'Waiting for queue capacity',
    permission: 'Workspace or credential unavailable',
    configuration: 'Configuration no longer supported',
    'private-settings': 'Private settings unavailable',
    unavailable: 'Admission unavailable',
  };
  function path(suffix = '') {
    return telescopeLocationHref(`/cbt/managed-api/bulk/${encodeURIComponent(id)}${suffix}`, base);
  }
  function headers() {
    return {
      'content-type': 'application/json',
      ...(workspace ? { 'x-corridora-tenant-id': workspace } : {}),
    };
  }
  $effect(() => {
    id;
    workspace;
    const generation = version;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    progress = null;
    error = '';
    const identity = `${workspace ?? 'personal'}:${id}`;
    if (identity !== loadedIdentity) {
      actionController?.abort();
      loadedIdentity = identity;
      retryKeys = new Map();
      busy = false;
    }
    async function refresh() {
      try {
        const response = await fetch(path(), {
          headers: headers(),
          signal: controller.signal,
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if ([401, 403, 404, 410].includes(response.status)) {
            progress = null;
            error =
              response.status === 410
                ? 'Bulk details expired; this key cannot restart work.'
                : 'This bulk list is unavailable in the current workspace.';
            return;
          }
          throw new Error('Could not load this workspace’s bulk list.');
        }
        const value = readBulkProgress(await response.json());
        if (!value) throw new Error('Invalid bulk progress.');
        if (controller.signal.aborted || generation !== version) return;
        progress = value;
        error = '';
        if (value.complete) return;
      } catch (failure) {
        if (controller.signal.aborted) return;
        error = failure instanceof Error ? failure.message : 'Bulk list unavailable.';
      }
      timer = setTimeout(() => void refresh(), 5000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });
  async function action(suffix: string, child?: BulkChild, retry = false) {
    if (busy) return;
    const controller = new AbortController();
    actionController = controller;
    const scope = workspace;
    busy = true;
    error = '';
    try {
      if (retry && child && !retryKeys.has(child.id)) retryKeys.set(child.id, crypto.randomUUID());
      const response = await fetch(path(suffix), {
        method: 'POST',
        headers: headers(),
        credentials: 'same-origin',
        signal: controller.signal,
        body: JSON.stringify(retry && child ? { requestId: retryKeys.get(child.id) } : {}),
      });
      const value = await response.json();
      if (controller.signal.aborted || scope !== workspace) return;
      if (!response.ok) {
        if ([401, 403, 404, 410].includes(response.status)) progress = null;
        throw new Error(
          typeof value.error === 'string' ? value.error : 'This operation could not finish.',
        );
      }
      if (retry) {
        if (!value.run?.id)
          throw new Error('Retry receipt unavailable. Retry this action to recover it.');
        await goto(
          telescopeWorkspaceHref(
            telescopeLocationHref(`/cbt/runs/${encodeURIComponent(value.run.id)}`, base),
            workspace,
          ),
        );
      } else {
        const next = readBulkProgress(value);
        if (!next) throw new Error('Progress receipt unavailable. Refresh to recover it.');
        progress = next;
      }
    } catch (failure) {
      if (!controller.signal.aborted)
        error = failure instanceof Error ? failure.message : 'Bulk operation failed.';
    } finally {
      if (actionController === controller) busy = false;
    }
  }
  function childActive(row: BulkChild) {
    return [row.run, ...(row.runs ?? [])].some(run => run && ['scheduled', 'running'].includes(run.status));
  }
  function executionLabel(row: BulkChild) {
    const runs = row.runs?.length ? row.runs : row.run ? [row.run] : [];
    if (runs.some(run => run.status === 'running')) return 'Running';
    if (runs.some(run => run.status === 'scheduled')) return 'Scheduled';
    if (runs.some(run => run.status === 'failed')) return 'Failed';
    return row.run?.status ?? (row.state === 'admitted' ? 'Admitted; execution history unavailable' : labels[row.state]);
  }
  function runHref(runId: string) {
    return telescopeWorkspaceHref(
      telescopeLocationHref(`/cbt/runs/${encodeURIComponent(runId)}`, base),
      workspace,
    );
  }
</script>
<Panel title="Bulk test progress">
 <p>{CBT_BULK_POLICY_MESSAGE}</p>
 {#if error}<p role="alert">{error}</p>{/if}
 {#if progress}
 <p role="status">{progress.children.length} URLs · estimated {progress.estimatedUnits} steps · {progress.deductedUnits} steps deducted. Backlog expires {new Date(progress.expiresAt).toLocaleString()}.</p>
 <p>Waiting URLs have no deduction. Cancelled or failed admitted tests retain their normal charge. Retry individually creates a new test and charge; transport recovery reuses its receipt.</p>
 <DataTable rows={progress.children} label="Bulk URL outcomes" rowKey={row=>row.id} showFiltering={false} expandable={false} columns={[
 {key:'ordinal',label:'Row'},{key:'url',label:'URL',cell:urlCell},{key:'bucket',label:'Hourly bucket',cell:bucketCell},{key:'state',label:'State',cell:stateCell},{key:'deductedUnits',label:'Steps deducted'},{key:'id',label:'Actions',cell:actionsCell},
 ]}/>
 {:else if !error}<p role="status">Loading bulk list…</p>{/if}
 <ButtonGroup label="Bulk list actions" align="start">
 {#if progress&&!progress.complete&&!progress.cancelled}<button type="button" disabled={busy} onclick={()=>void action('/cancel')}>Cancel unfinished URLs</button>{/if}
 <button type="button" disabled={busy} onclick={()=>version++}>Refresh bulk list</button><a href={resultsHref}>All results</a>
 </ButtonGroup>
</Panel>
{#snippet urlCell(_value:unknown,row:BulkChild)}<span class="url">{row.url}</span>{/snippet}
{#snippet bucketCell(_value:unknown,row:BulkChild)}{row.bucket+1}/24<br><time datetime={row.eligibleAt}>{new Date(row.eligibleAt).toLocaleString()}</time>{/snippet}
{#snippet stateCell(_value:unknown,row:BulkChild)}{executionLabel(row)}{#if row.reason}<br>{reasons[row.reason as keyof typeof reasons]??'Unavailable'}{/if}{#if row.retryAt}<br>Recheck after {new Date(row.retryAt).toLocaleString()}{/if}{#if [row.run,...(row.runs??[])].some(run=>run?.publication?.status==='pending')}<br>Publishing report{/if}{/snippet}
{#snippet actionsCell(_value:unknown,row:BulkChild)}
 <ButtonGroup label={`URL ${row.ordinal} actions`} align="start" compact>
 {#if row.admittedId&&row.run}<a href={runHref(row.admittedId)}>Individual progress and reports</a>{/if}
 {#if row.state==='pending'||row.state==='blocked'||childActive(row)}<button type="button" disabled={busy} onclick={()=>void action(`/children/${row.id}/cancel`)}>Cancel URL {row.ordinal}</button>
 {:else if retryAvailable}<button type="button" disabled={busy} onclick={()=>void action(`/children/${row.id}/retry`,row,true)}>Retry URL {row.ordinal} individually</button>{/if}
 </ButtonGroup>
{/snippet}
<style>p{color:var(--muted);line-height:var(--line-height-lead);}p[role=alert]{color:var(--critical-ink,var(--ink));}.url{overflow-wrap:anywhere;}time{font-size:var(--font-size-ui);}</style>
