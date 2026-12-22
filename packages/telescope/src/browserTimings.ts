import crypto from 'node:crypto';
import type { BrowserContext, Page } from 'playwright';
import {
  TIMING_NUMBERS,
  TIMING_TYPES,
  readBrowserTimings,
} from './captureObservations.js';
import type {
  BrowserTimings,
  BrowserTimingOptions,
  BrowserTimingDocument,
} from './types.js';

interface InstrumentationOptions {
  binding: string;
  control: string;
  options: BrowserTimingOptions;
  numbers: readonly string[];
}
/** Runs in each main document; no flags, target annotations, child frames or worker globals are modified. */
function installTimingObservers({
  binding,
  control,
  options,
  numbers,
}: InstrumentationOptions): void {
  if (window.top !== window || Object.hasOwn(window, control)) return;
  const documentKey = `${performance.timeOrigin}-${Math.random().toString(36).slice(2)}`;
  const send = (
    globalThis as unknown as Record<string, (data: unknown) => Promise<void>>
  )[binding];
  const observers: PerformanceObserver[] = [];
  const elements = new WeakMap<Element, string>();
  let elementCount = 0;
  const supported =
    typeof PerformanceObserver === 'function'
      ? PerformanceObserver.supportedEntryTypes
      : [];
  const enabled: string[] = [],
    failed: string[] = [];
  const initialVisibility =
    document.visibilityState === 'hidden' ? 'hidden' : 'visible';
  let activation = 0,
    retained = 0,
    bytes = 0,
    dropped = 0,
    browserDropped = 0,
    pending = 0,
    stopped = false;
  let latest: Promise<unknown> = Promise.resolve();
  const finite = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const small = (v: unknown, max = 80) =>
    typeof v === 'string'
      ? // eslint-disable-next-line no-control-regex -- Captured labels exclude control characters.
        v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max)
      : '';
  const serialize = (entry: PerformanceEntry) => {
    const raw = entry as unknown as Record<string, unknown>;
    const values: Record<string, number> = {};
    for (const key of numbers)
      if (finite(raw[key])) values[key] = raw[key] as number;
    const sources = Array.isArray(raw.sources) ? raw.sources : [];
    const target =
      raw.element ??
      raw.target ??
      (sources[0] as { node?: unknown } | undefined)?.node;
    if (Array.isArray(raw.sources)) values.sourceCount = raw.sources.length;
    if (Array.isArray(raw.scripts)) values.scriptCount = raw.scripts.length;
    if (typeof raw.hadRecentInput === 'boolean')
      values.hadRecentInput = Number(raw.hadRecentInput);
    if (target instanceof Element && !elements.has(target))
      elements.set(target, `e${++elementCount}`);
    let initial: unknown;
    if (typeof raw.getLargestInteractionContentfulPaint === 'function') {
      try {
        initial = (
          raw.getLargestInteractionContentfulPaint as () => unknown
        ).call(entry);
      } catch {
        /* optional browser method */
      }
    }
    if (initial && typeof initial === 'object') {
      const paint = initial as Record<string, unknown>;
      if (finite(paint.startTime)) values.initialPaintStart = paint.startTime;
      if (finite(paint.duration)) values.initialPaintDuration = paint.duration;
      for (const [source, key] of [
        ['renderTime', 'initialPaintRenderTime'],
        ['loadTime', 'initialPaintLoadTime'],
        ['size', 'initialPaintSize'],
        ['paintTime', 'initialPaintPaintTime'],
        ['presentationTime', 'initialPaintPresentationTime'],
      ])
        if (finite(paint[source])) values[key] = paint[source] as number;
    }
    const scripts = Array.isArray(raw.scripts)
      ? raw.scripts
          .filter((item: Record<string, unknown>) => finite(item.duration))
          .slice(0, 4)
          .map((item: Record<string, unknown>) => {
            let origin = '';
            try {
              const url = new URL(String(item.sourceURL));
              if (['http:', 'https:'].includes(url.protocol))
                origin = url.origin.slice(0, 256);
            } catch {
              /* no URL attribution */
            }
            return {
              origin,
              duration: item.duration as number,
              ...(finite(item.forcedStyleAndLayoutDuration)
                ? {
                    forcedStyleAndLayoutDuration:
                      item.forcedStyleAndLayoutDuration,
                  }
                : {}),
            };
          })
      : undefined;
    return {
      entryType: entry.entryType,
      name: [
        'resource',
        'navigation',
        'soft-navigation',
        'interaction-contentful-paint',
      ].includes(entry.entryType)
        ? entry.entryType
        : small(entry.name),
      startTime: entry.startTime,
      duration: entry.duration,
      activation,
      values,
      ...((typeof raw.navigationId === 'string' ||
        typeof raw.navigationId === 'number') &&
      /^[a-zA-Z0-9-]{1,96}$/.test(String(raw.navigationId))
        ? { navigationId: String(raw.navigationId) }
        : {}),
      ...(target instanceof Element
        ? {
            target: {
              id: elements.get(target),
              tag: target.tagName.toLowerCase().slice(0, 48),
              ...(target.hasAttribute('elementtiming')
                ? { identifier: small(target.getAttribute('elementtiming')) }
                : {}),
            },
          }
        : {}),
      ...(scripts ? { scripts } : {}),
    };
  };
  function report(entries: unknown[] = [], priority = false): Promise<unknown> {
    if (stopped && !priority) return latest;
    if (pending >= 16 && !priority) {
      dropped += entries.length;
      return latest;
    }
    const packet = {
      documentKey,
      protocol: location.protocol,
      timeOrigin: performance.timeOrigin,
      initialVisibility,
      supported,
      enabled,
      failed,
      interactionCount:
        (performance as Performance & { interactionCount?: number })
          .interactionCount ?? null,
      endTime: performance.now(),
      dropped,
      browserDropped,
      sentEpoch: performance.timeOrigin + performance.now(),
      entries,
    };
    pending++;
    latest = send(packet)
      .catch(() => undefined)
      .finally(() => {
        pending--;
      });
    return latest;
  }
  function consume(entries: PerformanceEntry[]) {
    if (stopped) return;
    const admitted: unknown[] = [];
    for (const entry of entries.slice(0, 64)) {
      if (retained >= 2000 || bytes >= 640 * 1024) {
        dropped++;
        continue;
      }
      const value = serialize(entry),
        size = JSON.stringify(value).length;
      if (size > 4096 || bytes + size > 640 * 1024) {
        dropped++;
        continue;
      }
      admitted.push(value);
      bytes += size;
      retained++;
      if (admitted.length === 16) {
        void report(admitted.splice(0));
      }
    }
    dropped += Math.max(0, entries.length - 64);
    if (admitted.length) void report(admitted);
  }
  const wanted: [string, boolean][] = [
    ['paint', true],
    ['largest-contentful-paint', true],
    ['layout-shift', true],
    ['element', options.element !== false],
    ['event', options.event !== false],
    ['first-input', options.event !== false],
    ['longtask', options.longtask !== false],
    ['long-animation-frame', options.longAnimationFrame !== false],
    ['soft-navigation', options.softNavigation !== false],
    ['interaction-contentful-paint', options.softNavigation !== false],
    ['navigation', options.navigation !== false],
    ['resource', options.resource !== false],
  ];
  for (const [type, requested] of wanted) {
    if (!requested || !supported.includes(type)) continue;
    try {
      const observer = new PerformanceObserver(
        (list, _observer, quality?: { droppedEntriesCount?: number }) => {
          if (finite(quality?.droppedEntriesCount))
            browserDropped += quality!.droppedEntriesCount!;
          consume(list.getEntries());
        },
      );
      observer.observe({
        type,
        buffered: true,
        ...(type === 'event'
          ? { durationThreshold: options.eventDurationThreshold ?? 16 }
          : {}),
      });
      observers.push(observer);
      enabled.push(type);
    } catch {
      failed.push(type);
    }
  }
  const lifecycle = (name: string, persisted = false) => {
    if (options.lifecycle === false || stopped) return;
    if (name === 'pageshow' && persisted) activation++;
    void report(
      [
        {
          entryType: 'lifecycle',
          name,
          startTime: performance.now(),
          duration: 0,
          activation,
          values: { persisted: persisted ? 1 : 0 },
        },
      ],
      true,
    );
  };
  const visibility = () =>
    lifecycle(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  const show = (event: PageTransitionEvent) =>
    lifecycle('pageshow', event.persisted);
  const hide = (event: PageTransitionEvent) => {
    lifecycle('pagehide', event.persisted);
    for (const observer of observers) consume(observer.takeRecords());
    void report([], true);
  };
  const activate = () => lifecycle('prerender-activation');
  if (options.lifecycle !== false) {
    enabled.push('lifecycle');
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow', show);
    window.addEventListener('pagehide', hide);
    document.addEventListener('prerenderingchange', activate);
  }
  const timer = window.setInterval(() => {
    void report();
  }, 500);
  Object.defineProperty(window, control, {
    value: async (finish: boolean, annotation?: string) => {
      if (annotation)
        await report(
          [
            {
              entryType: 'lifecycle',
              name: annotation,
              startTime: performance.now(),
              duration: 0,
              activation,
              values: {},
            },
          ],
          true,
        );
      for (const observer of observers) consume(observer.takeRecords());
      const operation = report([], true);
      if (finish) {
        stopped = true;
        clearInterval(timer);
        observers.forEach(observer => observer.disconnect());
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pageshow', show);
        window.removeEventListener('pagehide', hide);
        document.removeEventListener('prerenderingchange', activate);
      }
      await operation;
      return { documentKey, epoch: performance.timeOrigin + performance.now() };
    },
  });
  void report();
}

