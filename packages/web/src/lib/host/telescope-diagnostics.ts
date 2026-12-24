/** Versioned capture diagnostics. Keep this pure projection in sync with CBT and the design system. */
export interface VisualProgress {
  schemaVersion: 1; method: 'rgb-difference-v1'; status: 'ready' | 'partial' | 'unavailable';
  origin: 'recording' | 'navigation' | 'interval'; alignmentUncertaintyMs?: number;
  reference: 'last-recorded-frame'; sampleWidth: number; sampleHeight: number; noiseThreshold: number;
  samples: { ms: number; percent: number }[]; durationMs: number; cadenceMs?: number;
  speedIndex: number | null; visuallyComplete: number | null; reason?: string;
}
export interface BrowserTelemetry {
  schemaVersion: 1 | 2;
  collector: 'cdp-performance-v1' | 'browser-runtime-v2';
  startedAtEpochMs: number;
  durationMs: number;
  intervalMs: number;
  scope: 'page-main-thread';
  status: 'ready' | 'partial' | 'unsupported';
  cpuStatus: 'ready' | 'unsupported';
  mainThreadStatus: 'ready' | 'unsupported';
  bandwidthStatus: 'ready' | 'unsupported';
  longTasksStatus: 'ready' | 'unsupported';
  clockUncertaintyMs: number;
  dropped: number;
  samples: BrowserTelemetrySample[];
  longTasks: { ms: number; durationMs: number; segment?: number | null }[];
  provenance?: BrowserTelemetryProvenance;
  segments?: BrowserTelemetrySegment[];
  boundaries?: BrowserTelemetryBoundary[];
  overhead?: BrowserTelemetryOverhead;
  counterStatus?: 'ready' | 'partial' | 'unsupported';
  reason?: string;
}

/** Scalars come from the named CDP source; gauges must never be differenced as counters. */
export interface BrowserTelemetrySample {
  ms: number; durationMs: number; cpuPercent: number | null; mainThreadMs: number | null; receivedBytes: number | null;
  segment?: number | null;
  gap?: 'navigation' | 'counter-reset' | 'query-failed' | 'clock-uncertain' | null;
  scriptMs?: number | null; layoutMs?: number | null; styleMs?: number | null;
  heapUsedBytes?: number | null; heapTotalBytes?: number | null;
  documents?: number | null; nodes?: number | null; listeners?: number | null;
  queryDurationMs?: number;
}

/** Execution identity is independent of an overridden, page-reported user agent. */
export interface BrowserTelemetryProvenance {
  requestedBrowser: string; engine: 'chromium' | 'firefox' | 'webkit' | 'unknown'; channel: string;
  browserVersion: string | null; agentVersion: string; playwrightVersion: string;
  identitySource: 'playwright-browser' | 'runner-config';
  userAgentSource: 'explicit' | 'append' | 'device' | 'browser-default';
  headless: boolean; viewport: { width: number; height: number }; deviceScaleFactor: number;
  isMobile: boolean; hasTouch: boolean; javaScriptEnabled: boolean;
  requestedCpuSlowdown: number; requestedConnection: string | null;
  counterSource: 'cdp-performance-and-memory' | 'unsupported';
  counterScope: 'page-target'; pageSource: 'page-reported';
  subframes: 'not-separated'; workers: 'not-collected'; popups: 'not-collected';
  /** Private raw evidence; public projections omit runner and raw page identity strings. */
  pageReported?: { hardwareConcurrency: number | null; deviceMemoryGiB: number | null };
  host?: { source: 'runner-process'; platform: string; architecture: string; nodeVersion: string; container: 'unknown' };
  page?: { userAgent: string; platform: string; hardwareConcurrency: number | null; deviceMemoryGiB: number | null };
}

/** A segment ends before continuity becomes uncertain; it is not a process identity. */
export interface BrowserTelemetrySegment {
  id: number; document: number | null; startMs: number; endMs: number | null;
  reason: 'initial' | 'navigation' | 'counter-reset';
  documentTimeOriginEpochMs: number | null; clockOffsetMs: number | null; clockUncertaintyMs: number | null;
}
export interface BrowserTelemetryBoundary {
  ms: number; kind: 'setup-start' | 'setup-end' | 'step-start' | 'step-end' | 'custom-metric-start' | 'custom-metric-end' | 'capture-end';
  step?: string; segment: number | null; sample: number | null;
}
export interface BrowserTelemetryOverhead {
  source: 'runner-monotonic-wall-clock'; queries: number; queryTotalMs: number; queryMaxMs: number;
  missedTicks: number; queryFailures: number; popupCount: number;
  perturbation: 'not-subtracted';
}

