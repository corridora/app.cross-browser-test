// Portable CBT observation contract; keep agent and report copies synchronized.

/** Passive main-document timing options. Experimental flags and page mutation are never implied. */
export interface BrowserTimingOptions {
  element?: boolean; event?: boolean; longtask?: boolean; longAnimationFrame?: boolean;
  softNavigation?: boolean; lifecycle?: boolean; navigation?: boolean; resource?: boolean;
  eventDurationThreshold?: number;
}
export type BrowserTimingType = 'element' | 'event' | 'first-input' | 'longtask' | 'long-animation-frame' | 'soft-navigation' | 'interaction-contentful-paint' | 'paint' | 'largest-contentful-paint' | 'navigation' | 'resource' | 'layout-shift' | 'lifecycle';
export interface BrowserTimingRecord {
  id: number; documentId: string; activation: number; entryType: BrowserTimingType;
  name: string; startTime: number; duration: number; values: Record<string, number>;
  navigationId?: string;
  target?: { id?: string; tag: string; identifier?: string };
  scripts?: { origin: string; duration: number; forcedStyleAndLayoutDuration?: number }[];
}
export interface BrowserTimingDocument {
  id: string; timeOrigin: number; initialVisibility: 'visible' | 'hidden'; late: boolean;
  supported: string[]; enabled: string[]; failed: string[]; interactionCount: number | null;
  endTime: number; dropped: number; browserDropped: number; clockUncertaintyMs: number;
  clockMapping?: 'bracketed' | 'epoch-only'; clockOffsetMs?: number;
}
export interface BrowserTimingSummary {
  documentId: string; activation: number; status: 'observed' | 'partial' | 'unavailable';
  observedInpMs: number | null; observedInteractions: number; interactionCount: number | null;
  blockingMs: number | null; windowStart: number | null; windowEnd: number;
  sourceIds: number[]; algorithm: 'observed-inp-p98-and-fcp-window-v1';
}
export interface BrowserTimings {
  schemaVersion: 1; collector: 'performance-observer-v1'; scope: 'main-document';
  status: 'ready' | 'partial' | 'unavailable'; startedAtEpochMs: number;
  options: BrowserTimingOptions; documents: BrowserTimingDocument[]; entries: BrowserTimingRecord[];
  summaries: BrowserTimingSummary[]; dropped: number;
}
export interface BrowserSecurityFinding {
  rule: string; severity: 'warning' | 'info'; confidence: 'observed' | 'heuristic';
  navigation: number; count: number;
}
export interface BrowserSecurityAudit {
  schemaVersion: 1; analyzer: 'passive-browser-v1'; scope: 'observed-main-document';
  status: 'ready' | 'partial' | 'unavailable'; navigations: number; requests: number;
  cookieCount: number; dropped: number; policyViolations: number; policyEnforced: number; policyReportOnly: number;
  cookieAttributes: { secure: number; httpOnly: number; strict: number; lax: number; none: number; session: number };
  coverage: { headers: boolean; cookies: boolean; mixedContent: boolean; policyViolations: boolean };
  findings: BrowserSecurityFinding[];
}