/** One bounded collector owns every primary-document observer across ordinary and journey captures. */
export class BrowserTimingCollector {
  readonly result: BrowserTimings;
  private page?: Page;
  private keys = new Map<string, string>();
  private stopped = false;
  private stopping?: Promise<BrowserTimings>;
  private retainedBytes = 0;
  private control = `__cbt_timing_${crypto.randomUUID().replaceAll('-', '')}`;
  constructor(options: BrowserTimingOptions) {
    this.result = {
      schemaVersion: 1,
      collector: 'performance-observer-v1',
      scope: 'main-document',
      status: 'unavailable',
      startedAtEpochMs: Date.now(),
      options,
      documents: [],
      entries: [],
      summaries: [],
      dropped: 0,
    };
  }
  /** Install before navigation; document-local times and lifecycle identities are streamed unchanged. */
  async start(context: BrowserContext, page: Page): Promise<void> {
    this.page = page;
    const binding = `__cbt_timing_send_${crypto.randomUUID().replaceAll('-', '')}`;
    await context.exposeBinding(binding, (source, payload: unknown) => {
      if (
        this.stopped ||
        source.page !== page ||
        source.frame !== page.mainFrame() ||
        !payload ||
        typeof payload !== 'object'
      )
        return;
      const packet = payload as Record<string, unknown>;
      if (
        !['http:', 'https:'].includes(String(packet.protocol)) ||
        typeof packet.documentKey !== 'string' ||
        packet.documentKey.length > 100 ||
        !Array.isArray(packet.entries) ||
        packet.entries.length > 16
      )
        return;
      let id = this.keys.get(packet.documentKey);
      if (!id) {
        if (this.keys.size >= 64) {
          this.result.dropped++;
          return;
        }
        id = `d${this.keys.size + 1}`;
        this.keys.set(packet.documentKey, id);
      }
      const existing = this.result.documents.find(doc => doc.id === id);
      const doc = {
        id,
        timeOrigin: packet.timeOrigin,
        initialVisibility: packet.initialVisibility,
        late: false,
        supported: Array.isArray(packet.supported)
          ? packet.supported.filter(type =>
              (TIMING_TYPES as readonly unknown[]).includes(type),
            )
          : [],
        enabled: packet.enabled,
        failed: packet.failed,
        interactionCount: packet.interactionCount,
        endTime: packet.endTime,
        dropped: packet.dropped,
        browserDropped: packet.browserDropped,
        clockMapping: existing?.clockMapping ?? 'epoch-only',
        clockOffsetMs: existing?.clockOffsetMs ?? 0,
        clockUncertaintyMs:
          existing?.clockMapping === 'bracketed'
            ? existing.clockUncertaintyMs
            : Math.max(
                existing?.clockUncertaintyMs ?? 0,
                typeof packet.sentEpoch === 'number'
                  ? Math.abs(Date.now() - packet.sentEpoch) + 1
                  : 0,
              ),
      };
      const available = Math.max(0, 2000 - this.result.entries.length);
      const incoming = packet.entries
        .slice(0, available)
        .map((entry: Record<string, unknown>, index: number) => ({
          ...entry,
          id: this.result.entries.length + index + 1,
          documentId: id,
        }));
      const checked = readBrowserTimings({
        ...this.result,
        documents: [doc],
        entries: incoming,
        summaries: [],
      });
      if (!checked) {
        this.result.dropped += packet.entries.length || 1;
        return;
      }
      if (existing) Object.assign(existing, checked.documents[0]);
      else this.result.documents.push(checked.documents[0]);
      for (const entry of checked.entries) {
        const bytes = Buffer.byteLength(JSON.stringify(entry));
        if (this.retainedBytes + bytes > 640 * 1024) {
          this.result.dropped++;
          continue;
        }
        this.retainedBytes += bytes;
        this.result.entries.push(entry);
      }
      this.result.dropped += Math.max(
        0,
        packet.entries.length - incoming.length,
      );
      this.result.status = 'ready';
    });
    await context.addInitScript(installTimingObservers, {
      binding,
      control: this.control,
      options: this.result.options,
      numbers: TIMING_NUMBERS,
    });
  }
  /** Flush the selected document without changing timestamps, scopes or the measured action. */
  async flush(finish = false, annotation?: string): Promise<void> {
    if (!this.page || this.page.isClosed()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const before = Date.now();
    try {
      const clock = await Promise.race([
        this.page.evaluate(
          ({ name, finish, annotation }) =>
            (
              globalThis as unknown as Record<
                string,
                (
                  finish: boolean,
                  annotation?: string,
                ) => Promise<{ documentKey: string; epoch: number }>
              >
            )[name]?.(finish, annotation),
          { name: this.control, finish, annotation },
        ),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Timing flush timed out')),
            1000,
          );
        }),
      ]);
      const after = Date.now();
      const doc = clock
        ? this.result.documents.find(
            item => item.id === this.keys.get(clock.documentKey),
          )
        : undefined;
      if (doc && clock && Number.isFinite(clock.epoch)) {
        const uncertainty = (after - before) / 2 + 1;
        const offset = (before + after) / 2 - clock.epoch;
        if (
          Math.abs(offset) <= 60000 &&
          (doc.clockMapping !== 'bracketed' ||
            uncertainty < doc.clockUncertaintyMs)
        ) {
          doc.clockMapping = 'bracketed';
          doc.clockOffsetMs = offset;
          doc.clockUncertaintyMs = uncertainty;
        }
      }
    } catch {
      this.result.status = 'partial';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  /** Stop once before browser shutdown, deriving only appropriately qualified lab observations. */
  stop(): Promise<BrowserTimings> {
    return (this.stopping ??= this.finish());
  }
  private async finish(): Promise<BrowserTimings> {
    await this.flush(true);
    this.stopped = true;
    // A lifecycle restore belongs to a distinct activation, even when its document/time origin is reused.
    for (const doc of this.result.documents) {
      const activations = this.result.entries
        .filter(
          entry =>
            entry.documentId === doc.id &&
            entry.entryType === 'lifecycle' &&
            entry.name === 'pageshow' &&
            entry.values.persisted === 1,
        )
        .sort((a, b) => a.startTime - b.startTime);
      for (const entry of this.result.entries.filter(
        entry => entry.documentId === doc.id,
      ))
        entry.activation = activations.filter(
          start => entry.startTime >= start.startTime,
        ).length;
    }
    const checked = readBrowserTimings(this.result);
    if (checked) Object.assign(this.result, checked);
    else {
      this.result.entries = [];
      this.result.summaries = [];
      this.result.status = 'partial';
      this.result.dropped++;
    }
    if (
      this.result.dropped ||
      this.result.documents.some(
        (doc: BrowserTimingDocument) =>
          doc.dropped || doc.browserDropped || doc.failed.length,
      )
    )
      this.result.status = 'partial';
    return this.result;
  }
}
