import crypto from 'node:crypto';
import type { BrowserContext, Page, Frame, Worker } from 'playwright';
import {
  TIMING_NUMBERS,
  TIMING_TYPES,
  readBrowserTimings,
  timingActivationBoundary,
} from './captureObservations.js';
import type {
  BrowserTimings,
  BrowserTimingOptions,
  BrowserTimingDocument,
  BrowserTimingRecord,
  BrowserTimingElement,
  BrowserTimingRect,
  BrowserTimingPaint,
  BrowserTimingProfile,
  BrowserTimingModule,
} from './types.js';

interface InstrumentationOptions {
  binding: string;
  control: string;
  options: BrowserTimingOptions;
  numbers: readonly string[];
}
/** Installs only selected native observers/modules without enabling browser flags or rewriting response policy. */
function installTimingObservers({
  binding,
  control,
  options,
  numbers,
}: InstrumentationOptions): void {
  if (
    (window.top !== window && !options.childFrames) ||
    Object.hasOwn(window, control)
  )
    return;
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
    deliveryGeneration = 0,
    stopped = false;
  let latest: Promise<unknown> = Promise.resolve();
  const inFlight = new Set<Promise<unknown>>();
  let observerMs = 0,
    callbacks = 0;
  const initialPrerendering =
    (document as Document & { prerendering?: boolean }).prerendering === true ||
    ((
      performance.getEntriesByType('navigation')[0] as
        (PerformanceNavigationTiming & { activationStart?: number }) | undefined
    )?.activationStart ?? 0) > 0;
  const late = document.readyState !== 'loading';
  const finite = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const small = (v: unknown, max = 80) =>
    typeof v === 'string'
      ? // eslint-disable-next-line no-control-regex -- Captured labels exclude control characters.
        v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max)
      : '';
  const resources = new Map<string, string>();
  let resourceBytes = 0;
  const containers = new Map<string, string>();
  const resourceKey = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value || value.length > 8192) return;
    if (!resources.has(value)) {
      if (resources.size >= 2048 || resourceBytes + value.length > 128 * 1024)
        return;
      resourceBytes += value.length;
      resources.set(value, `r${resources.size + 1}`);
    }
    return resources.get(value);
  };
  const resourceOrigin = (value: unknown) => {
    try {
      const url = new URL(String(value));
      return ['http:', 'https:'].includes(url.protocol)
        ? url.origin.slice(0, 256)
        : '';
    } catch {
      return '';
    }
  };
  const element = (value: unknown): BrowserTimingElement | undefined => {
    if (!(value instanceof Element)) return;
    if (!elements.has(value)) elements.set(value, `e${++elementCount}`);
    const identifier =
      value.getAttribute('elementtiming') ??
      value.getAttribute('containertiming');
    return {
      id: elements.get(value),
      tag: value.tagName.toLowerCase().slice(0, 48),
      ...(identifier ? { identifier: small(identifier) } : {}),
    };
  };
  const rect = (value: unknown): BrowserTimingRect | undefined => {
    if (!value || typeof value !== 'object') return;
    const r = value as Record<string, unknown>;
    if (
      !['x', 'y', 'width', 'height'].every(
        key => typeof r[key] === 'number' && Number.isFinite(r[key]),
      )
    )
      return;
    return {
      x: r.x as number,
      y: r.y as number,
      width: r.width as number,
      height: r.height as number,
    };
  };
  const paint = (value: unknown): BrowserTimingPaint | undefined => {
    if (!value || typeof value !== 'object') return;
    const p = value as Record<string, unknown>;
    if (!finite(p.startTime) || !finite(p.duration)) return;
    const c = p.largestContentfulPaint as Record<string, unknown> | undefined;
    const target = element(c?.element);
    return {
      startTime: p.startTime,
      duration: p.duration,
      ...(finite(p.interactionId) ? { interactionId: p.interactionId } : {}),
      ...(finite(p.presentationTime)
        ? { presentationTime: p.presentationTime }
        : {}),
      ...(c && finite(c.startTime) && finite(c.size)
        ? {
            candidate: {
              startTime: c.startTime,
              size: c.size,
              ...(finite(c.renderTime) ? { renderTime: c.renderTime } : {}),
              ...(finite(c.loadTime) ? { loadTime: c.loadTime } : {}),
              ...(target ? { element: target } : {}),
              ...(options.detailedAttribution && resourceKey(c.url)
                ? { resourceKey: resourceKey(c.url) }
                : {}),
            },
          }
        : {}),
    };
  };
  const serialize = (
    entry: PerformanceEntry,
  ): Omit<BrowserTimingRecord, 'id' | 'documentId'> => {
    const raw = entry as unknown as Record<string, unknown>;
    const values: Record<string, number> = {};
    for (const key of numbers)
      if (finite(raw[key])) values[key] = raw[key] as number;
    const provenance: NonNullable<BrowserTimingRecord['provenance']> =
      Object.fromEntries(
        Object.keys(values).map(key => [key, 'performance-entry']),
      );
    const sources = Array.isArray(raw.sources) ? raw.sources : [];
    const attribution = Array.isArray(raw.attribution) ? raw.attribution : [];
    const target = element(
      raw.element ??
        raw.target ??
        (sources[0] as { node?: unknown } | undefined)?.node,
    );
    if (Array.isArray(raw.sources)) values.sourceCount = raw.sources.length;
    if (Array.isArray(raw.scripts)) values.scriptCount = raw.scripts.length;
    if (Array.isArray(raw.attribution))
      values.taskCount = raw.attribution.length;
    if (typeof raw.hadRecentInput === 'boolean')
      values.hadRecentInput = Number(raw.hadRecentInput);
    let initialPaint: BrowserTimingPaint | undefined;
    if (typeof raw.getLargestInteractionContentfulPaint === 'function')
      try {
        initialPaint = paint(
          (raw.getLargestInteractionContentfulPaint as () => unknown).call(
            entry,
          ),
        );
      } catch {
        /* optional API */
      }
    const observedPaint =
      entry.entryType === 'interaction-contentful-paint'
        ? paint(raw)
        : undefined;
    const scripts: BrowserTimingRecord['scripts'] = Array.isArray(raw.scripts)
      ? raw.scripts
          .filter((item: Record<string, unknown>) => finite(item.duration))
          .slice(0, options.detailedAttribution ? 8 : 4)
          .map((item: Record<string, unknown>) => ({
            origin: resourceOrigin(item.sourceURL),
            duration: item.duration as number,
            ...(finite(item.forcedStyleAndLayoutDuration)
              ? {
                  forcedStyleAndLayoutDuration:
                    item.forcedStyleAndLayoutDuration,
                }
              : {}),
            ...(options.detailedAttribution
              ? {
                  ...(resourceKey(item.sourceURL)
                    ? { resourceKey: resourceKey(item.sourceURL) }
                    : {}),
                  ...(finite(item.startTime)
                    ? { startTime: item.startTime }
                    : {}),
                  ...(finite(item.executionStart)
                    ? { executionStart: item.executionStart }
                    : {}),
                  ...(finite(item.sourceCharPosition)
                    ? { sourceCharPosition: item.sourceCharPosition }
                    : {}),
                  ...(typeof item.invokerType === 'string'
                    ? { invokerType: small(item.invokerType) }
                    : {}),
                }
              : {}),
          }))
      : undefined;
    const result: Omit<BrowserTimingRecord, 'id' | 'documentId'> = {
      entryType: entry.entryType as BrowserTimingRecord['entryType'],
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
      ...(target ? { target } : {}),
      ...(scripts ? { scripts } : {}),
      ...(initialPaint ? { initialPaint } : {}),
      ...(observedPaint ? { paint: observedPaint } : {}),
    };
    if (target) provenance.target = 'performance-entry';
    if (scripts) provenance.scripts = 'script-attribution';
    if (initialPaint) provenance.initialPaint = 'native-paint-snapshot';
    if (observedPaint) provenance.paint = 'native-paint-snapshot';
    if (options.detailedAttribution) {
      const r = rect(raw.intersectionRect);
      if (r) {
        result.rect = r;
        provenance.rect = 'performance-entry';
      }
      if (entry.entryType === 'resource' || entry.entryType === 'navigation') {
        const key = resourceKey(entry.name);
        if (key) {
          result.resourceKey = key;
          result.origin = resourceOrigin(entry.name);
          provenance.resourceKey = 'performance-entry';
        }
      }
      if (sources.length) {
        result.sources = sources
          .slice(0, 8)
          .map((source: Record<string, unknown>) => {
            const node = element(source.node);
            const previousRect = rect(source.previousRect),
              currentRect = rect(source.currentRect);
            return {
              ...(node ? { element: node } : {}),
              ...(previousRect ? { previousRect } : {}),
              ...(currentRect ? { currentRect } : {}),
            };
          });
        provenance.sources = 'layout-shift-source';
      }
      if (attribution.length) {
        result.tasks = attribution
          .slice(0, 8)
          .map((task: Record<string, unknown>) => ({
            name: small(task.name),
            containerType: small(task.containerType),
            ...(() => {
              const identity = [
                task.containerId,
                task.containerName,
                task.containerSrc,
              ]
                .map(value =>
                  typeof value === 'string' ? value.slice(0, 256) : '',
                )
                .join('\n');
              if (!identity.replaceAll('\n', '')) return {};
              if (!containers.has(identity) && containers.size < 256)
                containers.set(identity, `c${containers.size + 1}`);
              const node =
                typeof task.containerId === 'string' &&
                task.containerId.length <= 256
                  ? document.getElementById(task.containerId)
                  : null;
              const target = element(node);
              return {
                ...(containers.has(identity)
                  ? { containerKey: containers.get(identity) }
                  : {}),
                ...(target
                  ? {
                      container: target,
                      containerSource: 'native-container-id-lookup' as const,
                    }
                  : {}),
              };
            })(),
            ...(resourceKey(task.containerSrc)
              ? { resourceKey: resourceKey(task.containerSrc) }
              : {}),
          }));
        provenance.tasks = 'long-task-attribution';
      }
    }
    for (const key of Object.keys(values))
      provenance[key] = 'performance-entry';
    result.provenance = provenance;
    return result;
  };
  function report(entries: unknown[] = [], priority = false): Promise<unknown> {
    if (stopped && !priority) return latest;
    if (pending >= 16) {
      dropped += Math.max(1, entries.length);
      return latest;
    }
    const packet = {
      documentKey,
      protocol: location.protocol,
      timeOrigin: performance.timeOrigin,
      initialVisibility,
      initialPrerendering,
      late,
      modules,
      observerMs,
      callbacks,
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
    const generation = deliveryGeneration;
    latest = send(packet)
      .catch(() => undefined)
      .finally(() => {
        if (generation === deliveryGeneration) pending--;
        inFlight.delete(operation);
      });
    const operation = latest;
    inFlight.add(operation);
    return latest;
  }
  function consume(entries: PerformanceEntry[]) {
    if (stopped) return;
    const before = performance.now();
    callbacks++;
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
      if (entry.entryType === 'container' && containerState)
        containerState.count++;
      admitted.push(value);
      bytes += size;
      retained++;
      if (admitted.length === 16) {
        void report(admitted.splice(0));
      }
    }
    dropped += Math.max(0, entries.length - 64);
    if (admitted.length) void report(admitted);
    observerMs += performance.now() - before;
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
    ['container', options.container === true],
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
  const modules: BrowserTimingModule[] = [];
  const cleanup: (() => void)[] = [];
  const module = (
    name: BrowserTimingModule['name'],
    status: BrowserTimingModule['status'],
  ) => {
    const state = { name, status, count: 0, dropped: 0 };
    modules.push(state);
    return state;
  };
  let mutation: MutationObserver | undefined;
  const annotated = new Map<Element, { attribute: string; value: string }>();
  const videos = new Map<HTMLVideoElement, number>();
  const annotationState = options.annotations?.length
    ? module('annotations', 'enabled')
    : undefined;
  const videoState = options.videoSelectors?.length
    ? module('video', 'enabled')
    : undefined;
  let scans = 0;
  const scan = () => {
    if (stopped || ++scans > 256) {
      if (annotationState) annotationState.status = 'partial';
      if (videoState) videoState.status = 'partial';
      mutation?.disconnect();
      return;
    }
    for (const [index, request] of (options.annotations ?? []).entries()) {
      let matches: NodeListOf<Element>;
      try {
        matches = document.querySelectorAll(request.selector);
      } catch {
        if (annotationState) annotationState.status = 'unavailable';
        continue;
      }
      for (const node of Array.from(matches).slice(0, 64)) {
        const attribute =
          request.kind === 'container' ? 'containertiming' : 'elementtiming';
        if (node.hasAttribute(attribute)) continue;
        if (annotated.size >= 64) {
          if (annotationState) {
            annotationState.status = 'partial';
            annotationState.dropped++;
          }
          break;
        }
        const value = `cbt-${index + 1}-${annotated.size + 1}`;
        node.setAttribute(attribute, value);
        annotated.set(node, { attribute, value });
        if (annotationState) annotationState.count++;
      }
    }
    for (const selector of options.videoSelectors ?? []) {
      let matches: NodeListOf<Element>;
      try {
        matches = document.querySelectorAll(selector);
      } catch {
        if (videoState) videoState.status = 'unavailable';
        continue;
      }
      for (const node of Array.from(matches).slice(0, 4)) {
        if (!(node instanceof HTMLVideoElement) || videos.has(node)) continue;
        if (typeof node.requestVideoFrameCallback !== 'function') {
          if (videoState) videoState.status = 'unsupported';
          continue;
        }
        if (videos.size >= 4) {
          if (videoState) {
            videoState.status = 'partial';
            videoState.dropped++;
          }
          continue;
        }
        const next: VideoFrameRequestCallback = (now, metadata) => {
          if (stopped) return;
          if ((videoState?.count ?? 0) >= 128) {
            if (videoState) {
              videoState.status = 'partial';
              videoState.dropped++;
            }
            return;
          }
          const values: Record<string, number> = {};
          for (const key of [
            'mediaTime',
            'presentedFrames',
            'expectedDisplayTime',
            'presentationTime',
            'width',
            'height',
          ] as const)
            if (finite(metadata[key])) values[key] = metadata[key];
          const value = {
            entryType: 'video-frame',
            name: 'selected-video',
            startTime: now,
            duration: 0,
            activation,
            values,
            target: element(node),
            provenance: Object.fromEntries(
              Object.keys(values).map(key => [key, 'video-frame-callback']),
            ),
          };
          if (videoState) videoState.count++;
          void report([value]);
          videos.set(node, node.requestVideoFrameCallback(next));
        };
        videos.set(node, node.requestVideoFrameCallback(next));
      }
    }
  };
  if (annotationState || videoState) {
    mutation = new MutationObserver(scan);
    mutation.observe(document, { childList: true, subtree: true });
    scan();
    cleanup.push(() => {
      mutation?.disconnect();
      for (const [node, change] of annotated)
        if (node.getAttribute(change.attribute) === change.value)
          node.removeAttribute(change.attribute);
      for (const [node, id] of videos) node.cancelVideoFrameCallback(id);
    });
  }
  const containerState = options.container
    ? module(
        'container',
        supported.includes('container') ? 'enabled' : 'unsupported',
      )
    : undefined;
  let profiling: Promise<void> | undefined;
  let stopProfile: (() => Promise<void>) | undefined;
  if (options.selfProfiling) {
    const state = module('self-profiling', 'unsupported');
    const ctor = (
      globalThis as unknown as {
        Profiler?: new (options: {
          sampleInterval: number;
          maxBufferSize: number;
        }) => { sampleInterval: number; stop: () => Promise<unknown> };
      }
    ).Profiler;
    if (ctor)
      try {
        const profiler = new ctor({ sampleInterval: 20, maxBufferSize: 256 });
        state.status = 'enabled';
        const start = performance.now();
        stopProfile = () =>
          (profiling ??= (async () => {
            try {
              const trace = (await profiler.stop()) as {
                resources?: string[];
                frames?: {
                  resourceId?: number;
                  line?: number;
                  column?: number;
                }[];
                stacks?: { parentId?: number; frameId?: number }[];
                samples?: { timestamp: number; stackId?: number }[];
              };
              const rawResources = (trace.resources ?? []).slice(0, 32),
                rawFrames = (trace.frames ?? []).slice(0, 64),
                rawStacks = (trace.stacks ?? []).slice(0, 128);
              const profile: BrowserTimingProfile = {
                sampleInterval: profiler.sampleInterval,
                samples: [],
                stacks: [],
                frames: [],
                resources: [],
                dropped:
                  Math.max(0, (trace.samples?.length ?? 0) - 256) +
                  (trace.frames?.length ?? 0) -
                  rawFrames.length +
                  (trace.stacks?.length ?? 0) -
                  rawStacks.length +
                  (trace.resources?.length ?? 0) -
                  rawResources.length,
              };
              for (const url of rawResources) {
                const key = resourceKey(url);
                if (key && !profile.resources.some(value => value.key === key))
                  profile.resources.push({ key, origin: resourceOrigin(url) });
              }
              for (const frame of rawFrames) {
                const key =
                  typeof frame.resourceId === 'number'
                    ? resourceKey(rawResources[frame.resourceId])
                    : undefined;
                profile.frames.push({
                  ...(key && profile.resources.some(r => r.key === key)
                    ? { resourceKey: key }
                    : {}),
                  ...(finite(frame.line) ? { line: frame.line } : {}),
                  ...(finite(frame.column) ? { column: frame.column } : {}),
                });
              }
              for (const [index, stack] of rawStacks.entries())
                profile.stacks.push({
                  ...(finite(stack.parentId) && stack.parentId < index
                    ? { parentId: stack.parentId }
                    : {}),
                  ...(finite(stack.frameId) &&
                  stack.frameId < profile.frames.length
                    ? { frameId: stack.frameId }
                    : {}),
                });
              for (const sample of (trace.samples ?? []).slice(0, 256))
                if (finite(sample.timestamp))
                  profile.samples.push({
                    ms: sample.timestamp,
                    ...(finite(sample.stackId) &&
                    sample.stackId < profile.stacks.length
                      ? { stackId: sample.stackId }
                      : {}),
                  });
              state.count = profile.samples.length;
              state.dropped = profile.dropped;
              if (profile.dropped) state.status = 'partial';
              await report(
                [
                  {
                    entryType: 'profile',
                    name: 'selected-self-profile',
                    startTime: start,
                    duration: performance.now() - start,
                    activation,
                    values: {},
                    profile,
                    provenance: { profile: 'js-self-profiling' },
                  },
                ],
                true,
              );
            } catch {
              state.status = 'unavailable';
            }
          })());
        const timer = setTimeout(() => void stopProfile?.(), 3000);
        cleanup.push(() => clearTimeout(timer));
      } catch {
        state.status = 'blocked';
      }
  }
  void containerState;

  const lifecycle = (name: string, persisted = false) => {
    if (options.lifecycle === false || stopped) return;
    if ((name === 'pageshow' && persisted) || name === 'prerender-activation')
      activation++;
    void report(
      [
        {
          entryType: 'lifecycle',
          name,
          startTime: performance.now(),
          duration: 0,
          activation,
          values: {
            persisted: persisted ? 1 : 0,
            visible: document.visibilityState === 'visible' ? 1 : 0,
            ...(name === 'prerender-activation'
              ? {
                  activationStart:
                    (
                      performance.getEntriesByType('navigation')[0] as
                        | (PerformanceNavigationTiming & {
                            activationStart?: number;
                          })
                        | undefined
                    )?.activationStart ?? 0,
                }
              : {}),
            ...(finite(
              (performance as Performance & { interactionCount?: number })
                .interactionCount,
            )
              ? {
                  interactionCount: (
                    performance as Performance & { interactionCount: number }
                  ).interactionCount,
                }
              : {}),
          },
        },
      ],
      true,
    );
  };
  const visibility = () =>
    lifecycle(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  const show = (event: PageTransitionEvent) => {
    if (event.persisted) {
      // Playwright binding replies can be abandoned when the document freezes.
      // Their Node callbacks already received the packets; do not wait forever
      // for an old execution-context reply after this native restore.
      deliveryGeneration++;
      pending = 0;
      inFlight.clear();
      latest = Promise.resolve();
    }
    lifecycle('pageshow', event.persisted);
  };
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
      if (finish) {
        cleanup.forEach(work => work());
        await stopProfile?.();
      }
      await Promise.allSettled([...inFlight]);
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
      if (options.navigation !== false)
        consume(performance.getEntriesByType('navigation'));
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

/** Serialize the same early-document observer for isolated native lifecycle qualification. */
export function browserTimingInstrumentation(
  options: BrowserTimingOptions,
  binding: string,
  control: string,
): string {
  return `(${installTimingObservers.toString()})(${JSON.stringify({ options, binding, control, numbers: TIMING_NUMBERS })});`;
}

/** Worker installation is explicitly late; independent clocks never become page vitals. */
function installWorkerTimings({
  control,
  resource,
}: {
  control: string;
  resource: boolean;
}): void {
  const root = globalThis as unknown as Record<string, unknown>;
  if (root[control]) return;
  const supported =
    typeof PerformanceObserver === 'function'
      ? PerformanceObserver.supportedEntryTypes
      : [];
  const observers: PerformanceObserver[] = [];
  const enabled: string[] = [],
    failed: string[] = [];
  let entries: {
      entryType: string;
      name: string;
      startTime: number;
      duration: number;
      activation: number;
      values: Record<string, number>;
    }[] = [],
    dropped = 0,
    observerMs = 0,
    callbacks = 0;
  const consume = (values: PerformanceEntry[]) => {
    const start = performance.now();
    callbacks++;
    for (const entry of values) {
      if (entries.length >= 64) {
        dropped++;
        continue;
      }
      entries.push({
        entryType: entry.entryType,
        name: entry.entryType,
        startTime: entry.startTime,
        duration: entry.duration,
        activation: 0,
        values: {},
      });
    }
    observerMs += performance.now() - start;
  };
  for (const type of [...(resource ? ['resource'] : []), 'mark', 'measure'])
    if (supported.includes(type))
      try {
        const observer = new PerformanceObserver(list =>
          consume(list.getEntries()),
        );
        observer.observe({ type, buffered: true });
        observers.push(observer);
        enabled.push(type);
      } catch {
        failed.push(type);
      }
  const documentKey = `worker-${performance.timeOrigin}`;
  root[control] = (finish: boolean) => {
    observers.forEach(observer => consume(observer.takeRecords()));
    if (finish) observers.forEach(observer => observer.disconnect());
    const output = {
      documentKey,
      protocol: location.protocol,
      timeOrigin: performance.timeOrigin,
      initialVisibility: 'visible',
      initialPrerendering: false,
      supported,
      enabled,
      failed,
      interactionCount: null,
      endTime: performance.now(),
      dropped,
      browserDropped: 0,
      sentEpoch: performance.timeOrigin + performance.now(),
      entries,
      observerMs,
      callbacks,
      modules: [],
    };
    entries = [];
    return output;
  };
}

/** One bounded collector owns every primary-document observer across ordinary and journey captures. */
export class BrowserTimingCollector {
  readonly result: BrowserTimings;
  private page?: Page;
  private frames = new Map<Frame, string>();
  private workerTimers = new Map<Worker, ReturnType<typeof setTimeout>>();
  private workerIds = new Map<Worker, string>();
  private workerSequence = 0;
  private finalDocuments = new Set<string>();
  private keys = new Map<string, string>();
  private stopped = false;
  private stopping?: Promise<BrowserTimings>;
  private retainedBytes = 0;
  private control = `__cbt_timing_${crypto.randomUUID().replaceAll('-', '')}`;
  constructor(options: BrowserTimingOptions) {
    this.result = {
      schemaVersion: 2,
      collector: 'performance-observer-v2',
      scope: 'selected-contexts',
      status: 'unavailable',
      startedAtEpochMs: Date.now(),
      options,
      documents: [],
      entries: [],
      summaries: [],
      dropped: 0,
      overhead: { packets: 0, observerMs: 0, flushMs: 0, flushTimeouts: 0 },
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
        (source.frame !== page.mainFrame() &&
          !this.result.options.childFrames) ||
        !payload ||
        typeof payload !== 'object'
      )
        return;
      if (!this.frames.has(source.frame)) {
        if (this.frames.size >= 64) {
          this.result.dropped++;
          return;
        }
        this.frames.set(source.frame, `f${this.frames.size + 1}`);
      }
      this.accept(
        payload as Record<string, unknown>,
        source.frame === page.mainFrame() ? 'main-document' : 'child-frame',
        this.frames.get(source.frame)!,
        false,
      );
    });
    await context.addInitScript(installTimingObservers, {
      binding,
      control: this.control,
      options: this.result.options,
      numbers: TIMING_NUMBERS,
    });
    if (this.result.options.workers) {
      page.on('worker', worker => void this.startWorker(worker));
      for (const worker of page.workers()) void this.startWorker(worker);
    }
    page.on('framedetached', frame => {
      if (!this.stopped)
        for (const doc of this.result.documents.filter(
          doc => doc.contextId === this.frames.get(frame),
        ))
          doc.terminal = 'closed';
    });
    page.on('close', () => {
      if (!this.stopped) {
        this.result.dropped++;
        this.result.status = 'partial';
      }
    });
    page.on('crash', () => {
      if (!this.stopped) {
        for (const doc of this.result.documents) doc.terminal = 'crashed';
        this.result.dropped++;
        this.result.status = 'partial';
      }
    });
  }
  private accept(
    packet: Record<string, unknown>,
    kind: 'main-document' | 'child-frame' | 'worker',
    contextId: string,
    late: boolean,
  ): void {
    if (
      ![
        'http:',
        'https:',
        ...(kind === 'worker'
          ? ['blob:', 'data:']
          : kind === 'child-frame'
            ? ['blob:', 'about:']
            : []),
      ].includes(String(packet.protocol)) ||
      typeof packet.documentKey !== 'string' ||
      packet.documentKey.length > 100 ||
      !Array.isArray(packet.entries) ||
      packet.entries.length > 16
    )
      return;
    const documentKey = contextId + ':' + packet.documentKey;
    let id = this.keys.get(documentKey);
    if (!id) {
      if (this.keys.size >= 64) {
        this.result.dropped++;
        return;
      }
      id = `d${this.keys.size + 1}`;
      this.keys.set(documentKey, id);
    }
    const existing = this.result.documents.find(doc => doc.id === id);
    const doc = {
      id,
      timeOrigin: packet.timeOrigin,
      initialVisibility: packet.initialVisibility,
      late: late || packet.late === true,
      context: kind,
      contextId,
      initialPrerendering: packet.initialPrerendering ?? false,
      modules: packet.modules ?? [],
      observerMs: packet.observerMs ?? 0,
      callbacks: packet.callbacks ?? 0,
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
    if (existing) {
      Object.assign(existing, checked.documents[0]);
      delete existing.terminal;
    } else this.result.documents.push(checked.documents[0]);
    for (const entry of checked.entries) {
      const bytes = Buffer.byteLength(JSON.stringify(entry));
      if (this.retainedBytes + bytes > 640 * 1024) {
        this.result.dropped++;
        continue;
      }
      this.retainedBytes += bytes;
      this.result.entries.push(entry);
    }
    this.result.dropped += Math.max(0, packet.entries.length - incoming.length);
    this.result.status = 'ready';
    this.result.overhead!.packets++;
    this.result.overhead!.observerMs = this.result.documents.reduce(
      (sum, doc) => sum + (doc.observerMs ?? 0),
      0,
    );
  }
  private workerPending = new Map<Worker, Promise<void>>();
  private async startWorker(worker: Worker): Promise<void> {
    if (this.stopped || this.stopping || this.workerIds.has(worker)) return;
    if (this.workerIds.size >= 16 || this.workerSequence >= 64) {
      this.result.dropped++;
      return;
    }
    this.workerIds.set(worker, `w${++this.workerSequence}`);
    worker.on('close', () => {
      const timer = this.workerTimers.get(worker);
      if (timer) clearTimeout(timer);
      this.workerTimers.delete(worker);
      if (!this.stopped) {
        for (const doc of this.result.documents.filter(
          doc => doc.contextId === this.workerIds.get(worker),
        ))
          doc.terminal = 'closed';
      }
      this.workerIds.delete(worker);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        worker.evaluate(installWorkerTimings, {
          control: this.control,
          resource: this.result.options.resource !== false,
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Worker timing installation timeout')),
            1000,
          );
        }),
      ]);
      await this.pollWorker(worker, false);
    } catch {
      this.result.dropped++;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  private pollWorker(worker: Worker, finish: boolean): Promise<void> {
    const pending = this.workerPending.get(worker);
    if (pending)
      return finish
        ? pending.then(() => this.pollWorker(worker, true))
        : pending;
    const operation = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const before = Date.now();
      try {
        const packet = await Promise.race([
          worker.evaluate(
            ({ control, finish }) =>
              (
                globalThis as unknown as Record<
                  string,
                  (finish: boolean) => Record<string, unknown>
                >
              )[control]?.(finish),
            { control: this.control, finish },
          ),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('Worker timing flush timeout')),
              1000,
            );
          }),
        ]);
        const id = this.workerIds.get(worker);
        if (!id || !packet || this.stopped) return;
        const entries = Array.isArray(packet.entries) ? packet.entries : [];
        for (let index = 0; index < Math.max(1, entries.length); index += 16)
          this.accept(
            { ...packet, entries: entries.slice(index, index + 16) },
            'worker',
            id,
            true,
          );
        const doc = this.result.documents.find(doc => doc.contextId === id);
        if (doc && typeof packet.sentEpoch === 'number') {
          doc.clockMapping = 'bracketed';
          doc.clockOffsetMs = (Date.now() + before) / 2 - packet.sentEpoch;
          doc.clockUncertaintyMs = (Date.now() - before) / 2 + 1;
        }
      } catch {
        if (this.workerIds.has(worker) && !this.stopped) this.result.dropped++;
      } finally {
        if (timer) clearTimeout(timer);
        this.workerPending.delete(worker);
        if (
          !finish &&
          !this.stopped &&
          !this.stopping &&
          this.workerIds.has(worker)
        )
          this.workerTimers.set(
            worker,
            setTimeout(() => void this.pollWorker(worker, false), 500),
          );
      }
    })();
    this.workerPending.set(worker, operation);
    return operation;
  }

  /** Flush the selected document without changing timestamps, scopes or the measured action. */
  async flush(finish = false, annotation?: string): Promise<void> {
    if (!this.page) return;
    const selected = this.result.options.childFrames
      ? this.page.frames().slice(0, 64)
      : [this.page.mainFrame()];
    await Promise.allSettled(
      selected.map(frame => this.flushFrame(frame, finish, annotation)),
    );
  }
  private async flushFrame(
    frame: Frame,
    finish: boolean,
    annotation?: string,
  ): Promise<void> {
    if (!this.page || this.page.isClosed() || frame.isDetached()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const before = Date.now();
    try {
      const clock = await Promise.race([
        frame.evaluate(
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
            item =>
              item.id ===
              this.keys.get(this.frames.get(frame) + ':' + clock.documentKey),
          )
        : undefined;
      if (doc && clock && Number.isFinite(clock.epoch)) {
        if (finish) this.finalDocuments.add(doc.id);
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
      this.result.dropped++;
      this.result.overhead!.flushTimeouts++;
    } finally {
      this.result.overhead!.flushMs += Date.now() - before;
      if (timer) clearTimeout(timer);
    }
  }
  /** Stop once before browser shutdown, deriving only appropriately qualified lab observations. */
  stop(): Promise<BrowserTimings> {
    return (this.stopping ??= this.finish());
  }
  private async finish(): Promise<BrowserTimings> {
    await this.flush(true);
    for (const timer of this.workerTimers.values()) clearTimeout(timer);
    await Promise.allSettled(
      [...this.workerIds.keys()].map(worker => this.pollWorker(worker, true)),
    );
    this.stopped = true;
    // A lifecycle restore belongs to a distinct activation, even when its document/time origin is reused.
    for (const doc of this.result.documents) {
      const activations = this.result.entries
        .filter(
          entry =>
            entry.documentId === doc.id &&
            timingActivationBoundary(entry) !== null,
        )
        .sort((a, b) => a.startTime - b.startTime);
      for (const entry of this.result.entries.filter(
        entry => entry.documentId === doc.id,
      ))
        entry.activation = activations.filter(
          start => entry.startTime >= timingActivationBoundary(start)!,
        ).length;
    }
    for (const doc of this.result.documents)
      if (doc.context !== 'worker' && !this.finalDocuments.has(doc.id)) {
        const entries = this.result.entries.filter(
          entry => entry.documentId === doc.id,
        );
        const activation = Math.max(
          0,
          ...entries.map(entry => entry.activation),
        );
        if (
          !entries.some(
            entry =>
              entry.activation === activation &&
              entry.entryType === 'lifecycle' &&
              ['hidden', 'pagehide'].includes(entry.name),
          )
        )
          doc.terminal = 'closed';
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
          doc.dropped ||
          doc.browserDropped ||
          doc.failed.length ||
          doc.terminal,
      )
    )
      this.result.status = 'partial';
    return this.result;
  }
}