export const TIMING_TYPES = [
  'element',
  'event',
  'first-input',
  'longtask',
  'long-animation-frame',
  'soft-navigation',
  'interaction-contentful-paint',
  'paint',
  'largest-contentful-paint',
  'navigation',
  'resource',
  'layout-shift',
  'lifecycle',
] as const;
export const TIMING_NUMBERS = [
  'processingStart',
  'processingEnd',
  'interactionId',
  'renderTime',
  'loadTime',
  'paintTime',
  'presentationTime',
  'size',
  'width',
  'height',
  'naturalWidth',
  'naturalHeight',
  'blockingDuration',
  'renderStart',
  'styleAndLayoutStart',
  'firstUIEventTimestamp',
  'forcedStyleAndLayoutDuration',
  'forcedStyleDuration',
  'forcedLayoutDuration',
  'activationStart',
  'workerStart',
  'fetchStart',
  'domainLookupStart',
  'domainLookupEnd',
  'connectStart',
  'connectEnd',
  'secureConnectionStart',
  'requestStart',
  'responseStart',
  'firstInterimResponseStart',
  'finalResponseHeadersStart',
  'responseEnd',
  'domInteractive',
  'domContentLoadedEventEnd',
  'loadEventEnd',
  'transferSize',
  'encodedBodySize',
  'decodedBodySize',
  'initialPaintStart',
  'initialPaintDuration',
  'initialPaintRenderTime',
  'initialPaintLoadTime',
  'initialPaintSize',
  'initialPaintPaintTime',
  'initialPaintPresentationTime',
  'value',
  'lastInputTime',
  'hadRecentInput',
  'sourceCount',
  'scriptCount',
  'persisted',
] as const;
export const TIMING_OPTION_KEYS = [
  'element',
  'event',
  'longtask',
  'longAnimationFrame',
  'softNavigation',
  'lifecycle',
  'navigation',
  'resource',
] as const;
export const SECURITY_RULES: Record<
  string,
  { title: string; remediation: string }
> = {
  'http-navigation': {
    title: 'Navigation used HTTP',
    remediation:
      'Serve the application over HTTPS. This observation does not test TLS configuration.',
  },
  'hsts-missing': {
    title: 'No active HSTS policy observed',
    remediation:
      'Review an appropriate Strict-Transport-Security policy on HTTPS responses before enabling it.',
  },
  'csp-missing': {
    title: 'No enforced CSP observed',
    remediation:
      'Develop and test an application-specific Content Security Policy. Report-Only does not enforce it.',
  },
  'csp-permissive': {
    title: 'Review permissive CSP script directives',
    remediation:
      'Review unsafe-eval and applicable unsafe-inline sources. This bounded heuristic does not fully evaluate policy effectiveness.',
  },
  'framing-policy': {
    title: 'No restrictive framing policy observed',
    remediation:
      'If embedding is not intended, configure CSP frame-ancestors or a supported X-Frame-Options policy.',
  },
  'nosniff-missing': {
    title: 'No nosniff response policy observed',
    remediation:
      'Return correct MIME types and X-Content-Type-Options: nosniff.',
  },
  'referrer-policy': {
    title: 'Review the explicit referrer policy',
    remediation:
      'Choose an appropriate Referrer-Policy. Modern browser defaults may already restrict cross-origin referrers.',
  },
  'permissions-policy': {
    title: 'No explicit Permissions Policy observed',
    remediation:
      'Consider restricting browser features the application does not need. Absence alone is not a vulnerability.',
  },
  'cookie-secure': {
    title: 'Accepted cookie lacks Secure on HTTPS',
    remediation:
      'Review whether this cookie should be restricted to secure transport.',
  },
  'cookie-httponly': {
    title: 'Session-like cookie is readable by JavaScript',
    remediation:
      'Review HttpOnly for authentication cookies. A name heuristic cannot determine a cookie’s purpose; CSRF and application cookies may require JavaScript access.',
  },
  'mixed-content': {
    title: 'Observed HTTP resource request from an HTTPS document',
    remediation:
      'Use HTTPS resource URLs. The browser may block or upgrade other requests not visible to this observer.',
  },
  'csp-violation': {
    title: 'Observed CSP policy violation',
    remediation:
      'Review the application and policy together. An enforced violation can indicate that protection worked; a report-only violation did not enforce blocking.',
  },
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, max = 3_600_000): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const count = (v: unknown, max = 1e9): v is number =>
  num(v, max) && Number.isInteger(v);
const text = (v: unknown, max = 80): v is string =>
  // eslint-disable-next-line no-control-regex -- Reject control characters in uploaded labels.
  typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const budget = (v: unknown, max: number) => {
  try {
    return new TextEncoder().encode(JSON.stringify(v)).byteLength <= max;
  } catch {
    return false;
  }
};

