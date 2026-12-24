import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { performance as runnerPerformance } from 'node:perf_hooks';
import type { BrowserContext, CDPSession, Frame, Page } from 'playwright';
import { getPackageVersion } from './packageVersion.js';
import type {
  BrowserConfigOptions,
  BrowserTelemetry,
  BrowserTelemetryBoundary,
  BrowserTelemetrySample,
  LaunchOptions,
} from './types.js';

const INTERVAL_MS = 250;
const MAX_SAMPLES = 2048;
const MAX_TASKS = 4096;
const MAX_SEGMENTS = 64;
const MAX_BOUNDARIES = 256;
const MAX_BYTES = 1024 * 1024;
const require = createRequire(import.meta.url);
const finite = (value: unknown, max = 1e12): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= max;
const text = (value: unknown, length: number) => {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex -- Strip controls from private page-reported identity.
  return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, length);
};

async function bounded<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Diagnostic query timed out')),
          1000,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** This initializer has no closure dependencies and is installed before document code. */
function installTelemetry({
  binding,
  drain,
}: {
  binding: string;
  drain: string;
}): void {
  if (window.top !== window) return;
  const send = (
    globalThis as unknown as Record<string, (payload: unknown) => Promise<void>>
  )[binding];
  const origin = performance.timeOrigin;
  const supported =
    typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes.includes('longtask');
  void send({ kind: 'document', origin, supported }).catch(() => undefined);
  let dropped = 0;
  const pending = new Set<Promise<void>>();
  const report = async (entries: PerformanceEntry[]) => {
    // A busy document cannot create an unbounded queue of binding calls.
    const accepted = entries.slice(0, 256);
    dropped += entries.length - accepted.length;
    if (!accepted.length && dropped) {
      await send({ kind: 'tasks', origin, dropped, entries: [] }).catch(
        () => undefined,
      );
      dropped = 0;
    }
    for (let index = 0; index < accepted.length; index += 64) {
      await send({
        kind: 'tasks',
        origin,
        dropped,
        entries: accepted
          .slice(index, index + 64)
          .map(entry => ({ start: entry.startTime, duration: entry.duration })),
      }).catch(() => undefined);
      dropped = 0;
    }
  };
  if (!supported) return;
  const observer = new PerformanceObserver(list => {
    const entries = list.getEntries();
    if (pending.size >= 4) {
      dropped += entries.length;
      return;
    }
    const work = report(entries).finally(() => {
      pending.delete(work);
    });
    pending.add(work);
  });
  observer.observe({ type: 'longtask', buffered: true });
  Object.defineProperty(window, drain, {
    value: async () => {
      const records = observer.takeRecords();
      observer.disconnect();
      await Promise.allSettled([...pending]);
      await report(records);
    },
  });
}

/** Optional page-target diagnostics with explicit discontinuities, bounded provenance and query overhead. */
export class BrowserTelemetryCollector {
  readonly result: BrowserTelemetry = {
    schemaVersion: 2,
    collector: 'browser-runtime-v2',
    startedAtEpochMs: Date.now(),
    durationMs: 0,
    intervalMs: INTERVAL_MS,
    scope: 'page-main-thread',
    status: 'unsupported',
    cpuStatus: 'unsupported',
    mainThreadStatus: 'unsupported',
    bandwidthStatus: 'unsupported',
    longTasksStatus: 'unsupported',
    counterStatus: 'unsupported',
    clockUncertaintyMs: 0,
    dropped: 0,
    samples: [],
    longTasks: [],
    segments: [],
    boundaries: [],
    overhead: {
      source: 'runner-monotonic-wall-clock',
      queries: 0,
      queryTotalMs: 0,
      queryMaxMs: 0,
      missedTicks: 0,
      queryFailures: 0,
      popupCount: 0,
      perturbation: 'not-subtracted',
    },
  };
  private wall?: CDPSession;
  private cpu?: CDPSession;
  private page?: Page;
  private context?: BrowserContext;
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  private previous?: {
    ms: number;
    segment: number | null;
    task?: number;
    cpu?: number;
    script?: number;
    layout?: number;
    style?: number;
  };
  private received = 0;
  private stopped = false;
  private stopping?: Promise<BrowserTelemetry>;
  private started = runnerPerformance.now();
  private documentCount = 0;
  private mappings = new Map<
    number,
    { id: number; offset: number; uncertainty: number }
  >();
  private gap: BrowserTelemetrySample['gap'] = 'navigation';
  private documentWork = new Set<Promise<void>>();
  private drain = `__cbt_drain_${crypto.randomUUID().replaceAll('-', '')}`;
  private onNavigation = (frame: Frame) => {
    if (frame !== this.page?.mainFrame() || this.stopped) return;
    this.segment('navigation');
    if (!this.current()) return;
    if (this.documentWork.size >= 2) {
      this.result.dropped++;
      return;
    }
    const work = bounded(frame.evaluate(() => performance.timeOrigin))
      .then(origin => this.mapDocument(origin))
      .catch(() => undefined)
      .finally(() => {
        this.documentWork.delete(work);
      });
    this.documentWork.add(work);
  };
  private onPage = (page: Page) => {
    if (page !== this.page && !this.stopped) this.result.overhead!.popupCount++;
  };
  private now(): number {
    return runnerPerformance.now() - this.started;
  }
  private current() {
    const last = this.result.segments!.at(-1);
    return last?.endMs === null ? last : undefined;
  }
  private segment(reason: 'initial' | 'navigation' | 'counter-reset') {
    const ms = this.now();
    const old = this.current();
    if (old) old.endMs = ms;
    this.previous = undefined;
    this.received = 0;
    this.gap = reason === 'counter-reset' ? 'counter-reset' : 'navigation';
    if (this.result.segments!.length >= MAX_SEGMENTS) {
      this.result.dropped++;
      this.result.status = 'partial';
      return;
    }
    this.result.segments!.push({
      id: this.result.segments!.length + 1,
      document: null,
      startMs: ms,
      endMs: null,
      reason,
      documentTimeOriginEpochMs: null,
      clockOffsetMs: null,
      clockUncertaintyMs: null,
    });
  }

