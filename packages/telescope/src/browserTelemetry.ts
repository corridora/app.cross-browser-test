import crypto from 'node:crypto';
import type { BrowserContext, CDPSession, Page } from 'playwright';
import type { BrowserTelemetry } from './types.js';

const INTERVAL_MS = 250;
const MAX_SAMPLES = 4096;
const MAX_TASKS = 4096;

async function bounded<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Diagnostic query timed out')), 1000);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

/** Owns optional, bounded diagnostics for one real page, independently of capture routing. */
export class BrowserTelemetryCollector {
  readonly result: BrowserTelemetry = {
    schemaVersion: 1, collector: 'cdp-performance-v1', startedAtEpochMs: Date.now(), durationMs: 0,
    intervalMs: INTERVAL_MS, scope: 'page-main-thread', status: 'unsupported', cpuStatus: 'unsupported',
    mainThreadStatus: 'unsupported', bandwidthStatus: 'unsupported', longTasksStatus: 'unsupported',
    clockUncertaintyMs: 0, dropped: 0, samples: [], longTasks: [],
  };
  private wall?: CDPSession;
  private cpu?: CDPSession;
  private page?: Page;
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private previous?: { epoch: number; task?: number; cpu?: number };
  private received = 0;
  private stopped = false;
  private stopping?: Promise<BrowserTelemetry>;
  private drain = `__cbt_drain_${crypto.randomUUID().replaceAll('-', '')}`;

  /** Installs observation before navigation; unsupported backends retain explicit outcomes. */
  async start(context: BrowserContext, page: Page): Promise<void> {
    this.page = page;
    const binding = `__cbt_tasks_${crypto.randomUUID().replaceAll('-', '')}`;
    await context.exposeBinding(binding, (source, payload: unknown) => {
      if (source.page !== page || source.frame !== page.mainFrame() || !payload || typeof payload !== 'object') return;
      const data = payload as { supported?: unknown; entries?: unknown };
      if (data.supported === true) this.result.longTasksStatus = 'ready';
      if (!Array.isArray(data.entries) || data.entries.length > 64 || this.stopped) return;
      for (const entry of data.entries) {
        if (!entry || typeof entry !== 'object') continue;
        const { epoch, duration } = entry as { epoch?: unknown; duration?: unknown };
        if (typeof epoch !== 'number' || !Number.isFinite(epoch) || typeof duration !== 'number' || !Number.isFinite(duration)
          || duration < 50 || duration > 300000 || epoch < this.result.startedAtEpochMs - 1000 || epoch > Date.now() + 1000) continue;
        if (this.result.longTasks.length >= MAX_TASKS) { this.result.dropped++; continue; }
        this.result.longTasks.push({ ms: Math.max(0, epoch - this.result.startedAtEpochMs), durationMs: duration });
      }
    });
    await context.addInitScript(({ binding, drain }) => {
      if (window.top !== window) return;
      const send = (globalThis as unknown as Record<string, (payload: unknown) => Promise<void>>)[binding];
      const supported = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes.includes('longtask');
      void send({ supported, entries: [] }).catch(() => undefined);
      if (!supported) return;
      const report = (entries: PerformanceEntry[]) => Promise.all(Array.from({ length: Math.ceil(entries.length / 64) }, (_, index) =>
        send({ entries: entries.slice(index * 64, index * 64 + 64).map(entry => ({ epoch: performance.timeOrigin + entry.startTime, duration: entry.duration })) }).catch(() => undefined)));
      const observer = new PerformanceObserver(list => { void report(list.getEntries()); });
      observer.observe({ type: 'longtask', buffered: true });
      Object.defineProperty(window, drain, { value: () => report(observer.takeRecords()) });
    }, { binding, drain: this.drain });
    try {
      this.wall = await bounded(context.newCDPSession(page));
      await bounded(this.wall.send('Performance.enable', { timeDomain: 'timeTicks' }));
      await bounded(this.wall.send('Network.enable'));
      this.wall.on('Network.dataReceived', event => {
        if (Number.isFinite(event.encodedDataLength) && event.encodedDataLength >= 0) this.received += event.encodedDataLength;
      });
      this.result.bandwidthStatus = 'ready';
      this.result.status = 'ready';
    } catch { this.result.reason = 'CDP target counters are unavailable for this engine; supported page observations remain available.'; }
    if (this.wall) {
      try {
        this.cpu = await bounded(context.newCDPSession(page));
        await bounded(this.cpu.send('Performance.enable', { timeDomain: 'threadTicks' }));
      } catch { this.cpu = undefined; }
      await this.sample();
      this.timer = setInterval(() => { if (!this.pending && !this.stopped) this.pending = this.sample().finally(() => { this.pending = undefined; }); }, INTERVAL_MS);
      this.timer.unref();
    }
  }

