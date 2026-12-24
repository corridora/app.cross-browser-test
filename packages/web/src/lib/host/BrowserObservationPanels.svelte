<script lang="ts">
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import { SECURITY_RULES, type BrowserTimings, type BrowserSecurityAudit, type BrowserTimingRecord } from './telescope-observations.ts';
  let { nativeTimings, securityAudit, originEpochMs = null, durationMs, timingHref, securityHref, ontimeselect, illustrative=false }: {
    nativeTimings?: BrowserTimings | null; securityAudit?: BrowserSecurityAudit | null; originEpochMs?: number | null;
    durationMs?: number; timingHref?: string | null; securityHref?: string | null; ontimeselect?: (epochMs:number)=>void; illustrative?:boolean;
  } = $props();
  const selected = $derived((nativeTimings?.entries ?? []).filter(entry => {
    const doc = nativeTimings?.documents.find(doc => doc.id === entry.documentId);
    if (!doc || doc.clockMapping !== 'bracketed' || originEpochMs === null || durationMs === undefined) return true;
    const start = doc.timeOrigin + (doc.clockOffsetMs ?? 0) + entry.startTime;
    return start <= originEpochMs + durationMs && start + entry.duration >= originEpochMs;
  }));
  const summaries = $derived(nativeTimings?.summaries.filter(summary => durationMs === undefined || selected.some(entry => entry.documentId === summary.documentId && entry.activation === summary.activation)) ?? []);
  let showSuppressed=$state(false);
  $effect(()=>{void securityAudit;showSuppressed=false;});
  let contextFilter=$state('all');
  let typeFilter=$state('all');
  let page=$state(0);
  let selectedId=$state<number|null>(null);
  let nativeTime=$state(0);
  const pageSize=50;
  const filtered=$derived(selected.filter(entry=>(contextFilter==='all'||entry.documentId===contextFilter)&&(typeFilter==='all'||entry.entryType===typeFilter)));
  const pageCount=$derived(Math.max(1,Math.ceil(filtered.length/pageSize)));
  const shown=$derived(filtered.slice(Math.min(page,pageCount-1)*pageSize,(Math.min(page,pageCount-1)+1)*pageSize));
  const inspected=$derived(selected.find(entry=>entry.id===selectedId));
  const clock=$derived(nativeTimings?.documents.find(doc=>doc.id===(inspected?.documentId??contextFilter)));
  const canSeek=$derived(!!ontimeselect&&clock?.clockMapping==='bracketed'&&Number.isFinite(nativeTime)&&(originEpochMs===null||(clock.timeOrigin+(clock.clockOffsetMs??0)+nativeTime>=originEpochMs&&(durationMs===undefined||clock.timeOrigin+(clock.clockOffsetMs??0)+nativeTime<=originEpochMs+durationMs))));
  $effect(()=>{void nativeTimings;void originEpochMs;void durationMs;contextFilter='all';typeFilter='all';page=0;selectedId=null;nativeTime=0;});
  function inspect(entry:BrowserTimingRecord){selectedId=entry.id;nativeTime=entry.startTime;}
  function resource(entry:BrowserTimingRecord,key:string){
    const target=selected.find(candidate=>candidate.documentId===entry.documentId&&candidate.resourceKey===key&&['resource','navigation'].includes(candidate.entryType));
    if(!target)return;
    contextFilter=target.documentId;typeFilter='all';page=Math.floor(selected.filter(value=>value.documentId===target.documentId).findIndex(value=>value.id===target.id)/pageSize);inspect(target);
  }
  function hasResource(entry:BrowserTimingRecord,key:string){return selected.some(candidate=>candidate.documentId===entry.documentId&&candidate.resourceKey===key&&['resource','navigation'].includes(candidate.entryType));}

  function delay(entry: BrowserTimingRecord, kind: 'input' | 'processing' | 'presentation') {
    const start = entry.values.processingStart, end = entry.values.processingEnd;
    const value = kind === 'input' ? start === undefined ? null : start - entry.startTime
      : kind === 'processing' ? start === undefined || end === undefined ? null : end - start : end === undefined ? null : entry.startTime + entry.duration - end;
    return value === null || value < 0 ? 'Unavailable' : `${value.toFixed(1)} ms`;
  }
</script>

