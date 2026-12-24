<script lang="ts">
import TelescopeAuditEvidence from "./TelescopeAuditEvidence.svelte";
import FieldTechnologyInsights from "./FieldTechnologyInsights.svelte";
import type { TelescopeEnrichments } from "./telescope-enrichments.ts";
import BrowserObservationPanels from "./BrowserObservationPanels.svelte";
import type { BrowserTimings, BrowserSecurityAudit } from "./telescope-observations.ts";
  import PlaywrightTraceReport from './PlaywrightTraceReport.svelte';
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import MetricCardGroup from '@corridora/design-system/components/MetricCardGroup.svelte';
  import type { Metric } from '@corridora/design-system/types.ts';
  import type { TelescopeInsights } from './telescope-insights.ts';
  let { pageLabel="Audited page", auditHref=null, enrichments, insights, playwrightTrace, nativeTimings, securityAudit, originEpochMs, durationMs, timingHref, securityHref, ontimeselect, illustrative=false, active = true }: { pageLabel?:string; auditHref?:string|null; enrichments?: TelescopeEnrichments; insights?: TelescopeInsights; nativeTimings?: BrowserTimings | null; securityAudit?: BrowserSecurityAudit | null; originEpochMs?: number | null; durationMs?: number; timingHref?: string | null; securityHref?: string | null; ontimeselect?: (epochMs:number)=>void; illustrative?:boolean; playwrightTrace?: string | null; active?: boolean } = $props();
  const lighthouse = $derived(insights?.lighthouse);
  const carbon = $derived(insights?.carbon);
  const labels: Record<string, string> = { performance: 'Performance', accessibility: 'Accessibility', 'best-practices': 'Best practices', seo: 'SEO' };
  const scores = $derived(Object.entries(lighthouse?.scores ?? {}).map(([key, score]): Metric => ({
    label: labels[key] ?? key,
    value: score == null ? 'Unavailable' : String(Math.round(score * 100)),
    tone: score == null ? 'neutral' : score >= .9 ? 'good' : score >= .5 ? 'warning' : 'critical',
  })));
</script>
<Panel title="Lighthouse audit">
  {#if lighthouse?.status === 'completed'}
    <MetricCardGroup metrics={scores} label="Lighthouse scores" showChart={false}/>
    <p>{pageLabel} · Chromium · Desktop · Simulated throttling · Lighthouse {lighthouse.version ?? 'version unavailable'}</p>
    <p>{lighthouse.failedAuditCount ?? 'Unknown number of'} audits need review. Accessibility results are automated checks; manual evaluation is still required.</p>
    {#if lighthouse.findings?.length}<ul>{#each lighthouse.findings as finding}<li>{finding.title}</li>{/each}</ul>{/if}
  {:else}<p>{lighthouse ? `Audit ${lighthouse.status}. The browser capture remains available.` : 'Lighthouse was not requested or no audit evidence is available.'}</p>{/if}
  <TelescopeAuditEvidence href={auditHref} {active}/>
</Panel>
<Panel title="Carbon estimate">
  {#if carbon?.status === 'ready'}
    <p><strong>{carbon.gramsCO2e?.toPrecision(3)} g CO₂e</strong> for this captured page view.</p>
    <p>{carbon.transferBytes?.toLocaleString()} observed bytes · {carbon.knownRequests}/{carbon.totalRequests} requests with transfer sizes.</p>
  {:else}<p>An estimate requires a completed page view with transfer sizes for every request. It is unavailable for this selection.</p>{/if}
  {#if carbon}<p>Model SWD v4 · CO₂.js 0.19.0 · Global average electricity · Green hosting unverified. This models the captured transfers, including their observed cache behavior. It does not measure the test runner's electricity usage. <a href="https://github.com/thegreenwebfoundation/co2.js">CO₂.js by the Green Web Foundation</a>.</p>{/if}
</Panel>

<FieldTechnologyInsights {enrichments}/>
<BrowserObservationPanels {nativeTimings} {securityAudit} {originEpochMs} {durationMs} {timingHref} {securityHref} {ontimeselect} {illustrative}/>
<PlaywrightTraceReport traceUrl={playwrightTrace} {active}/>