  private async sample(): Promise<void> {
    if (!this.wall || this.result.samples.length >= MAX_SAMPLES) { this.result.dropped++; return; }
    const before = Date.now();
    try {
      const wall = await bounded(this.wall.send('Performance.getMetrics'));
      const cpu = this.cpu ? await bounded(this.cpu.send('Performance.getMetrics')).catch(() => null) : null;
      const epoch = (before + Date.now()) / 2;
      this.result.clockUncertaintyMs = Math.max(this.result.clockUncertaintyMs, (Date.now() - before) / 2);
      const task = wall.metrics.find(metric => metric.name === 'TaskDuration')?.value;
      const cpuTask = cpu?.metrics.find(metric => metric.name === 'TaskDuration')?.value;
      if (task !== undefined) this.result.mainThreadStatus = 'ready';
      if (cpuTask !== undefined) this.result.cpuStatus = 'ready';
      const previous = this.previous;
      this.previous = { epoch, task, cpu: cpuTask };
      if (!previous) { this.received = 0; return; }
      const durationMs = epoch - previous.epoch;
      if (durationMs <= 0) return;
      const delta = (current: number | undefined, old: number | undefined) => current !== undefined && old !== undefined && current >= old ? (current - old) * 1000 : null;
      const mainThreadMs = delta(task, previous.task);
      const cpuMs = delta(cpuTask, previous.cpu);
      const cpuPercent = cpuMs !== null && cpuMs <= durationMs * 1.1 ? Math.min(100, 100 * cpuMs / durationMs) : null;
      this.result.samples.push({ ms: epoch - this.result.startedAtEpochMs, durationMs, cpuPercent,
        mainThreadMs, receivedBytes: this.received });
      this.received = 0;
    } catch { this.result.status = 'partial'; }
  }

  /** Flushes observed entries once, then releases all diagnostic sessions before browser shutdown. */
  stop(): Promise<BrowserTelemetry> { return this.stopping ??= this.finish(); }

  private async finish(): Promise<BrowserTelemetry> {
    if (this.stopped) return this.result;
    if (this.timer) clearInterval(this.timer);
    if (this.pending) await bounded(this.pending).catch(() => undefined);
    await this.sample();
    if (this.page && !this.page.isClosed()) {
      await bounded(this.page.evaluate(name => {
        const drain = (globalThis as unknown as Record<string, (() => Promise<unknown>) | undefined>)[name];
        return drain?.();
      }, this.drain)).catch(() => { this.result.status = 'partial'; });
    }
    this.stopped = true;
    if (this.result.status === 'unsupported' && this.result.longTasksStatus === 'ready') this.result.status = 'partial';
    if (this.result.dropped) this.result.status = 'partial';
    this.result.durationMs = Math.max(0, Date.now() - this.result.startedAtEpochMs);
    this.result.longTasks.sort((a, b) => a.ms - b.ms);
    for (const session of [this.wall, this.cpu]) if (session) await bounded(session.detach()).catch(() => undefined);
    return this.result;
  }
}
