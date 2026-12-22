<script lang="ts">
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import { SECURITY_RULES, type BrowserTimings, type BrowserSecurityAudit, type BrowserTimingRecord } from './telescope-observations.ts';
  let { nativeTimings, securityAudit, originEpochMs = null, durationMs, timingHref, securityHref }: {
    nativeTimings?: BrowserTimings | null; securityAudit?: BrowserSecurityAudit | null; originEpochMs?: number | null;
    durationMs?: number; timingHref?: string | null; securityHref?: string | null;
  } = $props();
  const selected = $derived((nativeTimings?.entries ?? []).filter(entry => {
    const doc = nativeTimings?.documents.find(doc => doc.id === entry.documentId);
    if (!doc || doc.clockMapping !== 'bracketed' || originEpochMs === null || durationMs === undefined) return true;
    const start = doc.timeOrigin + (doc.clockOffsetMs ?? 0) + entry.startTime;
    return start <= originEpochMs + durationMs && start + entry.duration >= originEpochMs;
  }));
  const summaries = $derived(nativeTimings?.summaries.filter(summary => durationMs === undefined || selected.some(entry => entry.documentId === summary.documentId && entry.activation === summary.activation)) ?? []);
  function delay(entry: BrowserTimingRecord, kind: 'input' | 'processing' | 'presentation') {
    const start = entry.values.processingStart, end = entry.values.processingEnd;
    const value = kind === 'input' ? start === undefined ? null : start - entry.startTime
      : kind === 'processing' ? start === undefined || end === undefined ? null : end - start : end === undefined ? null : entry.startTime + entry.duration - end;
    return value === null || value < 0 ? 'Unavailable' : `${value.toFixed(1)} ms`;
  }
</script>