export interface EmulationSnapshot {
  schemaVersion: 1; executionKind: 'emulated'; profileId: string; profileVersion: 1; calibration: 'uncalibrated';
  engine: 'chromium' | 'firefox' | 'webkit'; viewport: { width: number; height: number }; screen: { width: number; height: number }; customized: boolean;
  deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean; cpuSlowdown: number; connectionType: string | null;
  network: { down: number; up: number; rtt: number } | null;
}
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function number(value: unknown, max = 3_600_000): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max; }

export function readEmulationSnapshot(value: unknown): EmulationSnapshot | null {
  if (!object(value) || value.schemaVersion !== 1 || value.executionKind !== 'emulated' || value.profileVersion !== 1 || value.calibration !== 'uncalibrated'
    || typeof value.profileId !== 'string' || !['android-lower-v1', 'android-flagship-v1', 'iphone-lower-v1', 'iphone-flagship-v1', 'custom-device'].includes(value.profileId) || !['chromium', 'firefox', 'webkit'].includes(String(value.engine))
    || typeof value.customized !== 'boolean' || !object(value.screen) || !number(value.screen.width, 8192) || !number(value.screen.height, 8192)
    || !object(value.viewport) || !number(value.viewport.width, 8192) || !number(value.viewport.height, 8192) || !number(value.deviceScaleFactor, 8)
    || !number(value.cpuSlowdown, 100) || typeof value.isMobile !== 'boolean' || typeof value.hasTouch !== 'boolean'
    || (value.connectionType !== null && (typeof value.connectionType !== 'string' || !/^[a-z0-9-]{1,40}$/.test(value.connectionType)))
    || (value.network !== null && (!object(value.network) || !number(value.network.down, 1e7) || !number(value.network.up, 1e7) || !number(value.network.rtt, 60000)))) return null;
  const network = value.network as EmulationSnapshot['network'];
  return { schemaVersion: 1, executionKind: 'emulated', profileId: value.profileId, profileVersion: 1, calibration: 'uncalibrated',
    engine: value.engine as EmulationSnapshot['engine'], customized: value.customized, screen: { width: value.screen.width, height: value.screen.height }, viewport: { width: value.viewport.width, height: value.viewport.height },
    deviceScaleFactor: value.deviceScaleFactor, isMobile: value.isMobile, hasTouch: value.hasTouch, cpuSlowdown: value.cpuSlowdown,
    connectionType: value.connectionType as string | null, network: network ? { down: network.down, up: network.up, rtt: network.rtt } : null };
}

/** Reconstruct only known scalar evidence; arbitrary uploaded strings/keys are never public diagnostics. */
export function readVisualProgress(value: unknown): VisualProgress | null {
  if (!object(value) || value.schemaVersion !== 1 || value.method !== 'rgb-difference-v1' || value.reference !== 'last-recorded-frame'
    || !['recording', 'navigation', 'interval'].includes(String(value.origin))
    || !['ready', 'partial', 'unavailable'].includes(String(value.status)) || value.sampleWidth !== 32 || value.sampleHeight !== 32
    || value.noiseThreshold !== 8 || !number(value.durationMs) || !Array.isArray(value.samples) || value.samples.length > 2400) return null;
  const samples: VisualProgress['samples'] = [];
  for (const sample of value.samples) {
    if (!object(sample) || !number(sample.ms) || !number(sample.percent, 100) || (samples.length && (sample.ms <= samples.at(-1)!.ms || sample.percent < samples.at(-1)!.percent))) return null;
    samples.push({ ms: sample.ms, percent: sample.percent });
  }
  if ((value.speedIndex !== null && !number(value.speedIndex)) || (value.visuallyComplete !== null && !number(value.visuallyComplete))) return null;
  if (value.status !== 'ready' && (value.speedIndex !== null || value.visuallyComplete !== null)) return null;
  return { schemaVersion: 1, origin: value.origin as VisualProgress['origin'], ...(number(value.alignmentUncertaintyMs) ? { alignmentUncertaintyMs: value.alignmentUncertaintyMs } : {}), method: 'rgb-difference-v1', status: value.status as VisualProgress['status'],
    reference: 'last-recorded-frame', sampleWidth: 32, sampleHeight: 32, noiseThreshold: 8, samples, durationMs: value.durationMs,
    ...(number(value.cadenceMs) ? { cadenceMs: value.cadenceMs } : {}), speedIndex: value.speedIndex as number | null,
    visuallyComplete: value.visuallyComplete as number | null,
    ...(value.status !== 'ready' ? { reason: value.status === 'partial' ? 'Recorded images did not establish stable visual completion; completion metrics are unavailable.' : 'Visual progress is unavailable for this capture.' } : {}) };
}