/** Strict, portable passive-observer configuration used by all producers and readers. */
export function readBrowserTimingOptions(
  value: unknown,
): BrowserTimingOptions | false | null {
  if (value === false) return false;
  if (
    !object(value) ||
    Object.keys(value).some(
      key =>
        ![...TIMING_OPTION_KEYS, 'eventDurationThreshold'].includes(
          key as (typeof TIMING_OPTION_KEYS)[number],
        ),
    )
  )
    return null;
  const result: BrowserTimingOptions = {};
  for (const key of TIMING_OPTION_KEYS) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== 'boolean') return null;
      result[key] = value[key];
    }
  }
  if (value.eventDurationThreshold !== undefined) {
    if (
      !count(value.eventDurationThreshold, 104) ||
      value.eventDurationThreshold < 16 ||
      value.eventDurationThreshold % 8
    )
      return null;
    result.eventDurationThreshold = value.eventDurationThreshold;
  }
  return result;
}

/** Derive bounded lab observations, preserving unavailable input and merging blocking overlaps. */
export function summarizeBrowserTimings(
  data: Pick<BrowserTimings, 'documents' | 'entries' | 'dropped' | 'options'>,
): BrowserTimingSummary[] {
  const summaries: BrowserTimingSummary[] = [];
  for (const doc of data.documents) {
    const entries = data.entries.filter(entry => entry.documentId === doc.id);
    const activations = [
      ...new Set([0, ...entries.map(entry => entry.activation)]),
    ];
    for (const activation of activations) {
      const activationEntries = entries.filter(
        entry => entry.activation === activation,
      );
      const firstHidden = activationEntries
        .filter(
          entry => entry.entryType === 'lifecycle' && entry.name === 'hidden',
        )
        .reduce((end, entry) => Math.min(end, entry.startTime), doc.endTime);
      const windowEnd = Math.min(doc.endTime, firstHidden);
      const resumed = activationEntries.some(
        entry =>
          entry.entryType === 'lifecycle' &&
          entry.name === 'visible' &&
          entry.startTime > firstHidden,
      );
      const selected = activationEntries.filter(
        entry => entry.startTime <= windowEnd,
      );
      const groups = new Map<number, BrowserTimingRecord[]>();
      for (const entry of selected)
        if (
          ['event', 'first-input'].includes(entry.entryType) &&
          entry.values.interactionId > 0
        ) {
          const id = entry.values.interactionId;
          groups.set(id, [...(groups.get(id) ?? []), entry]);
        }
      const interactions = [...groups.values()]
        .map(events => ({
          duration: Math.max(...events.map(entry => entry.duration)),
          ids: events.map(entry => entry.id),
        }))
        .sort((a, b) => b.duration - a.duration);
      const partial =
        resumed ||
        !doc.enabled.includes('lifecycle') ||
        selected.some(
          entry =>
            entry.entryType === 'lifecycle' &&
            /^(?:setup|custom-metric)-(?:start|end)$/.test(entry.name),
        ) ||
        data.dropped > 0 ||
        doc.late ||
        doc.dropped > 0 ||
        doc.browserDropped > 0 ||
        doc.failed.length > 0;
      const interactionCount =
        activations.length === 1 ? doc.interactionCount : null;
      const candidate =
        interactions[
          Math.floor((interactionCount ?? interactions.length) / 50)
        ];
      const inp =
        !partial &&
        doc.enabled.includes('event') &&
        (interactionCount === null ||
          interactionCount >= interactions.length) &&
        doc.initialVisibility === 'visible' &&
        activations.length === 1 &&
        candidate
          ? candidate.duration
          : null;
      const fcp =
        activation === 0
          ? (selected.find(
              entry =>
                entry.entryType === 'paint' &&
                entry.name === 'first-contentful-paint',
            )?.startTime ?? null)
          : null;
      const intervals = selected
        .filter(entry => entry.entryType === 'longtask')
        .map(entry => [
          Math.max(fcp ?? 0, entry.startTime + 50),
          Math.min(windowEnd, entry.startTime + entry.duration),
        ])
        .filter(([start, end]) => end > start)
        .sort((a, b) => a[0] - b[0]);
      let blocking = 0,
        lastEnd = -1;
      for (const [start, end] of intervals) {
        blocking += Math.max(0, end - Math.max(start, lastEnd));
        lastEnd = Math.max(lastEnd, end);
      }
      const canBlock =
        !partial &&
        fcp !== null &&
        windowEnd >= fcp &&
        doc.enabled.includes('longtask');
      summaries.push({
        documentId: doc.id,
        activation,
        status:
          partial || (inp !== null && interactionCount === null)
            ? 'partial'
            : inp === null && !canBlock
              ? 'unavailable'
              : 'observed',
        observedInpMs: inp,
        observedInteractions: interactions.length,
        interactionCount,
        blockingMs: canBlock ? blocking : null,
        windowStart: fcp,
        windowEnd,
        sourceIds: [
          ...new Set([
            ...interactions.flatMap(value => value.ids),
            ...selected
              .filter(
                entry =>
                  entry.entryType === 'longtask' || entry.entryType === 'paint',
              )
              .map(entry => entry.id),
          ]),
        ],
        algorithm: 'observed-inp-p98-and-fcp-window-v1',
      });
    }
  }
  return summaries;
}

