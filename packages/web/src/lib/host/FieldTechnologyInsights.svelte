<script lang="ts">
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import SelectField from '@corridora/design-system/components/SelectField.svelte';
  import { readTelescopeEnrichments, INSIGHT_NOTICES, type TelescopeEnrichments, type InsightSnapshot } from './telescope-enrichments.ts';
  let { enrichments }: { enrichments?: TelescopeEnrichments } = $props();
  const data = $derived(readTelescopeEnrichments(enrichments));
  let selectedCohort = $state('worldwide-all');
  const cohort = $derived(data?.beacon?.cohorts?.find(item => item.id === selectedCohort) ?? data?.beacon?.cohorts?.[0]);
  const titles = {lcp:'LCP',inp:'INP',cls:'CLS'} as const;
  const metricKeys = ['lcp','inp','cls'] as const;
  function metric(value: number | null | undefined, id: string): string { return value === null || value === undefined ? 'Unavailable' : `${value.toLocaleString(undefined,{maximumFractionDigits:3})}${id === 'cls' ? '' : ' ms'}`; }
  function providerStatus(snapshot?: InsightSnapshot): string {
    if (!snapshot) return 'Not configured or no saved snapshot is available.';
    const reasons: Record<string,string> = {'not-configured':'This provider is not configured.','not-scheduled':'No enrichment has been scheduled for this capture.','not-eligible':'The capture has no approved eligible public origin.','no-coverage':'The provider has no record for this scope.','provider-error':'Provider unavailable.','quota':'Provider quota is unavailable.','invalid-response':'Provider evidence could not be validated.','capture-unavailable':'Required retained evidence is unavailable.','no-prior-catalog':'No benchmark catalog was available at capture time.','sparse':'The cohort has insufficient coverage.','budget':'The configured processing budget was exceeded.','unsupported':'Unsupported snapshot version.'};
    return `${snapshot.status}${snapshot.reason ? ` · ${reasons[snapshot.reason] ?? 'Unavailable evidence.'}` : ''}`;
  }
  function download() {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link = document.createElement('a'); link.href=url;link.download='cbt-field-technology-insights.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
</script>

<Panel title="CrUX field data">
  <p>{providerStatus(data?.crux)} Historical field data remains separate from this browser run's lab measurements.</p>
  {#if data?.crux}
    <p>Origin only: <code>{data.crux.origin ?? 'Unavailable'}</code> · {data.crux.formFactor ?? 'ALL'} form factors · Chrome population. The selected lab browser and agent location do not define this population.</p>
    {#if data.crux.period}<p>Collection: {data.crux.period.first}–{data.crux.period.last} · Retrieved {data.crux.retrievedAt ?? 'Unavailable'} · Revision {data.crux.revision}.</p>{/if}
    {#if data.crux.metrics}
      <div class="table"><table><thead><tr><th>Metric</th><th>Field p75</th><th>Good / needs improvement / poor</th></tr></thead><tbody>
        {#each metricKeys as key}<tr><th>{titles[key]}</th><td>{metric(data.crux.metrics[key]?.p75,key)}</td><td>{data.crux.metrics[key]?.histogram?.map(bin=>`${(bin.density*100).toFixed(1)}%`).join(' / ') ?? 'Unavailable'}</td></tr>{/each}
      </tbody></table></div>
    {/if}
    <p>Provider {data.crux.producerRevision}. Missing metrics and origins without coverage remain unavailable.</p>
  {/if}
  <p><a href={INSIGHT_NOTICES.crux.url}>Chrome UX Report methodology</a></p>
</Panel>
<Panel title="Cloudflare BEACON benchmarks">
  <p>{providerStatus(data?.beacon)} Worldwide published navigation cohorts; these are population benchmarks rather than site-specific field data.</p>
  {#if data?.beacon?.cohorts?.length}
    <SelectField label="Benchmark cohort" bind:value={selectedCohort} options={data.beacon.cohorts.map(item=>({value:item.id,label:`Worldwide · ${item.device} devices · ${item.engine} engines`}))}/>
    {#if cohort}
      <p>{cohort.status} · Page views · {cohort.period.first}–{cohort.period.last} · Catalog retrieved {cohort.retrievedAt}.</p>
      <div class="table"><table><thead><tr><th>Metric</th><th>Approximate p75</th><th>Approximate p90</th><th>Metric observations</th></tr></thead><tbody>
        {#each metricKeys as key}<tr><th>{titles[key]}</th><td>{metric(cohort.metrics[key]?.p75,key)}</td><td>{metric(cohort.metrics[key]?.p90,key)}</td><td>{cohort.metrics[key]?.samples?.toLocaleString() ?? 'Unavailable'}</td></tr>{/each}
      </tbody></table></div>
    {/if}
    <p>Revision {data.beacon.revision} · {data.beacon.producerRevision}. The saved catalog was available at capture time. Agent location does not select a country or audience. Sparse metrics stay unavailable.</p>
  {/if}
  <p><a href={INSIGHT_NOTICES.beacon.url}>Cloudflare BEACON / RUM Archive</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Adapted by merging 28 complete days of page-view histograms; approximate percentiles, CLS scaled to unitless values. Counts describe published metric observations, not total site traffic. Preserve attribution and ShareAlike terms when redistributing this adaptation.</p>
</Panel>
<Panel title="Detected technologies">
  <p>{providerStatus(data?.technologies)} Passive evidence from the whole retained capture, including journey pages. This panel does not change scope when selecting a step.</p>
  {#if data?.technologies}
    <p>Revision {data.technologies.revision} · {data.technologies.producerRevision} · Retrieved {data.technologies.retrievedAt ?? 'Unavailable'}.</p>
    {#if data.technologies.technologies?.length}
      <div class="table"><table><thead><tr><th>Technology</th><th>Categories</th><th>Fingerprint confidence</th><th>Version (private)</th></tr></thead><tbody>
        {#each data.technologies.technologies as technology}<tr><td>{technology.name}<br/><small>{technology.evidence.join(', ')}</small></td><td>{technology.categories.join(', ')}</td><td>{technology.confidence}%</td><td>{technology.version || 'Unavailable in this view'}</td></tr>{/each}
      </tbody></table></div>
    {:else}<p>No technologies matched the retained signals. Unobserved technologies remain unknown.</p>{/if}
    {#if data.technologies.coverage}<p>Coverage: headers {data.technologies.coverage.headers ? 'observed' : 'unavailable'}, resource names {data.technologies.coverage.resourceNames ? 'observed' : 'unavailable'}, DOM/JavaScript not collected. {data.technologies.coverage.truncated ? 'Evidence was truncated.' : ''}</p>{/if}
  {/if}
  <p><a href={INSIGHT_NOTICES.technologies.url}>HTTP Archive Wappalyzer</a> · GPL-3.0 detector source and notices. Fingerprints and inferred versions can be wrong; this is not an active scan or proof of a vulnerability. Response bodies, cookies and page execution are excluded.</p>
</Panel>
{#if data}<button type="button" class="btn-secondary" onclick={download}>Download field and technology snapshots</button>{/if}
<style>
  p {font-size:var(--font-size-ui);overflow-wrap:anywhere;} .table {overflow:auto;max-width:100%;} table {width:100%;border-collapse:collapse;font-size:var(--font-size-ui);} th,td {padding:var(--space-2);text-align:left;vertical-align:top;border-bottom:1px solid var(--line);} code,small {overflow-wrap:anywhere;}
</style>
