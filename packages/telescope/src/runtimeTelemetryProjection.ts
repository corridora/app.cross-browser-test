import type {
  BrowserTelemetry,
  BrowserTelemetryProvenance,
  BrowserTelemetrySegment,
  BrowserTelemetryBoundary,
} from './types.js';
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function number(value: unknown, max = 3_600_000): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max
  );
}

/** Enforce bounded known versions and discard private host/page identity and arbitrary keys. */
export function readBrowserTelemetry(value: unknown): BrowserTelemetry | null {
  if (
    !object(value) ||
    !(
      (value.schemaVersion === 1 && value.collector === 'cdp-performance-v1') ||
      (value.schemaVersion === 2 && value.collector === 'browser-runtime-v2')
    ) ||
    value.scope !== 'page-main-thread' ||
    !number(value.startedAtEpochMs, 10_000_000_000_000) ||
    !number(value.durationMs) ||
    !number(value.intervalMs, 10000) ||
    !number(value.clockUncertaintyMs) ||
    !number(value.dropped, 1e9) ||
    !['ready', 'partial', 'unsupported'].includes(String(value.status)) ||
    ![
      'cpuStatus',
      'mainThreadStatus',
      'bandwidthStatus',
      'longTasksStatus',
    ].every(key => value[key] === 'ready' || value[key] === 'unsupported') ||
    !Array.isArray(value.samples) ||
    value.samples.length > 4096 ||
    !Array.isArray(value.longTasks) ||
    value.longTasks.length > 4096
  )
    return null;
  try {
    if (
      JSON.stringify(value).length > 1024 * 1024 ||
      new TextEncoder().encode(JSON.stringify(value)).length > 1024 * 1024
    )
      return null;
  } catch {
    return null;
  }
  const samples: BrowserTelemetry['samples'] = [];
  for (const sample of value.samples) {
    if (
      !object(sample) ||
      !number(sample.ms) ||
      !number(sample.durationMs) ||
      (samples.length && sample.ms <= samples.at(-1)!.ms) ||
      (sample.cpuPercent !== null && !number(sample.cpuPercent, 100)) ||
      (sample.mainThreadMs !== null && !number(sample.mainThreadMs)) ||
      (sample.receivedBytes !== null && !number(sample.receivedBytes, 1e12))
    )
      return null;
    samples.push({
      ms: sample.ms,
      durationMs: sample.durationMs,
      cpuPercent: sample.cpuPercent as number | null,
      mainThreadMs: sample.mainThreadMs as number | null,
      receivedBytes: sample.receivedBytes as number | null,
    });
  }
  const longTasks: BrowserTelemetry['longTasks'] = [];
  for (const task of value.longTasks) {
    if (
      !object(task) ||
      !number(task.ms) ||
      !number(task.durationMs) ||
      task.durationMs < 50
    )
      return null;
    longTasks.push({ ms: task.ms, durationMs: task.durationMs });
  }
  const result: BrowserTelemetry = {
    schemaVersion: value.schemaVersion as 1 | 2,
    collector: value.collector as BrowserTelemetry['collector'],
    scope: 'page-main-thread',
    startedAtEpochMs: value.startedAtEpochMs,
    durationMs: value.durationMs,
    intervalMs: value.intervalMs,
    clockUncertaintyMs: value.clockUncertaintyMs,
    dropped: value.dropped,
    status: value.status as BrowserTelemetry['status'],
    cpuStatus: value.cpuStatus as BrowserTelemetry['cpuStatus'],
    mainThreadStatus:
      value.mainThreadStatus as BrowserTelemetry['mainThreadStatus'],
    bandwidthStatus:
      value.bandwidthStatus as BrowserTelemetry['bandwidthStatus'],
    longTasksStatus:
      value.longTasksStatus as BrowserTelemetry['longTasksStatus'],
    samples,
    longTasks,
    ...(value.status !== 'ready'
      ? {
          reason:
            'Diagnostic coverage is partial or unsupported; missing samples are not zero measurements.',
        }
      : {}),
  };
  if (value.schemaVersion === 2 && !runtimeExtensions(value, result))
    return null;
  return result;
}