/** Validate known schemas and reconstruct explicit fields only, never arbitrary uploaded objects. */
export function readBrowserTimings(value: unknown): BrowserTimings | null {
  if (
    !object(value) ||
    !budget(value, 1024 * 1024) ||
    value.schemaVersion !== 1 ||
    value.collector !== 'performance-observer-v1' ||
    value.scope !== 'main-document' ||
    !['ready', 'partial', 'unavailable'].includes(String(value.status)) ||
    !num(value.startedAtEpochMs, 1e13) ||
    !count(value.dropped) ||
    !Array.isArray(value.documents) ||
    value.documents.length > 64 ||
    !Array.isArray(value.entries) ||
    value.entries.length > 2000
  )
    return null;
  const options = readBrowserTimingOptions(value.options);
  if (options === null || options === false) return null;
  const documents: BrowserTimings['documents'] = [];
  for (const doc of value.documents) {
    if (
      !object(doc) ||
      !text(doc.id, 16) ||
      !/^d\d+$/.test(doc.id) ||
      documents.some(item => item.id === doc.id) ||
      !num(doc.timeOrigin, 1e13) ||
      !['visible', 'hidden'].includes(String(doc.initialVisibility)) ||
      typeof doc.late !== 'boolean' ||
      !num(doc.endTime) ||
      !count(doc.dropped) ||
      !count(doc.browserDropped) ||
      !num(doc.clockUncertaintyMs) ||
      (doc.clockMapping !== undefined &&
        !['bracketed', 'epoch-only'].includes(String(doc.clockMapping))) ||
      (doc.clockOffsetMs !== undefined &&
        (typeof doc.clockOffsetMs !== 'number' ||
          !Number.isFinite(doc.clockOffsetMs) ||
          Math.abs(doc.clockOffsetMs) > 60000)) ||
      (doc.interactionCount !== null && !count(doc.interactionCount)) ||
      !['supported', 'enabled', 'failed'].every(
        key =>
          Array.isArray(doc[key]) &&
          doc[key].length <= 32 &&
          doc[key].every(
            (type: unknown) =>
              typeof type === 'string' &&
              (TIMING_TYPES as readonly string[]).includes(type),
          ),
      )
    )
      return null;
    documents.push({
      id: doc.id,
      timeOrigin: doc.timeOrigin,
      initialVisibility: doc.initialVisibility as 'visible' | 'hidden',
      late: doc.late,
      supported: [...(doc.supported as string[])],
      enabled: [...(doc.enabled as string[])],
      failed: [...(doc.failed as string[])],
      interactionCount: doc.interactionCount as number | null,
      endTime: doc.endTime,
      dropped: doc.dropped,
      browserDropped: doc.browserDropped,
      clockUncertaintyMs: doc.clockUncertaintyMs,
      clockMapping:
        doc.clockMapping === 'bracketed' ? 'bracketed' : 'epoch-only',
      clockOffsetMs:
        typeof doc.clockOffsetMs === 'number' ? doc.clockOffsetMs : 0,
    });
  }
  const entries: BrowserTimingRecord[] = [],
    ids = new Set<number>();
  for (const entry of value.entries) {
    if (
      !object(entry) ||
      !count(entry.id, 2000) ||
      ids.has(entry.id) ||
      !text(entry.documentId, 16) ||
      !documents.some(doc => doc.id === entry.documentId) ||
      !count(entry.activation, 128) ||
      !(TIMING_TYPES as readonly unknown[]).includes(entry.entryType) ||
      !text(entry.name) ||
      (entry.navigationId !== undefined &&
        (!text(entry.navigationId, 96) ||
          !/^[a-zA-Z0-9-]+$/.test(entry.navigationId))) ||
      !num(entry.startTime) ||
      !num(entry.duration) ||
      !object(entry.values) ||
      Object.keys(entry.values).length > TIMING_NUMBERS.length
    )
      return null;
    const values: Record<string, number> = {};
    for (const [key, v] of Object.entries(entry.values)) {
      if (!(TIMING_NUMBERS as readonly string[]).includes(key) || !num(v, 1e13))
        return null;
      values[key] = v;
    }
    const target = entry.target;
    if (
      target !== undefined &&
      (!object(target) ||
        (target.id !== undefined &&
          (!text(target.id, 16) || !/^e\d+$/.test(target.id))) ||
        !text(target.tag, 48) ||
        !/^[a-z][a-z0-9-]*$/.test(target.tag) ||
        (target.identifier !== undefined && !text(target.identifier, 80)))
    )
      return null;
    const scripts: NonNullable<BrowserTimingRecord['scripts']> = [];
    if (entry.scripts !== undefined) {
      if (!Array.isArray(entry.scripts) || entry.scripts.length > 4)
        return null;
      for (const script of entry.scripts) {
        if (
          !object(script) ||
          !text(script.origin, 256) ||
          !num(script.duration) ||
          (script.forcedStyleAndLayoutDuration !== undefined &&
            !num(script.forcedStyleAndLayoutDuration))
        )
          return null;
        if (script.origin) {
          try {
            const url = new URL(script.origin);
            if (
              !['http:', 'https:'].includes(url.protocol) ||
              url.origin !== script.origin
            )
              return null;
          } catch {
            return null;
          }
        }
        scripts.push({
          origin: script.origin,
          duration: script.duration,
          ...(script.forcedStyleAndLayoutDuration !== undefined
            ? {
                forcedStyleAndLayoutDuration:
                  script.forcedStyleAndLayoutDuration as number,
              }
            : {}),
        });
      }
    }
    ids.add(entry.id);
    entries.push({
      id: entry.id,
      documentId: entry.documentId,
      activation: entry.activation,
      entryType: entry.entryType as BrowserTimingRecord['entryType'],
      name: entry.name,
      startTime: entry.startTime,
      duration: entry.duration,
      values,
      ...(entry.navigationId !== undefined
        ? { navigationId: entry.navigationId as string }
        : {}),
      ...(object(target)
        ? {
            target: {
              ...(target.id !== undefined ? { id: target.id as string } : {}),
              tag: target.tag as string,
              ...(target.identifier !== undefined
                ? { identifier: target.identifier as string }
                : {}),
            },
          }
        : {}),
      ...(entry.scripts !== undefined ? { scripts } : {}),
    });
  }
  const result: BrowserTimings = {
    schemaVersion: 1,
    collector: 'performance-observer-v1',
    scope: 'main-document',
    status: value.status as BrowserTimings['status'],
    startedAtEpochMs: value.startedAtEpochMs,
    options,
    documents,
    entries,
    summaries: [],
    dropped: value.dropped,
  };
  result.summaries = summarizeBrowserTimings(result);
  return result;
}