/** Enforce bounded known versions and discard private host/page identity and arbitrary keys. */
export function readBrowserTelemetry(value: unknown): BrowserTelemetry | null {
  if (!object(value) || !((value.schemaVersion === 1 && value.collector === 'cdp-performance-v1') || (value.schemaVersion === 2 && value.collector === 'browser-runtime-v2')) || value.scope !== 'page-main-thread'
    || !number(value.startedAtEpochMs, 10_000_000_000_000) || !number(value.durationMs) || !number(value.intervalMs, 10000)
    || !number(value.clockUncertaintyMs) || !number(value.dropped, 1e9) || !['ready', 'partial', 'unsupported'].includes(String(value.status))
    || !['cpuStatus', 'mainThreadStatus', 'bandwidthStatus', 'longTasksStatus'].every(key => value[key] === 'ready' || value[key] === 'unsupported')
    || !Array.isArray(value.samples) || value.samples.length > 4096 || !Array.isArray(value.longTasks) || value.longTasks.length > 4096) return null;
  try { if (JSON.stringify(value).length > 1024 * 1024 || new TextEncoder().encode(JSON.stringify(value)).length > 1024 * 1024) return null; } catch { return null; }
  const samples: BrowserTelemetry['samples'] = [];
  for (const sample of value.samples) {
    if (!object(sample) || !number(sample.ms) || !number(sample.durationMs) || (samples.length && sample.ms <= samples.at(-1)!.ms)
      || (sample.cpuPercent !== null && !number(sample.cpuPercent, 100)) || (sample.mainThreadMs !== null && !number(sample.mainThreadMs))
      || (sample.receivedBytes !== null && !number(sample.receivedBytes, 1e12))) return null;
    samples.push({ ms: sample.ms, durationMs: sample.durationMs, cpuPercent: sample.cpuPercent as number | null,
      mainThreadMs: sample.mainThreadMs as number | null, receivedBytes: sample.receivedBytes as number | null });
  }
  const longTasks: BrowserTelemetry['longTasks'] = [];
  for (const task of value.longTasks) {
    if (!object(task) || !number(task.ms) || !number(task.durationMs) || task.durationMs < 50) return null;
    longTasks.push({ ms: task.ms, durationMs: task.durationMs });
  }
  const result: BrowserTelemetry = { schemaVersion: value.schemaVersion as 1 | 2, collector: value.collector as BrowserTelemetry['collector'], scope: 'page-main-thread', startedAtEpochMs: value.startedAtEpochMs,
    durationMs: value.durationMs, intervalMs: value.intervalMs, clockUncertaintyMs: value.clockUncertaintyMs, dropped: value.dropped,
    status: value.status as BrowserTelemetry['status'], cpuStatus: value.cpuStatus as BrowserTelemetry['cpuStatus'],
    mainThreadStatus: value.mainThreadStatus as BrowserTelemetry['mainThreadStatus'], bandwidthStatus: value.bandwidthStatus as BrowserTelemetry['bandwidthStatus'],
    longTasksStatus: value.longTasksStatus as BrowserTelemetry['longTasksStatus'], samples, longTasks,
    ...(value.status !== 'ready' ? { reason: 'Diagnostic coverage is partial or unsupported; missing samples are not zero measurements.' } : {}) };
  if (value.schemaVersion === 2 && !runtimeExtensions(value, result)) return null;
  return result;
}

