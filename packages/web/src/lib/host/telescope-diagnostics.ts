/** Version 1 capture diagnostics. Keep this pure projection in sync with CBT and the design system. */
export interface VisualProgress {
  schemaVersion: 1; method: 'rgb-difference-v1'; status: 'ready' | 'partial' | 'unavailable';
  origin: 'recording' | 'navigation' | 'interval'; alignmentUncertaintyMs?: number;
  reference: 'last-recorded-frame'; sampleWidth: number; sampleHeight: number; noiseThreshold: number;
  samples: { ms: number; percent: number }[]; durationMs: number; cadenceMs?: number;
  speedIndex: number | null; visuallyComplete: number | null; reason?: string;
}
export interface BrowserTelemetry {
  schemaVersion: 1; collector: 'cdp-performance-v1'; startedAtEpochMs: number; durationMs: number; intervalMs: number;
  scope: 'page-main-thread'; status: 'ready' | 'partial' | 'unsupported';
  cpuStatus: 'ready' | 'unsupported'; mainThreadStatus: 'ready' | 'unsupported';
  bandwidthStatus: 'ready' | 'unsupported'; longTasksStatus: 'ready' | 'unsupported';
  clockUncertaintyMs: number; dropped: number;
  samples: { ms: number; durationMs: number; cpuPercent: number | null; mainThreadMs: number | null; receivedBytes: number | null }[];
  longTasks: { ms: number; durationMs: number }[]; reason?: string;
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
    ...(value.status !== 'ready' ? { reason: value.status === 'partial' ? 'The recorded final image did not settle; completion metrics are unavailable.' : 'Visual progress is unavailable for this capture.' } : {}) };
}

/** Enforce format budgets and project no URLs, headers, payloads, task names or source text. */
export function readBrowserTelemetry(value: unknown): BrowserTelemetry | null {
  if (!object(value) || value.schemaVersion !== 1 || value.collector !== 'cdp-performance-v1' || value.scope !== 'page-main-thread'
    || !number(value.startedAtEpochMs, 10_000_000_000_000) || !number(value.durationMs) || !number(value.intervalMs, 10000)
    || !number(value.clockUncertaintyMs) || !number(value.dropped, 1e9) || !['ready', 'partial', 'unsupported'].includes(String(value.status))
    || !['cpuStatus', 'mainThreadStatus', 'bandwidthStatus', 'longTasksStatus'].every(key => value[key] === 'ready' || value[key] === 'unsupported')
    || !Array.isArray(value.samples) || value.samples.length > 4096 || !Array.isArray(value.longTasks) || value.longTasks.length > 4096) return null;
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
  return { schemaVersion: 1, collector: 'cdp-performance-v1', scope: 'page-main-thread', startedAtEpochMs: value.startedAtEpochMs,
    durationMs: value.durationMs, intervalMs: value.intervalMs, clockUncertaintyMs: value.clockUncertaintyMs, dropped: value.dropped,
    status: value.status as BrowserTelemetry['status'], cpuStatus: value.cpuStatus as BrowserTelemetry['cpuStatus'],
    mainThreadStatus: value.mainThreadStatus as BrowserTelemetry['mainThreadStatus'], bandwidthStatus: value.bandwidthStatus as BrowserTelemetry['bandwidthStatus'],
    longTasksStatus: value.longTasksStatus as BrowserTelemetry['longTasksStatus'], samples, longTasks,
    ...(value.status !== 'ready' ? { reason: 'Diagnostic coverage is partial or unsupported; missing samples are not zero measurements.' } : {}) };
}

/** Human-readable software labels from a fixed catalog, never uploaded arbitrary names. */
export function emulatedDeviceLabel(snapshot: EmulationSnapshot): string {
  return (snapshot.customized ? 'Custom — based on ' : '') + (({ 'android-lower-v1': 'Android · Lower powered', 'android-flagship-v1': 'Android · Flagship',
    'iphone-lower-v1': 'iPhone · Lower powered · Layout only', 'iphone-flagship-v1': 'iPhone · Flagship · Layout only' } as Record<string, string>)[snapshot.profileId] ?? 'browser profile');
}