  /** Installs page observations and attempts only the selected engine's public protocol. */
  async start(
    context: BrowserContext,
    page: Page,
    options: LaunchOptions = { url: '' },
    config?: BrowserConfigOptions,
  ): Promise<void> {
    this.page = page;
    this.context = context;
    const browser = context.browser();
    const engine = browser?.browserType().name() ?? config?.engine;
    const viewport = config?.viewport ??
      page.viewportSize() ?? { width: 0, height: 0 };
    this.result.provenance = {
      requestedBrowser: options.browser ?? 'chrome',
      engine:
        engine === 'chromium' || engine === 'firefox' || engine === 'webkit'
          ? engine
          : 'unknown',
      channel: config?.channel ?? 'bundled',
      browserVersion: browser?.version() ?? null,
      agentVersion: getPackageVersion(),
      playwrightVersion: (
        require('playwright/package.json') as { version: string }
      ).version,
      identitySource: browser ? 'playwright-browser' : 'runner-config',
      userAgentSource: options.userAgent
        ? 'explicit'
        : options.agentExtra
          ? 'append'
          : config?.userAgent
            ? 'device'
            : 'browser-default',
      headless: config?.headless ?? options.headless ?? false,
      viewport,
      deviceScaleFactor: config?.deviceScaleFactor ?? 1,
      isMobile: config?.isMobile ?? false,
      hasTouch: config?.hasTouch ?? false,
      javaScriptEnabled: config?.javaScriptEnabled !== false,
      requestedCpuSlowdown: options.cpuThrottle ?? 1,
      requestedConnection: options.connectionType || null,
      counterSource: 'unsupported',
      counterScope: 'page-target',
      pageSource: 'page-reported',
      subframes: 'not-separated',
      workers: 'not-collected',
      popups: 'not-collected',
      host: {
        source: 'runner-process',
        platform: process.platform,
        architecture: process.arch,
        nodeVersion: process.version,
        container: 'unknown',
      },
    };
    this.segment('initial');
    page.on('framenavigated', this.onNavigation);
    context.on('page', this.onPage);
    const binding = `__cbt_tasks_${crypto.randomUUID().replaceAll('-', '')}`;
    await context.exposeBinding(binding, (source, payload: unknown) => {
      if (
        this.stopped ||
        source.page !== page ||
        source.frame !== page.mainFrame() ||
        !payload ||
        typeof payload !== 'object'
      )
        return;
      const data = payload as {
        kind?: unknown;
        origin?: unknown;
        supported?: unknown;
        entries?: unknown;
        dropped?: unknown;
      };
      if (!finite(data.origin, 1e13)) return;
      if (data.kind === 'document') {
        if (data.supported === true) this.result.longTasksStatus = 'ready';
        if (this.mappings.has(data.origin)) return;
        if (this.documentWork.size >= 2) {
          this.result.dropped++;
          return;
        }
        const work = this.mapDocument(data.origin).finally(() => {
          this.documentWork.delete(work);
        });
        this.documentWork.add(work);
        return;
      }
      if (
        data.kind !== 'tasks' ||
        !Array.isArray(data.entries) ||
        data.entries.length > 64
      )
        return;
      if (finite(data.dropped, 1e6)) this.result.dropped += data.dropped;
      const mapping = this.mappings.get(data.origin);
      for (const entry of data.entries) {
        if (!entry || typeof entry !== 'object') continue;
        const { start, duration } = entry as {
          start?: unknown;
          duration?: unknown;
        };
        if (
          !finite(start, 3_600_000) ||
          !finite(duration, 300000) ||
          duration < 50
        )
          continue;
        if (!mapping || this.result.longTasks.length >= MAX_TASKS) {
          this.result.dropped++;
          continue;
        }
        const ms =
          data.origin + start + mapping.offset - this.result.startedAtEpochMs;
        if (
          ms < -mapping.uncertainty ||
          ms > this.now() + mapping.uncertainty + 1000
        ) {
          this.result.dropped++;
          continue;
        }
        // Use the document mapping, never whichever step happened to receive the callback.
        const segment = this.result.segments!.find(
          value =>
            value.document === mapping.id &&
            value.startMs <= ms &&
            (value.endMs === null || ms <= value.endMs),
        );
        this.result.longTasks.push({
          ms: Math.max(0, ms),
          durationMs: duration,
          segment: segment?.id ?? null,
        });
      }
    });
    await context.addInitScript(installTelemetry, {
      binding,
      drain: this.drain,
    });
    await bounded(
      page.evaluate(installTelemetry, { binding, drain: this.drain }),
    ).catch(() => undefined);
    if (engine === 'chromium') {
      try {
        this.wall = await bounded(context.newCDPSession(page));
        await bounded(
          this.wall.send('Performance.enable', { timeDomain: 'timeTicks' }),
        );
        await bounded(this.wall.send('Network.enable'));
        this.wall.on('Network.dataReceived', event => {
          if (!this.stopped && finite(event.encodedDataLength))
            this.received += event.encodedDataLength;
        });
        this.result.bandwidthStatus = 'ready';
        this.result.status = 'ready';
        this.result.provenance.counterSource = 'cdp-performance-and-memory';
        try {
          this.cpu = await bounded(context.newCDPSession(page));
          await bounded(
            this.cpu.send('Performance.enable', { timeDomain: 'threadTicks' }),
          );
        } catch {
          if (this.cpu) await this.cpu.detach().catch(() => undefined);
          this.cpu = undefined;
        }
      } catch {
        this.result.status = 'partial';
      }
    }
    if (!this.wall)
      this.result.reason =
        'Native page-target counters are unsupported; available page metadata and observations are retained.';
    await this.sampleOnce();
    if (this.wall) {
      this.timer = setInterval(() => {
        if (this.pending) this.result.overhead!.missedTicks++;
        else if (!this.stopped) void this.sampleOnce();
      }, INTERVAL_MS);
      this.timer.unref();
    }
  }