<Panel title="Native browser timings">
  {#if nativeTimings}
    <p>Performance Observer v1 · main document · {nativeTimings.status} · {nativeTimings.dropped} records omitted. Raw timestamps are relative to each document; activation IDs distinguish restores.</p>
    <p>Lab interaction summaries cover the retained document lifetime, not a field visit or a selected step alone. Blocking uses FCP to capture end or the first hidden boundary, not Lighthouse’s TTI window. Missing visibility/input evidence and documents containing unmeasured setup/custom-metric work are unavailable.</p>
    {#if durationMs !== undefined && nativeTimings.documents.some(doc => doc.clockMapping !== 'bracketed')}<p>Some documents have no bracketed clock mapping; their observations remain visible without inferred step alignment.</p>{/if}
    {#if timingHref}<a href={timingHref} download>Download timing observations</a>{/if}
    {#each nativeTimings.documents as doc (doc.id)}
      <details><summary>{doc.id} · {doc.initialVisibility} initially · {doc.clockMapping === 'bracketed' ? `bracketed clock ±${doc.clockUncertaintyMs.toFixed(1)} ms` : 'Clock mapping unavailable; document-local time only'}</summary>
        <p>Enabled: {doc.enabled.join(', ') || 'None'}. Unsupported or unselected APIs are not measurements. Failed: {doc.failed.join(', ') || 'None'}. Dropped: {doc.dropped + doc.browserDropped}. Scope excludes subframes and workers.</p>
      </details>
    {/each}
    {#each summaries as summary (`${summary.documentId}:${summary.activation}`)}
      <dl class="summary">
        <div><dt>Document / activation</dt><dd>{summary.documentId} / {summary.activation} · {summary.status}</dd></div>
        <div><dt>Observed lab INP</dt><dd>{summary.observedInpMs === null ? 'Unavailable' : `${summary.observedInpMs.toFixed(1)} ms`}</dd></div>
        <div><dt>Interactions observed / browser count</dt><dd>{summary.observedInteractions} / {summary.interactionCount ?? 'Unavailable'}</dd></div>
        <div><dt>Windowed blocking</dt><dd>{summary.blockingMs === null ? 'Unavailable' : `${summary.blockingMs.toFixed(1)} ms`} · {summary.windowStart === null ? 'No FCP' : `${summary.windowStart.toFixed(1)}–${summary.windowEnd.toFixed(1)} ms`}</dd></div>
      </dl>
    {/each}
    {#if selected.length}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (The bounded observation table needs keyboard scrolling.) -->
      <div class="records" tabindex="0" role="region" aria-label="Native timing observations"><table><thead><tr><th>Context</th><th>Entry</th><th>Document time</th><th>Duration</th><th>Evidence</th></tr></thead><tbody>
        {#each selected.slice(0, 200) as entry (entry.id)}<tr>
          <td>{entry.documentId} / {entry.activation}</td><td>{entry.entryType}<br/>{entry.name}{#if entry.navigationId}<br/>Navigation {entry.navigationId}{/if}</td><td>{entry.startTime.toFixed(1)} ms</td><td>{entry.duration.toFixed(1)} ms</td>
          <td>{#if entry.entryType === 'event' || entry.entryType === 'first-input'}Input: {delay(entry, 'input')} · Processing: {delay(entry, 'processing')} · Presentation: {delay(entry, 'presentation')}{/if}
            {#if entry.target}<span>Element: {entry.target.id ?? 'Unidentified'} · {entry.target.tag} {entry.target.identifier ?? ''}</span>{/if}
            {#if entry.scripts?.length}<span>{entry.scripts.length} attributed scripts (origin only): {entry.scripts.map(script => `${script.origin || 'Origin unavailable'} · ${script.duration.toFixed(1)} ms`).join('; ')}</span>{/if}
            <details><summary>Native scalar fields</summary><pre>{JSON.stringify(entry.values, null, 2)}</pre></details>
          </td>
        </tr>{/each}
      </tbody></table></div>
      {#if selected.length > 200}<p>Showing 200 of {selected.length} selected observations. The authorized JSON retains the full bounded dataset.</p>{/if}
    {:else}<p>No supported timing entries were observed in this selection. A navigation without real input has no measured INP.</p>{/if}
  {:else}<p>Native browser timings were not captured, are inaccessible, or use an unsupported schema. Enable Native browser timings for a future test.</p>{/if}
</Panel>
<Panel title="Browser security checks">
  {#if securityAudit}
    <p>Passive browser v1 · {securityAudit.status} · {securityAudit.navigations} observed navigation requests · {securityAudit.requests} requests · {securityAudit.coverage.cookies ? securityAudit.cookieCount : 'Unavailable'} accepted cookies at the final URL.</p>
    <p>These are review findings from this capture, not an exploit test, vulnerability scan or proof of security. Report-only CSP does not enforce blocking; cookie purpose is a heuristic. Values, policies and URLs are excluded.</p>
    {#if securityHref}<a href={securityHref} download>Download security observations</a>{/if}
    <p>CSP events: {securityAudit.policyEnforced} enforced, {securityAudit.policyReportOnly} report-only. Cookie attributes (counts only): Secure {securityAudit.cookieAttributes.secure}, HttpOnly {securityAudit.cookieAttributes.httpOnly}, SameSite Strict/Lax/None {securityAudit.cookieAttributes.strict}/{securityAudit.cookieAttributes.lax}/{securityAudit.cookieAttributes.none}, session {securityAudit.cookieAttributes.session}.</p>
    <p>Coverage: headers {securityAudit.coverage.headers ? 'observed' : 'unavailable'}, cookies {securityAudit.coverage.cookies ? 'observed' : 'unavailable'}, mixed-content requests {securityAudit.coverage.mixedContent ? 'observed' : 'unavailable'}, CSP events {securityAudit.coverage.policyViolations ? 'supported' : 'unavailable'}. Omitted observations: {securityAudit.dropped}.</p>
    {#if securityAudit.findings.length}<ul>{#each securityAudit.findings as finding}<li><strong>{SECURITY_RULES[finding.rule].title}</strong> · {finding.severity} · {finding.confidence} · navigation {finding.navigation} · {finding.count} observation(s).<p>{SECURITY_RULES[finding.rule].remediation}</p></li>{/each}</ul>
    {:else}<p>No findings were produced within the observed coverage. This does not establish that the application is secure.</p>{/if}
  {:else}<p>Browser security checks were not captured, are inaccessible, or use an unsupported schema. Enable Browser security checks for a future test.</p>{/if}
</Panel>
<style>
  p, details, li { font-size: var(--font-size-ui); overflow-wrap: anywhere; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: var(--space-3); }
  dt { color: var(--muted); } dd { margin: 0; }
  .records { overflow: auto; max-height: 32rem; } table { border-collapse: collapse; width: 100%; font-size: var(--font-size-nested); }
  th, td { text-align: left; padding: var(--space-2); vertical-align: top; border-bottom: 1px solid var(--line); } td span { display: block; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
