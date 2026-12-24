import { readTelescopeInsights, type TelescopeInsights } from './telescope-insights.ts';
export interface TelescopeLegacyMetrics {
  lcp: number | null;
  cls: number | null;
  fcp: number | null;
  ttfb: number | null;
  load: number | null;
}

const metricKeys = ['lcp', 'cls', 'fcp', 'ttfb', 'load', 'domContentLoaded', 'inp', 'tbt', 'speedIndex', 'actionDuration',
  'documentStatus', 'requestCount', 'networkFailureCount', 'http4xxCount', 'http5xxCount', 'documentTransferBytes', 'transferBytes', 'transferSizeCount'] as const;

export type TelescopeSummaryMetrics = Record<(typeof metricKeys)[number], number | null>;
export type TelescopeSummaryProvenance = 'native' | 'browser-import' | 'illustrative' | 'webpagetest';
export type TelescopeMetricUnit = 'ms' | 'bytes' | 'score' | 'count';

export interface TelescopeCaptureSummary {
  conditions?: {cache?: "cold"|"warm";shaping?:string;browserVersion?:string;engine?:"chromium"|"firefox"|"webkit";viewportWidth?:number;viewportHeight?:number;cpuSlowdown?:number;navigationTarget?:string};
  insights?: TelescopeInsights;
  version: 1;
  provenance: TelescopeSummaryProvenance;
  scope: 'navigation' | 'interaction';
  availability: 'ready' | 'partial' | 'unavailable';
  metrics: TelescopeSummaryMetrics;
  definitions: {
    cls: 'session-window' | 'imported-unspecified';
    ttfb: 'navigation-to-response-start' | 'imported-unspecified';
    load: 'navigation-to-load-end' | 'imported-unspecified';
    transferBytes: 'har-observed-transfer' | 'wpt-reported-transfer';
  };
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const measurement = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** Accept only public, versioned measurements and preserve numeric zero. */
export function readTelescopeSummary(value: unknown): TelescopeCaptureSummary | undefined {
  if (!record(value) || value.version !== 1 || !record(value.metrics) || !record(value.definitions)) return;
  const { scope, provenance, availability, metrics, definitions } = value;
  if (scope !== 'navigation' && scope !== 'interaction' ||
      provenance !== 'native' && provenance !== 'browser-import' && provenance !== 'illustrative' && provenance !== 'webpagetest' ||
      availability !== 'ready' && availability !== 'partial' && availability !== 'unavailable') return;
  const { cls, ttfb, load, transferBytes } = definitions;
  if (cls !== 'session-window' && cls !== 'imported-unspecified' ||
      ttfb !== 'navigation-to-response-start' && ttfb !== 'imported-unspecified' ||
      load !== 'navigation-to-load-end' && load !== 'imported-unspecified' || transferBytes !== 'har-observed-transfer' && transferBytes !== 'wpt-reported-transfer') return;

    const conditions: NonNullable<TelescopeCaptureSummary['conditions']> = {};
    if(record(value.conditions)) {
      const c=value.conditions;
      if(c.cache==='cold'||c.cache==='warm')conditions.cache=c.cache;
      if(typeof c.shaping==='string'&&/^[a-zA-Z0-9][\w .:/()-]{0,127}$/.test(c.shaping))conditions.shaping=c.shaping;
      if(typeof c.browserVersion==='string'&&/^[0-9][a-zA-Z0-9 ._-]{0,127}$/.test(c.browserVersion))conditions.browserVersion=c.browserVersion;
      if(c.engine==='chromium'||c.engine==='firefox'||c.engine==='webkit')conditions.engine=c.engine;
      if(typeof c.navigationTarget==='string'&&/^[a-f0-9]{64}$/.test(c.navigationTarget))conditions.navigationTarget=c.navigationTarget;
      for(const key of ['viewportWidth','viewportHeight'] as const)if(typeof c[key]==='number'&&Number.isInteger(c[key])&&c[key]>=1&&c[key]<=8192)conditions[key]=c[key];
      if(typeof c.cpuSlowdown==='number'&&Number.isFinite(c.cpuSlowdown)&&c.cpuSlowdown>=1&&c.cpuSlowdown<=100)conditions.cpuSlowdown=c.cpuSlowdown;
    }

  return { version: 1, scope, provenance, availability,
    ...(Object.keys(conditions).length ? {conditions} : {}),
    ...(value.insights ? { insights: readTelescopeInsights(value.insights) } : {}),
    metrics: Object.fromEntries(metricKeys.map(key => [key, measurement(metrics[key])])) as TelescopeSummaryMetrics,
    definitions: { cls, ttfb, load, transferBytes },
  };
}

export function formatTelescopeMetric(value: unknown, unit: TelescopeMetricUnit = 'ms'): string {
  const measured = measurement(value);
  if (measured === null) return 'Unavailable';
  switch (unit) {
    case 'score': return measured.toFixed(3);
    case 'count': return new Intl.NumberFormat('en-US').format(measured);
    case 'bytes': return measured >= 1024 ** 2 ? `${(measured / 1024 ** 2).toFixed(2)} MiB`
      : measured >= 1024 ? `${(measured / 1024).toFixed(1)} KiB` : `${measured} B`;
    case 'ms': return measured >= 1000 ? `${(measured / 1000).toFixed(2)} s` : `${Math.round(measured)} ms`;
  }
}

export function telescopeSummaryProvenanceLabel(provenance: TelescopeSummaryProvenance): string {
  switch (provenance) {
    case 'native': return 'Telescope capture';
    case 'webpagetest': return 'WebPageTest import';
    case 'browser-import': return 'Browser import';
    case 'illustrative': return 'Illustrative';
  }
}

/** Read only bounded, explicitly indexed page/view summaries. */
export function readTelescopeStepSummaries(value:unknown):Record<string,TelescopeCaptureSummary>|undefined {
 if(!record(value))return;
 return Object.fromEntries(Object.entries(value).slice(0,100).flatMap(([id,value])=>{const summary=/^\d{4}$/.test(id)?readTelescopeSummary(value):undefined;return summary?[[id,summary]]:[];}));
}

/** Select only this page's indexed Insights; never substitute a different requested step. */
export function telescopeInsightSelection(summary?:TelescopeCaptureSummary,steps?:Record<string,TelescopeCaptureSummary>,stepId?:string|null){
 if(stepId)return {insights:steps?.[stepId]?.insights,auditStep:stepId};
 const first=steps?.['0001']?.scope==='navigation'?steps['0001']:undefined;
 return {insights:first?{...first.insights,...(!first.insights?.lighthouse&&summary?.insights?.lighthouse?{lighthouse:summary.insights.lighthouse}:{})}:summary?.insights,auditStep:first?.insights?.lighthouse?'0001':undefined};
}