  private async mapDocument(origin: number): Promise<void> {
    if (
      !this.page ||
      !this.current() ||
      (this.documentCount >= MAX_SEGMENTS && !this.mappings.has(origin))
    ) {
      this.result.dropped++;
      return;
    }
    const before = this.now();
    const initialSegment = this.current()?.id;
    try {
      const observed = await bounded(
        this.page.evaluate(() => ({
          origin: performance.timeOrigin,
          now: Date.now(),
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          hardwareConcurrency: navigator.hardwareConcurrency,
          deviceMemory: (navigator as Navigator & { deviceMemory?: number })
            .deviceMemory,
        })),
      );
      const after = this.now();
      if (
        this.stopped ||
        observed.origin !== origin ||
        !finite(observed.now, 1e13)
      )
        return;
      const mapping = {
        id: this.mappings.get(origin)?.id ?? ++this.documentCount,
        offset:
          this.result.startedAtEpochMs + (before + after) / 2 - observed.now,
        uncertainty: (after - before) / 2 + 1,
      };
      this.mappings.set(origin, mapping);
      const segment = this.current();
      if (segment?.id !== initialSegment) return;
      if (segment)
        Object.assign(segment, {
          document: mapping.id,
          documentTimeOriginEpochMs: origin,
          clockOffsetMs: mapping.offset,
          clockUncertaintyMs: mapping.uncertainty,
        });
      this.result.clockUncertaintyMs = Math.max(
        this.result.clockUncertaintyMs,
        mapping.uncertainty,
      );
      this.result.provenance!.page = {
        userAgent: text(observed.userAgent, 512),
        platform: text(observed.platform, 80),
        hardwareConcurrency: finite(observed.hardwareConcurrency, 4096)
          ? observed.hardwareConcurrency
          : null,
        deviceMemoryGiB: finite(observed.deviceMemory, 4096)
          ? observed.deviceMemory
          : null,
      };
    } catch {
      this.result.dropped++;
    }
  }