/** Security output intentionally contains no cookie values, header policies, URLs or source text. */
export function readBrowserSecurityAudit(
  value: unknown,
): BrowserSecurityAudit | null {
  if (
    !object(value) ||
    !budget(value, 128 * 1024) ||
    value.schemaVersion !== 1 ||
    value.analyzer !== 'passive-browser-v1' ||
    value.scope !== 'observed-main-document' ||
    !['ready', 'partial', 'unavailable'].includes(String(value.status)) ||
    !count(value.navigations, 64) ||
    !count(value.requests) ||
    !count(value.cookieCount, 256) ||
    !count(value.dropped) ||
    !count(value.policyViolations) ||
    !count(value.policyEnforced) ||
    !count(value.policyReportOnly) ||
    value.policyViolations !== value.policyEnforced + value.policyReportOnly ||
    !object(value.cookieAttributes) ||
    !['secure', 'httpOnly', 'strict', 'lax', 'none', 'session'].every(key =>
      count((value.cookieAttributes as Record<string, unknown>)[key], 256),
    ) ||
    !object(value.coverage) ||
    !['headers', 'cookies', 'mixedContent', 'policyViolations'].every(
      key =>
        typeof (value.coverage as Record<string, unknown>)[key] === 'boolean',
    ) ||
    !Array.isArray(value.findings) ||
    value.findings.length > 256
  )
    return null;
  const findings: BrowserSecurityAudit['findings'] = [];
  for (const finding of value.findings) {
    if (
      !object(finding) ||
      typeof finding.rule !== 'string' ||
      !Object.hasOwn(SECURITY_RULES, finding.rule) ||
      !['warning', 'info'].includes(String(finding.severity)) ||
      !['observed', 'heuristic'].includes(String(finding.confidence)) ||
      !count(finding.navigation, 64) ||
      !count(finding.count) ||
      finding.count < 1
    )
      return null;
    findings.push({
      rule: finding.rule,
      severity: finding.severity as 'warning' | 'info',
      confidence: finding.confidence as 'observed' | 'heuristic',
      navigation: finding.navigation,
      count: finding.count,
    });
  }
  return {
    schemaVersion: 1,
    analyzer: 'passive-browser-v1',
    scope: 'observed-main-document',
    status: value.status as BrowserSecurityAudit['status'],
    navigations: value.navigations,
    requests: value.requests,
    cookieCount: value.cookieCount,
    dropped: value.dropped,
    policyViolations: value.policyViolations,
    policyEnforced: value.policyEnforced,
    policyReportOnly: value.policyReportOnly,
    cookieAttributes: Object.fromEntries(
      ['secure', 'httpOnly', 'strict', 'lax', 'none', 'session'].map(key => [
        key,
        (value.cookieAttributes as Record<string, number>)[key],
      ]),
    ) as BrowserSecurityAudit['cookieAttributes'],
    coverage: {
      headers: value.coverage.headers as boolean,
      cookies: value.coverage.cookies as boolean,
      mixedContent: value.coverage.mixedContent as boolean,
      policyViolations: value.coverage.policyViolations as boolean,
    },
    findings,
  };
}

/** Known versions require their complete schema; unknown positive versions remain opaque but bounded. */
export function validObservationArtifact(
  filename: string,
  value: unknown,
): boolean {
  if (!['browser-timings.json', 'security-audit.json'].includes(filename))
    return true;
  if (
    !object(value) ||
    !count(value.schemaVersion, 1e6) ||
    value.schemaVersion < 1 ||
    !budget(
      value,
      filename === 'browser-timings.json' ? 1024 * 1024 : 128 * 1024,
    )
  )
    return false;
  return (
    value.schemaVersion !== 1 ||
    (filename === 'browser-timings.json'
      ? readBrowserTimings(value) !== null
      : readBrowserSecurityAudit(value) !== null)
  );
}