<Panel title="Native browser timings">
  {#if illustrative}<p>Illustrative native timing data; not a live capture.</p>{/if}
  {#if nativeTimings}
    <p>Performance Observer v{nativeTimings.schemaVersion} · {nativeTimings.scope} · {nativeTimings.status} · {nativeTimings.dropped} omission signals. Raw timestamps are relative to each document; activation IDs distinguish restores.</p>
    <p>Lab interaction summaries cover the recorded document/activation window, not a field visit or a selected step alone. Child-frame and worker observations are independent and are never summed into page scores. Blocking uses FCP to capture end or the first hidden boundary, not Lighthouse’s TTI window. Missing visibility/input evidence and documents containing unmeasured setup/custom-metric work are unavailable.</p>
    {#if durationMs !== undefined && nativeTimings.documents.some(doc => doc.clockMapping !== 'bracketed')}<p>Some documents have no bracketed clock mapping; their observations remain visible without inferred step alignment.</p>{/if}
    {#if timingHref}<a href={timingHref} download>Download timing observations</a>{/if}
    {#each nativeTimings.documents as doc (doc.id)}
      <details><summary>{doc.id} · {doc.initialVisibility} initially · {doc.clockMapping === 'bracketed' ? `bracketed clock ±${doc.clockUncertaintyMs.toFixed(1)} ms` : 'Clock mapping unavailable; document-local time only'}</summary>
        <p>Enabled: {doc.enabled.join(', ') || 'None'}. Unsupported or unselected APIs are not measurements. Failed: {doc.failed.join(', ') || 'None'}. Dropped: {doc.dropped + doc.browserDropped}. Context: {doc.context ?? 'main-document'} {doc.contextId ?? ''}{doc.late ? ' · installed late' : ''}{doc.terminal ? ` · ${doc.terminal}` : ''}.</p>
        {#if doc.modules?.length}<ul>{#each doc.modules as module}<li>{module.name}: {module.status} · {module.count} retained records/annotations · {module.dropped} omitted.</li>{/each}</ul>{/if}
      </details>
    {/each}
    {#if nativeTimings.overhead}<p>Collector accounting: {nativeTimings.overhead.packets} packets, {nativeTimings.overhead.observerMs.toFixed(1)} ms observer work, {nativeTimings.overhead.flushMs.toFixed(1)} ms flush wall time, {nativeTimings.overhead.flushTimeouts} incomplete flushes. This is not measured page slowdown and is not subtracted.</p>{/if}
    {#if nativeTimings.routes?.length}<details><summary>Native SPA interaction paint histories · {nativeTimings.routes.length}</summary>
      <p>Paints match native interaction IDs, including paints before a URL update. Open routes are capture-bounded observations; these are not final official SPA LCP values.</p>
      {#each nativeTimings.routes.slice(0,100) as route}<p>{route.documentId} / activation {route.activation} · interaction {route.interactionId} · {route.candidateCount} candidates · {route.status} · {route.boundary}. Largest observed paint: {route.largestPaintTime?.toFixed(1) ?? 'Unavailable'} ms; elapsed from interaction: {route.latencyMs?.toFixed(1) ?? 'Unavailable'} ms.</p>{/each}
      {#if nativeTimings.routes.length>100}<p>Showing 100 histories; authorized JSON retains all bounded histories.</p>{/if}
    </details>{/if}
    {#each summaries as summary (`${summary.documentId}:${summary.activation}`)}
      <dl class="summary">
        <div><dt>Document / activation</dt><dd>{summary.documentId} / {summary.activation} · {summary.status}</dd></div>
        <div><dt>Observed lab INP</dt><dd>{summary.observedInpMs === null ? 'Unavailable' : `${summary.observedInpMs.toFixed(1)} ms`}</dd></div>
        <div><dt>Interactions observed / browser count</dt><dd>{summary.observedInteractions} / {summary.interactionCount ?? 'Unavailable'}</dd></div>
        <div><dt>Windowed blocking</dt><dd>{summary.blockingMs === null ? 'Unavailable' : `${summary.blockingMs.toFixed(1)} ms`} · {summary.windowStart === null ? 'No FCP' : `${summary.windowStart.toFixed(1)}–${summary.windowEnd.toFixed(1)} ms`}</dd></div>
      </dl>
    {/each}
    {#if selected.length}
      <div class="timing-controls">
        <label>Timing context<select aria-label="Timing context" value={contextFilter} onchange={event=>{contextFilter=event.currentTarget.value;page=0;selectedId=null;}}><option value="all">All recorded contexts</option>{#each nativeTimings.documents as doc}<option value={doc.id}>{doc.id} · {doc.context ?? 'main-document'}</option>{/each}</select></label>
        <label>Timing entry type<select aria-label="Timing entry type" value={typeFilter} onchange={event=>{typeFilter=event.currentTarget.value;page=0;}}><option value="all">All entry types</option>{#each [...new Set(selected.map(entry=>entry.entryType))] as type}<option value={type}>{type}</option>{/each}</select></label>
      </div>
      <div class="timing-controls">
        <label class="timing-range">Document-local cursor <output>{nativeTime.toFixed(1)} ms</output><input type="range" aria-label="Native timing cursor" min="0" max={clock?.endTime ?? 0} step="0.1" value={nativeTime} disabled={!clock} oninput={event=>nativeTime=event.currentTarget.valueAsNumber}/></label>
        <button type="button" disabled={!canSeek} onclick={()=>{if(clock&&canSeek)ontimeselect?.(clock.timeOrigin+(clock.clockOffsetMs??0)+nativeTime);}}>Show selected time in waterfall</button>
      </div>
      <p>Select an observation to inspect its original clock. Waterfall navigation requires the host's aligned media and a bracketed context clock; unknown clocks stay document-local.</p>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (The bounded observation table needs keyboard scrolling.) -->
      <div class="records" tabindex="0" role="region" aria-label="Native timing observations"><table><thead><tr><th>Context</th><th>Entry</th><th>Document time</th><th>Duration</th><th>Evidence</th></tr></thead><tbody>
        {#each shown as entry (entry.id)}<tr class:inspected={entry.id===selectedId}>
          <td>{entry.documentId} / {entry.activation}<br/><button type="button" aria-pressed={entry.id===selectedId} onclick={()=>inspect(entry)}>Inspect {entry.id}</button></td><td>{entry.entryType}<br/>{entry.name}{#if entry.navigationId}<br/>Navigation {entry.navigationId}{/if}</td><td>{entry.startTime.toFixed(1)} ms</td><td>{entry.duration.toFixed(1)} ms</td>
          <td>{#if entry.entryType === 'event' || entry.entryType === 'first-input'}Input: {delay(entry, 'input')} · Processing: {delay(entry, 'processing')} · Presentation: {delay(entry, 'presentation')}{/if}
            {#if entry.target}<span>Element: {entry.target.id ?? 'Unidentified'} · {entry.target.tag} {entry.target.identifier ?? ''}</span>{/if}
            {#if entry.scripts?.length}<span>{entry.scripts.length} attributed scripts (origin only): {entry.scripts.map(script => `${script.origin || 'Origin unavailable'} · ${script.duration.toFixed(1)} ms`).join('; ')}</span>{/if}
            {#each [...new Set([entry.resourceKey,...(entry.scripts??[]).map(script=>script.resourceKey)].filter((key):key is string=>!!key))] as key}<button type="button" disabled={!hasResource(entry,key)} onclick={()=>resource(entry,key)}>Recorded resource {key}</button>{/each}
            {#if entry.sources||entry.tasks||entry.rect||entry.paint||entry.initialPaint||entry.profile||entry.provenance}<details><summary>Attribution and provenance</summary><pre>{JSON.stringify({rect:entry.rect,sources:entry.sources,tasks:entry.tasks,scripts:entry.scripts,paint:entry.paint,initialPaint:entry.initialPaint,profile:entry.profile,provenance:entry.provenance},null,2)}</pre></details>{/if}
            <details><summary>Native scalar fields</summary><pre>{JSON.stringify(entry.values, null, 2)}</pre></details>
          </td>
        </tr>{/each}
      </tbody></table></div>
      <div class="timing-controls"><button type="button" disabled={page<=0} onclick={()=>page--}>Previous timing page</button><span>Timing page {Math.min(page,pageCount-1)+1} of {pageCount} · {filtered.length} matching observations</span><button type="button" disabled={page>=pageCount-1} onclick={()=>page++}>Next timing page</button></div>
    {:else}<p>No supported timing entries were observed in this selection. A navigation without real input has no measured INP.</p>{/if}
  {:else}<p>Native browser timings were not captured, are inaccessible, or use an unsupported schema. Enable Native browser timings for a future test.</p>{/if}
</Panel>
<Panel title="Browser security checks">
  {#if securityAudit}
    {#if illustrative}<p>Illustrative security data; not a live capture.</p>{/if}
    <p>Passive browser v{securityAudit.schemaVersion} · {securityAudit.status} · {securityAudit.navigations} observed navigation requests · {securityAudit.requests} requests · {securityAudit.coverage.cookies ? securityAudit.cookieCount : 'Unavailable'} accepted cookies at the final URL.</p>
    <p>These are review findings from this capture, not an exploit test, vulnerability scan or proof of security. Report-only CSP does not enforce blocking; cookie purpose is a heuristic. Values, policies and URLs are excluded.</p>
    {#if securityHref}<a href={securityHref} download>Download security observations</a>{/if}
    <p>CSP events: {securityAudit.policyEnforced} enforced, {securityAudit.policyReportOnly} report-only. Cookie attributes (counts only): Secure {securityAudit.cookieAttributes.secure}, HttpOnly {securityAudit.cookieAttributes.httpOnly}, SameSite Strict/Lax/None {securityAudit.cookieAttributes.strict}/{securityAudit.cookieAttributes.lax}/{securityAudit.cookieAttributes.none}, session {securityAudit.cookieAttributes.session}.</p>
    <p>Coverage: headers {securityAudit.coverage.headers ? 'observed' : 'unavailable'}, cookies {securityAudit.coverage.cookies ? 'observed' : 'unavailable'}, mixed-content requests {securityAudit.coverage.mixedContent ? 'observed' : 'unavailable'}, CSP events {securityAudit.coverage.policyViolations ? 'supported' : 'unavailable'}. Omitted observations: {securityAudit.dropped}.</p>
    {#if securityAudit.ruleRevision}<p>Rule revision {securityAudit.ruleRevision}. Stable fingerprints identify rule categories, not individual defects. Suppressions retain evidence and do not establish security.</p>{/if}
    {#if securityAudit.modules}<dl class="summary">{#each Object.entries(securityAudit.modules) as [module,status]}<div><dt>{module}</dt><dd>{status}</dd></div>{/each}</dl>{/if}
    {#if securityAudit.outcomes}<p>{securityAudit.outcomes.responseHeaders} header observations · {securityAudit.outcomes.redirects} redirects · {securityAudit.outcomes.failedNavigations} failed navigation attempts · {securityAudit.outcomes.documents} observed documents · {securityAudit.outcomes.snapshotFailures} incomplete inventories. Collector outcome: {securityAudit.outcomes.capture}. Cookie scope: final URL; optional DOM inventory: final document. Marked policy headers: {securityAudit.outcomes.sensitivePolicyHeaders}.</p>{/if}
    {#if securityAudit.policies}<p>CSP policies: {securityAudit.policies.enforced} enforced / {securityAudit.policies.reportOnly} report-only · {securityAudit.policies.malformed} malformed directive observations · {securityAudit.policies.duplicateDirectives} duplicate directives. A bounded parser does not prove effective protection.</p>{/if}
    {#if securityAudit.inventory}<p>Observed inventory: {securityAudit.inventory.thirdPartyRequests} cross-origin requests / {securityAudit.inventory.unapprovedRequests} outside the configured policy; {securityAudit.inventory.integrityElements} eligible integrity elements / {securityAudit.inventory.integrityMissing} missing / {securityAudit.inventory.integrityInvalid} unsupported metadata; {securityAudit.inventory.serviceWorkerRegistrations} service-worker registrations / {securityAudit.inventory.serviceWorkerControllers} controller; {securityAudit.inventory.storageKeys} storage keys inspected / {securityAudit.inventory.matchedStorageKeys} selected-name matches. Read counts only alongside module availability; unselected and unavailable checks are not measured zero.</p>{/if}
    {#if securityAudit.overhead}<p>Collector accounting: {securityAudit.overhead.headerReads} header reads / {securityAudit.overhead.headerReadMs.toFixed(1)} ms wall time; {securityAudit.overhead.analysisMs.toFixed(1)} ms analysis; {securityAudit.overhead.snapshotMs.toFixed(1)} ms post-measurement inventory / {securityAudit.overhead.snapshotTimeouts} timeouts. These are not measured page slowdown.</p>{/if}
    {#if securityAudit.findings.some(finding=>finding.suppressed)}<label><input type="checkbox" bind:checked={showSuppressed}/> Show suppressed findings ({securityAudit.findings.filter(finding=>finding.suppressed).length})</label>{/if}
    {#if securityAudit.findings.length}<ul aria-label="Security findings">{#each securityAudit.findings.filter(finding=>showSuppressed||!finding.suppressed) as finding}<li><strong>{SECURITY_RULES[finding.rule].title}</strong> · {finding.severity} · {finding.confidence} · navigation {finding.navigation} · {finding.count} observation(s){finding.suppressed?' · Suppressed':''}.{#if finding.fingerprint}<code>{finding.fingerprint}</code>{/if}<p>{SECURITY_RULES[finding.rule].remediation}</p></li>{/each}</ul>
      {#if !showSuppressed&&securityAudit.findings.every(finding=>finding.suppressed)}<p>All retained findings are suppressed. Enable the control above to review their evidence.</p>{/if}
    {:else}<p>No findings were produced within the observed coverage. This does not establish that the application is secure.</p>{/if}
  {:else}<p>Browser security checks were not captured, are inaccessible, or use an unsupported schema. Enable Browser security checks for a future test.</p>{/if}
</Panel>
<style>
  .timing-controls { display:flex; flex-wrap:wrap; gap:var(--space-3); align-items:end; margin:var(--space-3) 0; } .timing-controls label { display:grid; gap:var(--space-1); } .timing-range { flex:1 1 200px; } .inspected { background:var(--surface-sunken); }
  p, details, li { font-size: var(--font-size-ui); overflow-wrap: anywhere; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--space-3); }
  dt { color: var(--muted); } dd { margin: 0; }
  .records { overflow: auto; max-height: 32rem; } table { border-collapse: collapse; width: 100%; font-size: var(--font-size-nested); }
  th, td { text-align: left; padding: var(--space-2); vertical-align: top; border-bottom: 1px solid var(--line); } td span { display: block; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