  private sampleOnce(): Promise<void> {
    if (this.pending) return this.pending;
    this.pending = this.sample().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  private async sample(): Promise<void> {
    if (this.stopped || !this.wall) return;
    if (this.result.samples.length >= MAX_SAMPLES) {
      this.result.dropped++;
      return;
    }
    const before = this.now();
    const initialSegment = this.current()?.id ?? null;
    this.result.overhead!.queries++;
    try {
      const [wall, cpu, dom] = await Promise.all([
        bounded(this.wall.send('Performance.getMetrics')),
        this.cpu
          ? bounded(this.cpu.send('Performance.getMetrics')).catch(() => {
              this.result.overhead!.queryFailures++;
              this.result.status = 'partial';
              return null;
            })
          : null,
        bounded(this.wall.send('Memory.getDOMCounters')).catch(() => {
          this.result.overhead!.queryFailures++;
          this.result.status = 'partial';
          return null;
        }),
      ]);
      if (this.stopped) return;
      const after = this.now();
      const ms = (before + after) / 2;
      const queryDurationMs = after - before;
      const values = new Map(
        wall.metrics
          .filter(metric => finite(metric.value))
          .map(metric => [metric.name, metric.value]),
      );
      const task = values.get('TaskDuration');
      const cpuTask = cpu?.metrics.find(
        metric => metric.name === 'TaskDuration' && finite(metric.value),
      )?.value;
      const script = values.get('ScriptDuration'),
        layout = values.get('LayoutDuration'),
        style = values.get('RecalcStyleDuration');
      const previous = this.previous;
      const reset =
        previous &&
        (
          [
            ['task', task],
            ['cpu', cpuTask],
            ['script', script],
            ['layout', layout],
            ['style', style],
          ] as const
        ).some(
          ([key, value]) =>
            value !== undefined &&
            previous[key] !== undefined &&
            value < previous[key]!,
        );
      if (reset) this.segment('counter-reset');
      if (task !== undefined) this.result.mainThreadStatus = 'ready';
      if (cpuTask !== undefined) this.result.cpuStatus = 'ready';
      this.result.counterStatus =
        dom &&
        values.has('JSHeapUsedSize') &&
        values.has('JSHeapTotalSize') &&
        script !== undefined &&
        layout !== undefined &&
        style !== undefined
          ? 'ready'
          : 'partial';
      if (this.result.counterStatus === 'partial')
        this.result.status = 'partial';
      this.result.clockUncertaintyMs = Math.max(
        this.result.clockUncertaintyMs,
        queryDurationMs / 2,
      );
      const currentSegment = this.current()?.id ?? null;
      const drift = Math.abs(Date.now() - (this.result.startedAtEpochMs + ms));
      if (drift > 1000)
        this.result.clockUncertaintyMs = Math.max(
          this.result.clockUncertaintyMs,
          drift,
        );
      const gap =
        this.gap ??
        (initialSegment !== currentSegment
          ? 'navigation'
          : queryDurationMs > INTERVAL_MS || drift > 1000
            ? 'clock-uncertain'
            : null);
      const durationMs = previous ? ms - previous.ms : 0;
      const continuous =
        previous &&
        !gap &&
        currentSegment !== null &&
        previous.segment === currentSegment &&
        durationMs > 0;
      const delta = (current: number | undefined, old: number | undefined) =>
        continuous &&
        current !== undefined &&
        old !== undefined &&
        current >= old
          ? (current - old) * 1000
          : null;
      const mainThreadMs = delta(task, previous?.task);
      const cpuMs = delta(cpuTask, previous?.cpu);
      const cpuPercent =
        cpuMs !== null && cpuMs <= durationMs * 1.1
          ? Math.min(100, (100 * cpuMs) / durationMs)
          : null;
      const gauge = (value: unknown, max = 1e12) =>
        finite(value, max) ? value : null;
      this.result.samples.push({
        ms,
        durationMs: Math.max(0, durationMs),
        segment: currentSegment,
        gap,
        cpuPercent,
        mainThreadMs,
        receivedBytes: continuous ? this.received : null,
        scriptMs: delta(script, previous?.script),
        layoutMs: delta(layout, previous?.layout),
        styleMs: delta(style, previous?.style),
        heapUsedBytes: gauge(values.get('JSHeapUsedSize')),
        heapTotalBytes: gauge(values.get('JSHeapTotalSize')),
        documents: gauge(dom?.documents, 1e9),
        nodes: gauge(dom?.nodes, 1e9),
        listeners: gauge(dom?.jsEventListeners, 1e9),
        queryDurationMs,
      });
      this.previous = {
        ms,
        segment: currentSegment,
        task,
        cpu: cpuTask,
        script,
        layout,
        style,
      };
      this.gap = null;
      this.received = 0;
    } catch {
      this.previous = undefined;
      this.received = 0;
      this.gap = 'query-failed';
      this.result.overhead!.queryFailures++;
      this.result.status = 'partial';
      const ms = this.now();
      this.result.samples.push({
        ms,
        durationMs: 0,
        segment: this.current()?.id ?? null,
        gap: 'query-failed',
        cpuPercent: null,
        mainThreadMs: null,
        receivedBytes: null,
        scriptMs: null,
        layoutMs: null,
        styleMs: null,
        heapUsedBytes: null,
        heapTotalBytes: null,
        documents: null,
        nodes: null,
        listeners: null,
        queryDurationMs: ms - before,
      });
    } finally {
      const duration = this.now() - before;
      this.result.overhead!.queryTotalMs += duration;
      this.result.overhead!.queryMaxMs = Math.max(
        this.result.overhead!.queryMaxMs,
        duration,
      );
    }
  }

  /** Records a runner-owned lifecycle/step marker and the nearest completed counter snapshot. */
  async boundary(
    kind: BrowserTelemetryBoundary['kind'],
    step?: string,
  ): Promise<void> {
    if (this.stopped) return;
    const ms = this.now();
    const segment = this.current()?.id ?? null;
    await this.sampleOnce();
    if (this.result.boundaries!.length >= MAX_BOUNDARIES) {
      this.result.dropped++;
      return;
    }
    this.result.boundaries!.push({
      ms,
      kind,
      ...(step && /^\d{4}$/.test(step) ? { step } : {}),
      segment,
      sample:
        this.result.samples.at(-1)?.segment === segment &&
        this.result.samples.length
          ? this.result.samples.length - 1
          : null,
    });
  }

  /** Flushes once and releases all listeners/sessions, including partial and cancelled captures. */
  stop(): Promise<BrowserTelemetry> {
    return (this.stopping ??= this.finish());
  }
  private async finish(): Promise<BrowserTelemetry> {
    if (this.stopped) return this.result;
    if (this.timer) clearInterval(this.timer);
    if (this.pending) await this.pending;
    await this.boundary('capture-end');
    if (this.page && !this.page.isClosed())
      await bounded(
        this.page.evaluate(name => {
          const drain = (
            globalThis as unknown as Record<
              string,
              (() => Promise<unknown>) | undefined
            >
          )[name];
          return drain?.();
        }, this.drain),
      ).catch(() => {
        this.result.status = 'partial';
      });
    await Promise.allSettled([...this.documentWork]);
    this.stopped = true;
    this.page?.off('framenavigated', this.onNavigation);
    this.context?.off('page', this.onPage);
    if (this.current()) this.current()!.endMs = this.now();
    this.result.durationMs = this.now();
    this.result.longTasks.sort((a, b) => a.ms - b.ms);
    if (
      this.result.status === 'unsupported' &&
      (this.result.longTasksStatus === 'ready' || this.result.provenance?.page)
    )
      this.result.status = 'partial';
    if (
      this.result.cpuStatus !== 'ready' ||
      this.result.counterStatus !== 'ready' ||
      this.result.segments!.some(segment => segment.document === null)
    )
      this.result.status = 'partial';
    while (Buffer.byteLength(JSON.stringify(this.result), 'utf8') > MAX_BYTES) {
      if (this.result.samples.length)
        this.result.dropped += this.result.samples.splice(
          -Math.min(256, this.result.samples.length),
        ).length;
      else if (this.result.longTasks.length)
        this.result.dropped += this.result.longTasks.splice(
          -Math.min(256, this.result.longTasks.length),
        ).length;
      else break;
    }
    // Truncation must not leave a boundary referring to a removed sample.
    for (const boundary of this.result.boundaries!)
      if (
        boundary.sample !== null &&
        boundary.sample >= this.result.samples.length
      )
        boundary.sample = null;
    if (
      this.result.dropped ||
      this.result.overhead!.missedTicks ||
      this.result.overhead!.queryFailures
    )
      this.result.status = 'partial';
    for (const session of [this.wall, this.cpu])
      if (session) await bounded(session.detach()).catch(() => undefined);
    return this.result;
  }
}