function runtimeExtensions(
  value: Record<string, unknown>,
  result: BrowserTelemetry,
): boolean {
  const integer = (value: unknown, max: number): value is number =>
    number(value, max) && Number.isSafeInteger(value);
  if (
    !['ready', 'partial', 'unsupported'].includes(
      String(value.counterStatus),
    ) ||
    !Array.isArray(value.segments) ||
    value.segments.length > 64 ||
    !Array.isArray(value.boundaries) ||
    value.boundaries.length > 256 ||
    !object(value.provenance) ||
    !object(value.overhead)
  )
    return false;
  const p = value.provenance,
    o = value.overhead;
  const version = (value: unknown): value is string =>
    typeof value === 'string' &&
    /^\d+(?:\.\d+){1,4}(?:[ab]\d+)?(?:-(?:rc|alpha|beta)(?:\.\d+)?)?$/.test(
      value,
    ) &&
    value.length <= 80;
  if (
    ![
      'chrome',
      'chrome-beta',
      'chromium',
      'canary',
      'firefox',
      'safari',
      'edge',
    ].includes(String(p.requestedBrowser)) ||
    !['chromium', 'firefox', 'webkit', 'unknown'].includes(String(p.engine)) ||
    ![
      'bundled',
      'chrome',
      'chrome-beta',
      'chrome-canary',
      'chromium',
      'msedge',
    ].includes(String(p.channel)) ||
    !(p.browserVersion === null || version(p.browserVersion)) ||
    !version(p.agentVersion) ||
    !version(p.playwrightVersion) ||
    !['playwright-browser', 'runner-config'].includes(
      String(p.identitySource),
    ) ||
    !['explicit', 'append', 'device', 'browser-default'].includes(
      String(p.userAgentSource),
    ) ||
    !['headless', 'isMobile', 'hasTouch', 'javaScriptEnabled'].every(
      key => typeof p[key] === 'boolean',
    ) ||
    !object(p.viewport) ||
    !integer(p.viewport.width, 8192) ||
    !integer(p.viewport.height, 8192) ||
    !number(p.deviceScaleFactor, 8) ||
    !number(p.requestedCpuSlowdown, 100) ||
    !(
      p.requestedConnection === null ||
      [
        '3g',
        '3gfast',
        '3gslow',
        '2g',
        'cable',
        'dsl',
        '4g',
        'fios',
        'conservative-mobile',
        'faster',
      ].includes(String(p.requestedConnection))
    ) ||
    !['cdp-performance-and-memory', 'unsupported'].includes(
      String(p.counterSource),
    ) ||
    p.counterScope !== 'page-target' ||
    p.pageSource !== 'page-reported' ||
    p.subframes !== 'not-separated' ||
    p.workers !== 'not-collected' ||
    p.popups !== 'not-collected'
  )
    return false;
  if (
    o.source !== 'runner-monotonic-wall-clock' ||
    o.perturbation !== 'not-subtracted' ||
    !['queries', 'missedTicks', 'queryFailures', 'popupCount'].every(key =>
      integer(o[key], 1e9),
    ) ||
    !number(o.queryTotalMs) ||
    !number(o.queryMaxMs) ||
    o.queryMaxMs > o.queryTotalMs
  )
    return false;
  result.counterStatus =
    value.counterStatus as BrowserTelemetry['counterStatus'];
  result.provenance = {
    requestedBrowser: String(p.requestedBrowser),
    engine: p.engine as BrowserTelemetryProvenance['engine'],
    channel: String(p.channel),
    browserVersion: p.browserVersion as string | null,
    agentVersion: p.agentVersion,
    playwrightVersion: p.playwrightVersion,
    identitySource:
      p.identitySource as BrowserTelemetryProvenance['identitySource'],
    userAgentSource:
      p.userAgentSource as BrowserTelemetryProvenance['userAgentSource'],
    headless: p.headless as boolean,
    viewport: { width: p.viewport.width, height: p.viewport.height },
    deviceScaleFactor: p.deviceScaleFactor,
    isMobile: p.isMobile as boolean,
    hasTouch: p.hasTouch as boolean,
    javaScriptEnabled: p.javaScriptEnabled as boolean,
    requestedCpuSlowdown: p.requestedCpuSlowdown,
    requestedConnection: p.requestedConnection as string | null,
    counterSource:
      p.counterSource as BrowserTelemetryProvenance['counterSource'],
    counterScope: 'page-target',
    pageSource: 'page-reported',
    subframes: 'not-separated',
    workers: 'not-collected',
    popups: 'not-collected',
    // Numeric page reports are not verified physical CPU or RAM capacity. Raw UA/platform and host identity are never projected.
    ...(object(p.page)
      ? {
          pageReported: {
            hardwareConcurrency: integer(p.page.hardwareConcurrency, 4096)
              ? p.page.hardwareConcurrency
              : null,
            deviceMemoryGiB: number(p.page.deviceMemoryGiB, 4096)
              ? p.page.deviceMemoryGiB
              : null,
          },
        }
      : object(p.pageReported)
        ? {
            pageReported: {
              hardwareConcurrency: integer(
                p.pageReported.hardwareConcurrency,
                4096,
              )
                ? p.pageReported.hardwareConcurrency
                : null,
              deviceMemoryGiB: number(p.pageReported.deviceMemoryGiB, 4096)
                ? p.pageReported.deviceMemoryGiB
                : null,
            },
          }
        : {}),
  };
  result.overhead = {
    source: 'runner-monotonic-wall-clock',
    perturbation: 'not-subtracted',
    queries: o.queries as number,
    queryTotalMs: o.queryTotalMs,
    queryMaxMs: o.queryMaxMs,
    missedTicks: o.missedTicks as number,
    queryFailures: o.queryFailures as number,
    popupCount: o.popupCount as number,
  };
  result.segments = [];
  for (const segment of value.segments) {
    if (
      !object(segment) ||
      segment.id !== result.segments.length + 1 ||
      !number(segment.startMs) ||
      (segment.endMs !== null &&
        (!number(segment.endMs) || segment.endMs < segment.startMs)) ||
      !(
        segment.document === null ||
        (integer(segment.document, 64) && segment.document > 0)
      ) ||
      !['initial', 'navigation', 'counter-reset'].includes(
        String(segment.reason),
      ) ||
      !(
        segment.documentTimeOriginEpochMs === null ||
        number(segment.documentTimeOriginEpochMs, 1e13)
      ) ||
      !(
        segment.clockOffsetMs === null ||
        (typeof segment.clockOffsetMs === 'number' &&
          Number.isFinite(segment.clockOffsetMs) &&
          Math.abs(segment.clockOffsetMs) <= 3_600_000)
      ) ||
      !(
        segment.clockUncertaintyMs === null ||
        number(segment.clockUncertaintyMs)
      )
    )
      return false;
    result.segments.push({
      id: segment.id,
      document: segment.document as number | null,
      startMs: segment.startMs,
      endMs: segment.endMs as number | null,
      reason: segment.reason as BrowserTelemetrySegment['reason'],
      documentTimeOriginEpochMs: segment.documentTimeOriginEpochMs as
        number | null,
      clockOffsetMs: segment.clockOffsetMs as number | null,
      clockUncertaintyMs: segment.clockUncertaintyMs as number | null,
    });
  }
  const segmentId = (id: unknown): id is number | null =>
    id === null || (integer(id, result.segments!.length) && id > 0);
  for (const [index, raw] of (
    value.samples as Record<string, unknown>[]
  ).entries()) {
    if (
      !segmentId(raw.segment) ||
      ![
        null,
        'navigation',
        'counter-reset',
        'query-failed',
        'clock-uncertain',
      ].includes(raw.gap as null) ||
      !number(raw.queryDurationMs) ||
      ![
        'scriptMs',
        'layoutMs',
        'styleMs',
        'heapUsedBytes',
        'heapTotalBytes',
        'documents',
        'nodes',
        'listeners',
      ].every(
        key =>
          raw[key] === null ||
          number(
            raw[key],
            key.endsWith('Bytes') ? 1e12 : key.endsWith('Ms') ? 3_600_000 : 1e9,
          ),
      )
    )
      return false;
    Object.assign(result.samples[index], {
      segment: raw.segment,
      gap: raw.gap,
      queryDurationMs: raw.queryDurationMs,
      scriptMs: raw.scriptMs,
      layoutMs: raw.layoutMs,
      styleMs: raw.styleMs,
      heapUsedBytes: raw.heapUsedBytes,
      heapTotalBytes: raw.heapTotalBytes,
      documents: raw.documents,
      nodes: raw.nodes,
      listeners: raw.listeners,
    });
  }
  for (const [index, raw] of (
    value.longTasks as Record<string, unknown>[]
  ).entries()) {
    if (!segmentId(raw.segment)) return false;
    result.longTasks[index].segment = raw.segment;
  }
  result.boundaries = [];
  for (const boundary of value.boundaries) {
    if (
      !object(boundary) ||
      !number(boundary.ms) ||
      ![
        'setup-start',
        'setup-end',
        'step-start',
        'step-end',
        'custom-metric-start',
        'custom-metric-end',
        'capture-end',
      ].includes(String(boundary.kind)) ||
      !segmentId(boundary.segment) ||
      !(
        boundary.sample === null ||
        integer(boundary.sample, result.samples.length - 1)
      ) ||
      !(
        boundary.step === undefined ||
        (typeof boundary.step === 'string' && /^\d{4}$/.test(boundary.step))
      )
    )
      return false;
    result.boundaries.push({
      ms: boundary.ms,
      kind: boundary.kind as BrowserTelemetryBoundary['kind'],
      segment: boundary.segment,
      sample: boundary.sample as number | null,
      ...(boundary.step ? { step: boundary.step as string } : {}),
    });
  }
  return true;
}