function runtimeExtensions(value: Record<string, unknown>, result: BrowserTelemetry): boolean {
  const integer = (value: unknown, max: number): value is number => number(value, max) && Number.isSafeInteger(value);
  if (!['ready', 'partial', 'unsupported'].includes(String(value.counterStatus)) || !Array.isArray(value.segments) || value.segments.length > 64
    || !Array.isArray(value.boundaries) || value.boundaries.length > 256 || !object(value.provenance) || !object(value.overhead)) return false;
  const p = value.provenance, o = value.overhead;
  const version = (value: unknown): value is string => typeof value === 'string' && /^\d+(?:\.\d+){1,4}(?:[ab]\d+)?(?:-(?:rc|alpha|beta)(?:\.\d+)?)?$/.test(value) && value.length <= 80;
  if (!['chrome', 'chrome-beta', 'chromium', 'canary', 'firefox', 'safari', 'edge'].includes(String(p.requestedBrowser))
    || !['chromium', 'firefox', 'webkit', 'unknown'].includes(String(p.engine)) || !['bundled', 'chrome', 'chrome-beta', 'chrome-canary', 'chromium', 'msedge'].includes(String(p.channel))
    || !(p.browserVersion === null || version(p.browserVersion)) || !version(p.agentVersion) || !version(p.playwrightVersion)
    || !['playwright-browser', 'runner-config'].includes(String(p.identitySource)) || !['explicit', 'append', 'device', 'browser-default'].includes(String(p.userAgentSource))
    || !['headless', 'isMobile', 'hasTouch', 'javaScriptEnabled'].every(key => typeof p[key] === 'boolean')
    || !object(p.viewport) || !integer(p.viewport.width, 8192) || !integer(p.viewport.height, 8192) || !number(p.deviceScaleFactor, 8)
    || !number(p.requestedCpuSlowdown, 100) || !(p.requestedConnection === null || ['3g', '3gfast', '3gslow', '2g', 'cable', 'dsl', '4g', 'fios', 'conservative-mobile', 'faster'].includes(String(p.requestedConnection)))
    || !['cdp-performance-and-memory', 'unsupported'].includes(String(p.counterSource)) || p.counterScope !== 'page-target' || p.pageSource !== 'page-reported'
    || p.subframes !== 'not-separated' || p.workers !== 'not-collected' || p.popups !== 'not-collected') return false;
  if (o.source !== 'runner-monotonic-wall-clock' || o.perturbation !== 'not-subtracted'
    || !['queries', 'missedTicks', 'queryFailures', 'popupCount'].every(key => integer(o[key], 1e9))
    || !number(o.queryTotalMs) || !number(o.queryMaxMs) || o.queryMaxMs > o.queryTotalMs) return false;
  result.counterStatus = value.counterStatus as BrowserTelemetry['counterStatus'];
  result.provenance = {
    requestedBrowser: String(p.requestedBrowser), engine: p.engine as BrowserTelemetryProvenance['engine'], channel: String(p.channel), browserVersion: p.browserVersion as string | null,
    agentVersion: p.agentVersion, playwrightVersion: p.playwrightVersion, identitySource: p.identitySource as BrowserTelemetryProvenance['identitySource'], userAgentSource: p.userAgentSource as BrowserTelemetryProvenance['userAgentSource'],
    headless: p.headless as boolean, viewport: { width: p.viewport.width, height: p.viewport.height }, deviceScaleFactor: p.deviceScaleFactor,
    isMobile: p.isMobile as boolean, hasTouch: p.hasTouch as boolean, javaScriptEnabled: p.javaScriptEnabled as boolean,
    requestedCpuSlowdown: p.requestedCpuSlowdown, requestedConnection: p.requestedConnection as string | null,
    counterSource: p.counterSource as BrowserTelemetryProvenance['counterSource'], counterScope: 'page-target', pageSource: 'page-reported', subframes: 'not-separated', workers: 'not-collected', popups: 'not-collected',
    // Numeric page reports are not verified physical CPU or RAM capacity. Raw UA/platform and host identity are never projected.
    ...(object(p.page) ? { pageReported: { hardwareConcurrency: integer(p.page.hardwareConcurrency, 4096) ? p.page.hardwareConcurrency : null,
      deviceMemoryGiB: number(p.page.deviceMemoryGiB, 4096) ? p.page.deviceMemoryGiB : null } } : object(p.pageReported) ? { pageReported: {
      hardwareConcurrency: integer(p.pageReported.hardwareConcurrency, 4096) ? p.pageReported.hardwareConcurrency : null,
      deviceMemoryGiB: number(p.pageReported.deviceMemoryGiB, 4096) ? p.pageReported.deviceMemoryGiB : null } } : {}),
  };
  result.overhead = { source: 'runner-monotonic-wall-clock', perturbation: 'not-subtracted', queries: o.queries as number, queryTotalMs: o.queryTotalMs,
    queryMaxMs: o.queryMaxMs, missedTicks: o.missedTicks as number, queryFailures: o.queryFailures as number, popupCount: o.popupCount as number };
  result.segments = [];
  for (const segment of value.segments) {
    if (!object(segment) || segment.id !== result.segments.length + 1 || !number(segment.startMs) || (segment.endMs !== null && (!number(segment.endMs) || segment.endMs < segment.startMs))
      || !(segment.document === null || integer(segment.document, 64) && segment.document > 0) || !['initial', 'navigation', 'counter-reset'].includes(String(segment.reason))
      || !(segment.documentTimeOriginEpochMs === null || number(segment.documentTimeOriginEpochMs, 1e13))
      || !(segment.clockOffsetMs === null || typeof segment.clockOffsetMs === 'number' && Number.isFinite(segment.clockOffsetMs) && Math.abs(segment.clockOffsetMs) <= 3_600_000)
      || !(segment.clockUncertaintyMs === null || number(segment.clockUncertaintyMs))) return false;
    result.segments.push({ id: segment.id, document: segment.document as number | null, startMs: segment.startMs, endMs: segment.endMs as number | null,
      reason: segment.reason as BrowserTelemetrySegment['reason'], documentTimeOriginEpochMs: segment.documentTimeOriginEpochMs as number | null,
      clockOffsetMs: segment.clockOffsetMs as number | null, clockUncertaintyMs: segment.clockUncertaintyMs as number | null });
  }
  const segmentId = (id: unknown): id is number | null => id === null || integer(id, result.segments!.length) && id > 0;
  for (const [index, raw] of (value.samples as Record<string, unknown>[]).entries()) {
    if (!segmentId(raw.segment) || ![null, 'navigation', 'counter-reset', 'query-failed', 'clock-uncertain'].includes(raw.gap as null)
      || !number(raw.queryDurationMs) || !['scriptMs', 'layoutMs', 'styleMs', 'heapUsedBytes', 'heapTotalBytes', 'documents', 'nodes', 'listeners'].every(key => raw[key] === null || number(raw[key], key.endsWith('Bytes') ? 1e12 : key.endsWith('Ms') ? 3_600_000 : 1e9))) return false;
    Object.assign(result.samples[index], { segment: raw.segment, gap: raw.gap, queryDurationMs: raw.queryDurationMs,
      scriptMs: raw.scriptMs, layoutMs: raw.layoutMs, styleMs: raw.styleMs, heapUsedBytes: raw.heapUsedBytes, heapTotalBytes: raw.heapTotalBytes, documents: raw.documents, nodes: raw.nodes, listeners: raw.listeners });
  }
  for (const [index, raw] of (value.longTasks as Record<string, unknown>[]).entries()) {
    if (!segmentId(raw.segment)) return false;
    result.longTasks[index].segment = raw.segment;
  }
  result.boundaries = [];
  for (const boundary of value.boundaries) {
    if (!object(boundary) || !number(boundary.ms) || !['setup-start', 'setup-end', 'step-start', 'step-end', 'custom-metric-start', 'custom-metric-end', 'capture-end'].includes(String(boundary.kind))
      || !segmentId(boundary.segment) || !(boundary.sample === null || integer(boundary.sample, result.samples.length - 1))
      || !(boundary.step === undefined || typeof boundary.step === 'string' && /^\d{4}$/.test(boundary.step))) return false;
    result.boundaries.push({ ms: boundary.ms, kind: boundary.kind as BrowserTelemetryBoundary['kind'], segment: boundary.segment,
      sample: boundary.sample as number | null, ...(boundary.step ? { step: boundary.step as string } : {}) });
  }
  return true;
}

/** Human-readable software labels from a fixed catalog, never uploaded arbitrary names. */
export function emulatedDeviceLabel(snapshot: EmulationSnapshot): string {
  return (snapshot.customized ? 'Custom — based on ' : '') + (({ 'android-lower-v1': 'Android · Lower powered', 'android-flagship-v1': 'Android · Flagship',
    'iphone-lower-v1': 'iPhone · Lower powered · Layout only', 'iphone-flagship-v1': 'iPhone · Flagship · Layout only' } as Record<string, string>)[snapshot.profileId] ?? 'browser profile');
}
