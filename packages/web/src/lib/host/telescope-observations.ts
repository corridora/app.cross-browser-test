// Portable CBT observation contract; keep agent and report copies synchronized.

/** Native timing selections. Optional contexts and mutating/profiling modules require explicit selection. */
export interface BrowserTimingOptions {
  element?: boolean; event?: boolean; longtask?: boolean; longAnimationFrame?: boolean;
  softNavigation?: boolean; lifecycle?: boolean; navigation?: boolean; resource?: boolean;
  eventDurationThreshold?: number;
  detailedAttribution?: boolean; childFrames?: boolean; workers?: boolean;
  container?: boolean; selfProfiling?: boolean;
  annotations?: { selector: string; kind: 'element' | 'container' }[];
  videoSelectors?: string[];
}
export type BrowserTimingType = 'element' | 'event' | 'first-input' | 'longtask' | 'long-animation-frame' | 'soft-navigation' | 'interaction-contentful-paint' | 'paint' | 'largest-contentful-paint' | 'navigation' | 'resource' | 'layout-shift' | 'lifecycle' | 'container' | 'video-frame' | 'profile' | 'mark' | 'measure';
export interface BrowserTimingElement { id?: string; tag: string; identifier?: string; resourceKey?: string; }
export interface BrowserTimingRect { x: number; y: number; width: number; height: number; }
export interface BrowserTimingPaint {
  startTime: number; duration: number; interactionId?: number; presentationTime?: number;
  candidate?: { startTime: number; renderTime?: number; loadTime?: number; size: number; element?: BrowserTimingElement; resourceKey?: string; };
}
export interface BrowserTimingProfile {
  sampleInterval: number; samples: { ms: number; stackId?: number }[];
  stacks: { parentId?: number; frameId?: number }[];
  frames: { resourceKey?: string; line?: number; column?: number }[];
  resources: { key: string; origin: string }[]; dropped: number;
}
export interface BrowserTimingRecord {
  id: number; documentId: string; activation: number; entryType: BrowserTimingType;
  name: string; startTime: number; duration: number; values: Record<string, number>;
  navigationId?: string; target?: BrowserTimingElement; rect?: BrowserTimingRect;
  resourceKey?: string; origin?: string;
  paint?: BrowserTimingPaint; initialPaint?: BrowserTimingPaint;
  sources?: { element?: BrowserTimingElement; previousRect?: BrowserTimingRect; currentRect?: BrowserTimingRect }[];
  tasks?: { name: string; containerType: string; resourceKey?: string; containerKey?: string; container?: BrowserTimingElement; containerSource?: 'native-container-id-lookup' }[];
  scripts?: { origin: string; duration: number; forcedStyleAndLayoutDuration?: number; resourceKey?: string; startTime?: number; executionStart?: number; sourceCharPosition?: number; invokerType?: string }[];
  provenance?: Record<string, 'performance-entry' | 'native-paint-snapshot' | 'layout-shift-source' | 'long-task-attribution' | 'script-attribution' | 'video-frame-callback' | 'js-self-profiling'>;
  profile?: BrowserTimingProfile;
}
export interface BrowserTimingModule {
  name: 'annotations' | 'container' | 'self-profiling' | 'video';
  status: 'enabled' | 'unsupported' | 'blocked' | 'unavailable' | 'partial'; count: number; dropped: number;
}
export interface BrowserTimingDocument {
  id: string; timeOrigin: number; initialVisibility: 'visible' | 'hidden'; late: boolean;
  supported: string[]; enabled: string[]; failed: string[]; interactionCount: number | null;
  endTime: number; dropped: number; browserDropped: number; clockUncertaintyMs: number;
  clockMapping?: 'bracketed' | 'epoch-only'; clockOffsetMs?: number;
  context?: 'main-document' | 'child-frame' | 'worker'; contextId?: string;
  initialPrerendering?: boolean; modules?: BrowserTimingModule[];
  observerMs?: number; callbacks?: number; terminal?: 'closed' | 'crashed';
}
export interface BrowserTimingSummary {
  documentId: string; activation: number; status: 'observed' | 'partial' | 'unavailable';
  observedInpMs: number | null; observedInteractions: number; interactionCount: number | null;
  blockingMs: number | null; windowStart: number | null; windowEnd: number;
  sourceIds: number[]; algorithm: 'observed-inp-p98-and-fcp-window-v1' | 'activation-observed-inp-p98-and-fcp-window-v2';
  activationStart?: number; countSource?: 'native-window' | 'retained-only' | 'unavailable';
}
export interface BrowserTimingRoute {
  documentId: string; activation: number; interactionId: number; navigationId?: string;
  startTime: number; endTime: number; boundary: 'next-route' | 'hidden' | 'capture-end';
  status: 'observed' | 'partial' | 'unavailable'; candidateCount: number;
  largestPaintTime: number | null; latencyMs: number | null; sourceIds: number[];
  algorithm: 'matching-interaction-paint-v1';
}
export interface BrowserTimings {
  schemaVersion: 1 | 2; collector: 'performance-observer-v1' | 'performance-observer-v2'; scope: 'main-document' | 'selected-contexts';
  status: 'ready' | 'partial' | 'unavailable'; startedAtEpochMs: number;
  options: BrowserTimingOptions; documents: BrowserTimingDocument[]; entries: BrowserTimingRecord[];
  summaries: BrowserTimingSummary[]; dropped: number; routes?: BrowserTimingRoute[];
  overhead?: { packets: number; observerMs: number; flushMs: number; flushTimeouts: number };
}
/** Explicit passive security modules. No payload execution or additional network requests. */
export interface BrowserSecurityOptions {
  allowedThirdPartyOrigins?: string[];
  sri?: boolean;
  serviceWorkers?: boolean;
  storageKeyNames?: string[];
  suppressRules?: string[];
}
export interface BrowserSecurityFinding {
  rule: string; severity: 'warning' | 'info'; confidence: 'observed' | 'heuristic';
  navigation: number; count: number;
  revision?: 2; fingerprint?: string; suppressed?: boolean;
}
export type BrowserSecurityModuleStatus = 'not-selected' | 'observed' | 'partial' | 'unavailable';
export interface BrowserSecurityAudit {
  schemaVersion: 1 | 2; analyzer: 'passive-browser-v1' | 'passive-browser-v2'; scope: 'observed-main-document';
  status: 'ready' | 'partial' | 'unavailable'; navigations: number; requests: number;
  cookieCount: number; dropped: number; policyViolations: number; policyEnforced: number; policyReportOnly: number;
  cookieAttributes: { secure: number; httpOnly: number; strict: number; lax: number; none: number; session: number };
  coverage: { headers: boolean; cookies: boolean; mixedContent: boolean; policyViolations: boolean };
  findings: BrowserSecurityFinding[];
  ruleRevision?: 2;
  configuration?: { policyFingerprint: string; thirdParty: boolean; allowedOrigins: number; sri: boolean; serviceWorkers: boolean; storageKeyCount: number; suppressedRules: string[] };
  modules?: { thirdParty: BrowserSecurityModuleStatus; sri: BrowserSecurityModuleStatus; serviceWorkers: BrowserSecurityModuleStatus; storage: BrowserSecurityModuleStatus };
  outcomes?: { responseHeaders: number; redirects: number; failedNavigations: number; documents: number; snapshotFailures: number; sensitivePolicyHeaders: number; capture: 'completed' | 'failed' | 'cancelled'; cookieScope: 'final-url'; inventoryScope: 'final-document' };
  policies?: { enforced: number; reportOnly: number; malformed: number; duplicateDirectives: number };
  inventory?: { thirdPartyRequests: number; unapprovedRequests: number; integrityElements: number; integrityMissing: number; integrityInvalid: number; serviceWorkerRegistrations: number; serviceWorkerControllers: number; storageKeys: number; matchedStorageKeys: number };
  overhead?: { headerReads: number; headerReadMs: number; analysisMs: number; snapshotMs: number; snapshotTimeouts: number };
}
export interface BrowserSecurityComparison {
  status: 'comparable' | 'unavailable';
  reason?: 'incompatible-definition' | 'different-options' | 'incomplete-coverage';
  added: string[]; notObserved: string[]; changed: string[]; unchanged: string[];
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
  'container',
  'video-frame',
  'profile',
  'mark',
  'measure',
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
  'interactionCount',
  'annotatedCount',
  'mediaTime',
  'presentedFrames',
  'expectedDisplayTime',
  'taskCount',
  'visible',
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
  'detailedAttribution',
  'childFrames',
  'workers',
  'container',
  'selfProfiling',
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
  'hsts-parse-review': {
    title: 'Review HSTS syntax or repeated fields',
    remediation:
      'Review the first observed HSTS field, duplicate directives and syntax. This does not audit TLS or prove browser enforcement.',
  },
  'csp-parse-review': {
    title: 'Review CSP syntax or duplicate directives',
    remediation:
      'Review bounded CSP parse coverage and first-directive behavior. Separate enforced policies intersect; report-only policies do not block.',
  },
  'permissions-policy-review': {
    title: 'Review Permissions Policy syntax',
    remediation:
      'Review the observed feature allowlist syntax. This heuristic does not validate every feature or browser policy outcome.',
  },
  'third-party-origin': {
    title: 'Request origin is outside the configured policy',
    remediation:
      'Review the explicit exact-origin allowlist. A third-party request is not by itself evidence of compromise.',
  },
  'sri-missing': {
    title: 'Cross-origin script or stylesheet has no integrity metadata',
    remediation:
      'Review Subresource Integrity for eligible external script and stylesheet elements. Presence alone does not verify resource bytes or CORS.',
  },
  'sri-invalid': {
    title: 'No supported integrity metadata token observed',
    remediation:
      'Review integrity syntax and the target resource. This checks metadata shape only; it does not verify the digest against fetched bytes.',
  },
  'service-worker': {
    title: 'Service-worker registration or controller observed',
    remediation:
      'Review the application-specific service-worker lifetime and update policy. A registration is not itself a vulnerability.',
  },
  'storage-key': {
    title: 'Explicitly selected storage key was present',
    remediation:
      'Review whether the selected key belongs in accessible browser storage. Values are never read and a key name does not establish its contents or sensitivity.',
  },
};
export const SECURITY_RULE_IDS: readonly string[] = [
  'http-navigation',
  'hsts-missing',
  'csp-missing',
  'csp-permissive',
  'framing-policy',
  'nosniff-missing',
  'referrer-policy',
  'permissions-policy',
  'cookie-secure',
  'cookie-httponly',
  'mixed-content',
  'csp-violation',
  'hsts-parse-review',
  'csp-parse-review',
  'permissions-policy-review',
  'third-party-origin',
  'sri-missing',
  'sri-invalid',
  'service-worker',
  'storage-key',
];
/** Strict passive security selections; origins/keys are execution config, not retained evidence. */
export function readBrowserSecurityOptions(
  value: unknown,
): boolean | BrowserSecurityOptions | null {
  if (typeof value === 'boolean') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (
    Object.keys(data).some(
      key =>
        ![
          'allowedThirdPartyOrigins',
          'sri',
          'serviceWorkers',
          'storageKeyNames',
          'suppressRules',
        ].includes(key),
    )
  )
    return null;
  const result: BrowserSecurityOptions = {};
  for (const key of ['sri', 'serviceWorkers'] as const) {
    if (data[key] !== undefined) {
      if (typeof data[key] !== 'boolean') return null;
      result[key] = data[key];
    }
  }
  for (const key of [
    'allowedThirdPartyOrigins',
    'storageKeyNames',
    'suppressRules',
  ] as const) {
    const values = data[key];
    if (values === undefined) continue;
    if (
      !Array.isArray(values) ||
      values.length > 32 ||
      !values.every(
        item =>
          typeof item === 'string' &&
          item.length > 0 &&
          item.length <= (key === 'allowedThirdPartyOrigins' ? 256 : 80) &&
          !Array.from(item).some(
            char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
          ),
      )
    )
      return null;
    if (key === 'allowedThirdPartyOrigins') {
      for (const item of values) {
        try {
          const url = new URL(item);
          if (
            !['http:', 'https:'].includes(url.protocol) ||
            url.origin !== item ||
            url.username ||
            url.password
          )
            return null;
        } catch {
          return null;
        }
      }
    }
    if (
      key === 'suppressRules' &&
      values.some(rule => !SECURITY_RULE_IDS.includes(rule))
    )
      return null;
    result[key] = [...new Set(values)].sort();
  }
  return result;
}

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
        ![
          ...TIMING_OPTION_KEYS,
          'eventDurationThreshold',
          'annotations',
          'videoSelectors',
        ].includes(key as (typeof TIMING_OPTION_KEYS)[number]),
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
  if (value.annotations !== undefined) {
    if (!Array.isArray(value.annotations) || value.annotations.length > 16)
      return null;
    result.annotations = [];
    for (const item of value.annotations) {
      if (
        !object(item) ||
        Object.keys(item).some(key => !['selector', 'kind'].includes(key)) ||
        !text(item.selector, 256) ||
        !item.selector.length ||
        !['element', 'container'].includes(String(item.kind))
      )
        return null;
      result.annotations.push({
        selector: item.selector,
        kind: item.kind as 'element' | 'container',
      });
    }
  }
  if (value.videoSelectors !== undefined) {
    if (
      !Array.isArray(value.videoSelectors) ||
      value.videoSelectors.length > 4 ||
      !value.videoSelectors.every(
        selector => text(selector, 256) && selector.length > 0,
      )
    )
      return null;
    result.videoSelectors = [...(value.videoSelectors as string[])];
  }
  return result;
}

/** Derive bounded lab observations, preserving unavailable input and merging blocking overlaps. */
export function summarizeBrowserTimings(
  data: Pick<
    BrowserTimings,
    'documents' | 'entries' | 'dropped' | 'options'
  > & { schemaVersion?: 1 | 2 },
): BrowserTimingSummary[] {
  if (data.schemaVersion === 2) return summarizeActivations(data);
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

const token = (value: unknown, prefix: string) =>
  typeof value === 'string' && new RegExp(`^${prefix}\\d{1,7}$`).test(value);
const origin = (value: unknown): value is string => {
  if (!text(value, 256)) return false;
  if (value === '') return true;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
};
function timingElement(value: unknown): BrowserTimingElement | null {
  if (
    !object(value) ||
    !text(value.tag, 48) ||
    !/^[a-z][a-z0-9-]*$/.test(value.tag) ||
    (value.id !== undefined && !token(value.id, 'e')) ||
    (value.identifier !== undefined && !text(value.identifier, 80)) ||
    (value.resourceKey !== undefined && !token(value.resourceKey, 'r'))
  )
    return null;
  return {
    tag: value.tag,
    ...(value.id !== undefined ? { id: value.id as string } : {}),
    ...(value.identifier !== undefined
      ? { identifier: value.identifier as string }
      : {}),
    ...(value.resourceKey !== undefined
      ? { resourceKey: value.resourceKey as string }
      : {}),
  };
}
function timingRect(value: unknown): BrowserTimingRect | null {
  if (
    !object(value) ||
    !['x', 'y'].every(
      key =>
        typeof value[key] === 'number' &&
        Number.isFinite(value[key]) &&
        Math.abs(value[key] as number) <= 1e7,
    ) ||
    !num(value.width, 1e7) ||
    !num(value.height, 1e7)
  )
    return null;
  return {
    x: value.x as number,
    y: value.y as number,
    width: value.width,
    height: value.height,
  };
}
function timingPaint(value: unknown): BrowserTimingPaint | null {
  if (
    !object(value) ||
    !num(value.startTime) ||
    !num(value.duration) ||
    (value.interactionId !== undefined && !count(value.interactionId, 1e13)) ||
    (value.presentationTime !== undefined && !num(value.presentationTime))
  )
    return null;
  const result: BrowserTimingPaint = {
    startTime: value.startTime,
    duration: value.duration,
    ...(value.interactionId !== undefined
      ? { interactionId: value.interactionId as number }
      : {}),
    ...(value.presentationTime !== undefined
      ? { presentationTime: value.presentationTime as number }
      : {}),
  };
  if (value.candidate !== undefined) {
    const c = value.candidate;
    if (
      !object(c) ||
      !num(c.startTime) ||
      !num(c.size, 1e13) ||
      ['renderTime', 'loadTime'].some(
        key => c[key] !== undefined && !num(c[key]),
      ) ||
      (c.resourceKey !== undefined && !token(c.resourceKey, 'r'))
    )
      return null;
    const element =
      c.element === undefined ? undefined : timingElement(c.element);
    if (element === null) return null;
    result.candidate = {
      startTime: c.startTime,
      size: c.size,
      ...(c.renderTime !== undefined
        ? { renderTime: c.renderTime as number }
        : {}),
      ...(c.loadTime !== undefined ? { loadTime: c.loadTime as number } : {}),
      ...(element ? { element } : {}),
      ...(c.resourceKey !== undefined
        ? { resourceKey: c.resourceKey as string }
        : {}),
    };
  }
  return result;
}
function timingProfile(value: unknown): BrowserTimingProfile | null {
  if (
    !object(value) ||
    !num(value.sampleInterval, 1000) ||
    value.sampleInterval < 10 ||
    !count(value.dropped) ||
    !Array.isArray(value.samples) ||
    value.samples.length > 256 ||
    !Array.isArray(value.stacks) ||
    value.stacks.length > 128 ||
    !Array.isArray(value.frames) ||
    value.frames.length > 64 ||
    !Array.isArray(value.resources) ||
    value.resources.length > 32
  )
    return null;
  const result: BrowserTimingProfile = {
    sampleInterval: value.sampleInterval,
    dropped: value.dropped,
    samples: [],
    stacks: [],
    frames: [],
    resources: [],
  };
  for (const resource of value.resources) {
    if (
      !object(resource) ||
      !token(resource.key, 'r') ||
      !origin(resource.origin) ||
      result.resources.some(v => v.key === resource.key)
    )
      return null;
    result.resources.push({
      key: resource.key as string,
      origin: resource.origin,
    });
  }
  for (const frame of value.frames) {
    if (
      !object(frame) ||
      (frame.resourceKey !== undefined &&
        !result.resources.some(r => r.key === frame.resourceKey)) ||
      ['line', 'column'].some(
        key => frame[key] !== undefined && !count(frame[key], 1e8),
      )
    )
      return null;
    result.frames.push({
      ...(frame.resourceKey !== undefined
        ? { resourceKey: frame.resourceKey as string }
        : {}),
      ...(frame.line !== undefined ? { line: frame.line as number } : {}),
      ...(frame.column !== undefined ? { column: frame.column as number } : {}),
    });
  }
  for (const [index, stack] of value.stacks.entries()) {
    if (
      !object(stack) ||
      (stack.parentId !== undefined &&
        (!count(stack.parentId, 127) || stack.parentId >= index)) ||
      (stack.frameId !== undefined &&
        (!count(stack.frameId, 63) || stack.frameId >= result.frames.length))
    )
      return null;
    result.stacks.push({
      ...(stack.parentId !== undefined
        ? { parentId: stack.parentId as number }
        : {}),
      ...(stack.frameId !== undefined
        ? { frameId: stack.frameId as number }
        : {}),
    });
  }
  for (const sample of value.samples) {
    if (
      !object(sample) ||
      !num(sample.ms) ||
      (sample.stackId !== undefined &&
        (!count(sample.stackId, 127) ||
          sample.stackId >= result.stacks.length)) ||
      (result.samples.length && sample.ms < result.samples.at(-1)!.ms)
    )
      return null;
    result.samples.push({
      ms: sample.ms,
      ...(sample.stackId !== undefined
        ? { stackId: sample.stackId as number }
        : {}),
    });
  }
  return result;
}
function timingDetails(
  entry: Record<string, unknown>,
): Partial<BrowserTimingRecord> | null {
  const result: Partial<BrowserTimingRecord> = {};
  if (entry.resourceKey !== undefined) {
    if (!token(entry.resourceKey, 'r')) return null;
    result.resourceKey = entry.resourceKey as string;
  }
  if (entry.origin !== undefined) {
    if (!origin(entry.origin)) return null;
    result.origin = entry.origin;
  }
  if (entry.rect !== undefined) {
    const rect = timingRect(entry.rect);
    if (!rect) return null;
    result.rect = rect;
  }
  for (const key of ['paint', 'initialPaint'] as const)
    if (entry[key] !== undefined) {
      const paint = timingPaint(entry[key]);
      if (!paint) return null;
      result[key] = paint;
    }
  if (entry.sources !== undefined) {
    if (!Array.isArray(entry.sources) || entry.sources.length > 8) return null;
    result.sources = [];
    for (const source of entry.sources) {
      if (!object(source)) return null;
      const projected: NonNullable<BrowserTimingRecord['sources']>[number] = {};
      if (source.element !== undefined) {
        const element = timingElement(source.element);
        if (!element) return null;
        projected.element = element;
      }
      for (const key of ['previousRect', 'currentRect'] as const)
        if (source[key] !== undefined) {
          const rect = timingRect(source[key]);
          if (!rect) return null;
          projected[key] = rect;
        }
      result.sources.push(projected);
    }
  }
  if (entry.tasks !== undefined) {
    if (!Array.isArray(entry.tasks) || entry.tasks.length > 8) return null;
    result.tasks = [];
    for (const task of entry.tasks) {
      if (
        !object(task) ||
        !text(task.name) ||
        !text(task.containerType) ||
        (task.resourceKey !== undefined && !token(task.resourceKey, 'r'))
      )
        return null;
      const container =
        task.container === undefined
          ? undefined
          : timingElement(task.container);
      if (
        container === null ||
        (task.containerKey !== undefined && !token(task.containerKey, 'c')) ||
        (task.containerSource !== undefined &&
          task.containerSource !== 'native-container-id-lookup')
      )
        return null;
      result.tasks.push({
        ...(container ? { container } : {}),
        ...(task.containerKey !== undefined
          ? { containerKey: task.containerKey as string }
          : {}),
        ...(task.containerSource !== undefined
          ? { containerSource: 'native-container-id-lookup' as const }
          : {}),
        name: task.name,
        containerType: task.containerType,
        ...(task.resourceKey !== undefined
          ? { resourceKey: task.resourceKey as string }
          : {}),
      });
    }
  }
  if (entry.provenance !== undefined) {
    if (!object(entry.provenance) || Object.keys(entry.provenance).length > 80)
      return null;
    result.provenance = {};
    for (const [key, value] of Object.entries(entry.provenance)) {
      if (
        ![
          ...TIMING_NUMBERS,
          'target',
          'rect',
          'sources',
          'tasks',
          'scripts',
          'paint',
          'initialPaint',
          'resourceKey',
          'profile',
        ].includes(key) ||
        ![
          'performance-entry',
          'native-paint-snapshot',
          'layout-shift-source',
          'long-task-attribution',
          'script-attribution',
          'video-frame-callback',
          'js-self-profiling',
        ].includes(String(value))
      )
        return null;
      result.provenance[key] = value as NonNullable<
        BrowserTimingRecord['provenance']
      >[string];
    }
  }
  if (entry.profile !== undefined) {
    const profile = timingProfile(entry.profile);
    if (!profile) return null;
    result.profile = profile;
  }
  return result;
}

/** Native activation boundaries; prerender retains the browser's activationStart scalar. */
export function timingActivationBoundary(
  entry: BrowserTimingRecord,
): number | null {
  if (entry.entryType !== 'lifecycle') return null;
  if (entry.name === 'prerender-activation')
    return entry.values.activationStart > 0
      ? entry.values.activationStart
      : entry.startTime;
  return entry.name === 'pageshow' && entry.values.persisted === 1
    ? entry.startTime
    : null;
}

/** Per-activation native count checkpoints; no child/worker aggregate is a page score. */
function summarizeActivations(
  data: Pick<BrowserTimings, 'documents' | 'entries' | 'dropped' | 'options'>,
): BrowserTimingSummary[] {
  const result: BrowserTimingSummary[] = [];
  for (const doc of data.documents) {
    if (doc.context !== 'main-document') continue;
    const all = data.entries.filter(entry => entry.documentId === doc.id);
    for (const activation of [
      ...new Set([0, ...all.map(entry => entry.activation)]),
    ]) {
      const entries = all.filter(entry => entry.activation === activation);
      const opening = entries.find(
        entry => timingActivationBoundary(entry) !== null,
      );
      const begin =
        activation === 0
          ? 0
          : opening
            ? (timingActivationBoundary(opening) ?? undefined)
            : undefined;
      if (begin === undefined) continue;
      const hidden = entries
        .filter(
          entry =>
            entry.entryType === 'lifecycle' &&
            ['hidden', 'pagehide'].includes(entry.name),
        )
        .sort((a, b) => a.startTime - b.startTime)[0];
      const next = all
        .filter(
          entry =>
            entry.activation > activation &&
            timingActivationBoundary(entry) !== null,
        )
        .sort(
          (a, b) => timingActivationBoundary(a)! - timingActivationBoundary(b)!,
        )[0];
      const end = Math.min(
        doc.endTime,
        hidden?.startTime ?? doc.endTime,
        next ? timingActivationBoundary(next)! : doc.endTime,
      );
      const selected = entries.filter(
        entry => entry.startTime >= begin && entry.startTime <= end,
      );
      const baseline = activation === 0 ? 0 : opening?.values.interactionCount;
      const terminal =
        hidden?.values.interactionCount ??
        next?.values.interactionCount ??
        (activation === Math.max(...all.map(entry => entry.activation), 0)
          ? doc.interactionCount
          : null);
      const measuredCount =
        typeof baseline === 'number' &&
        typeof terminal === 'number' &&
        terminal >= baseline
          ? terminal - baseline
          : null;
      const groups = new Map<number, { duration: number; ids: number[] }>();
      for (const entry of selected)
        if (
          ['event', 'first-input'].includes(entry.entryType) &&
          entry.values.interactionId > 0
        ) {
          const previous = groups.get(entry.values.interactionId);
          groups.set(entry.values.interactionId, {
            duration: Math.max(previous?.duration ?? 0, entry.duration),
            ids: [...(previous?.ids ?? []), entry.id],
          });
        }
      const interactions = [...groups.values()].sort(
        (a, b) => b.duration - a.duration,
      );
      const coverage =
        data.dropped > 0 ||
        doc.late ||
        doc.dropped > 0 ||
        doc.browserDropped > 0 ||
        doc.failed.length > 0 ||
        !!doc.terminal ||
        !doc.enabled.includes('lifecycle') ||
        (activation === 0
          ? doc.initialVisibility === 'hidden' ||
            doc.initialPrerendering === true
          : opening?.values.visible !== 1) ||
        entries.some(
          entry =>
            entry.entryType === 'lifecycle' &&
            ((entry.name === 'visible' &&
              entry.startTime > (hidden?.startTime ?? Infinity)) ||
              /^(?:setup|custom-metric)-(?:start|end)$/.test(entry.name)),
        );
      const countValid =
        measuredCount === null || measuredCount >= interactions.length;
      const candidate =
        interactions[Math.floor((measuredCount ?? interactions.length) / 50)];
      const inp =
        !coverage && countValid && doc.enabled.includes('event') && candidate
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
      const segments = selected
        .filter(entry => entry.entryType === 'longtask')
        .map(entry => [
          Math.max(fcp ?? 0, entry.startTime + 50),
          Math.min(end, entry.startTime + entry.duration),
        ])
        .filter(([a, b]) => b > a)
        .sort((a, b) => a[0] - b[0]);
      let blocking = 0,
        last = -1;
      for (const [a, b] of segments) {
        blocking += Math.max(0, b - Math.max(a, last));
        last = Math.max(last, b);
      }
      const canBlock =
        !coverage &&
        fcp !== null &&
        end >= fcp &&
        doc.enabled.includes('longtask');
      result.push({
        documentId: doc.id,
        activation,
        activationStart: begin,
        status:
          coverage || !countValid || (inp !== null && measuredCount === null)
            ? 'partial'
            : inp === null && !canBlock
              ? 'unavailable'
              : 'observed',
        observedInpMs: inp,
        observedInteractions: interactions.length,
        interactionCount: measuredCount,
        blockingMs: canBlock ? blocking : null,
        windowStart: fcp,
        windowEnd: end,
        sourceIds: [
          ...new Set([
            ...interactions.flatMap(v => v.ids),
            ...selected
              .filter(entry =>
                ['paint', 'longtask', 'lifecycle'].includes(entry.entryType),
              )
              .map(entry => entry.id),
          ]),
        ],
        algorithm: 'activation-observed-inp-p98-and-fcp-window-v2',
        countSource:
          measuredCount !== null
            ? 'native-window'
            : interactions.length
              ? 'retained-only'
              : 'unavailable',
      });
    }
  }
  return result;
}

/** Paint-before-URL is linked by native interaction ID, never by a guessed URL/navigation bucket. */
export function summarizeTimingRoutes(
  data: Pick<BrowserTimings, 'documents' | 'entries' | 'dropped'>,
): BrowserTimingRoute[] {
  const result: BrowserTimingRoute[] = [];
  for (const doc of data.documents) {
    const entries = data.entries.filter(entry => entry.documentId === doc.id);
    const routes = entries
      .filter(
        entry =>
          entry.entryType === 'soft-navigation' &&
          entry.values.interactionId > 0,
      )
      .sort((a, b) => a.startTime - b.startTime);
    for (const [index, route] of routes.entries()) {
      if (
        routes.filter(
          other =>
            other.activation === route.activation &&
            other.values.interactionId === route.values.interactionId,
        ).length !== 1
      )
        continue;
      const next = routes
        .slice(index + 1)
        .find(other => other.activation === route.activation);
      const hidden = entries
        .filter(
          entry =>
            entry.activation === route.activation &&
            entry.entryType === 'lifecycle' &&
            ['hidden', 'pagehide'].includes(entry.name) &&
            entry.startTime >= route.startTime,
        )
        .sort((a, b) => a.startTime - b.startTime)[0];
      const end = Math.min(
        doc.endTime,
        next?.startTime ?? doc.endTime,
        hidden?.startTime ?? doc.endTime,
      );
      const boundary =
        hidden && hidden.startTime <= end
          ? 'hidden'
          : next && next.startTime <= end
            ? 'next-route'
            : 'capture-end';
      const matches = entries.filter(
        entry =>
          entry.activation === route.activation &&
          entry.entryType === 'interaction-contentful-paint' &&
          entry.values.interactionId === route.values.interactionId &&
          entry.startTime <= end,
      );
      const paints = [
        ...(route.initialPaint
          ? [{ paint: route.initialPaint, id: route.id }]
          : []),
        ...matches
          .filter(entry => entry.paint)
          .map(entry => ({ paint: entry.paint!, id: entry.id })),
      ].filter(
        value =>
          value.paint.interactionId === route.values.interactionId &&
          value.paint.candidate &&
          value.paint.startTime <= end,
      );
      paints.sort(
        (a, b) =>
          b.paint.candidate!.size - a.paint.candidate!.size ||
          b.paint.candidate!.startTime - a.paint.candidate!.startTime,
      );
      const candidate = paints[0]?.paint.candidate;
      const time = candidate
        ? candidate.renderTime || candidate.startTime
        : null;
      const partial =
        data.dropped > 0 ||
        doc.dropped > 0 ||
        doc.browserDropped > 0 ||
        doc.failed.length > 0 ||
        doc.late ||
        !!doc.terminal ||
        boundary === 'capture-end';
      result.push({
        documentId: doc.id,
        activation: route.activation,
        interactionId: route.values.interactionId,
        ...(route.navigationId ? { navigationId: route.navigationId } : {}),
        startTime: route.startTime,
        endTime: end,
        boundary,
        status: !candidate ? 'unavailable' : partial ? 'partial' : 'observed',
        candidateCount: new Set(
          paints.map(
            value =>
              `${value.paint.startTime}:${value.paint.candidate!.startTime}:${value.paint.candidate!.size}`,
          ),
        ).size,
        largestPaintTime: time,
        latencyMs:
          time !== null && time >= route.startTime
            ? time - route.startTime
            : null,
        sourceIds: [...new Set([route.id, ...paints.map(value => value.id)])],
        algorithm: 'matching-interaction-paint-v1',
      });
    }
  }
  return result;
}

/** Validate known schemas and reconstruct explicit fields only, never arbitrary uploaded objects. */
export function readBrowserTimings(value: unknown): BrowserTimings | null {
  if (
    !object(value) ||
    !budget(value, 1024 * 1024) ||
    !(
      (value.schemaVersion === 1 &&
        value.collector === 'performance-observer-v1' &&
        value.scope === 'main-document') ||
      (value.schemaVersion === 2 &&
        value.collector === 'performance-observer-v2' &&
        value.scope === 'selected-contexts')
    ) ||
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
  const v2 = value.schemaVersion === 2;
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
    if (
      v2 &&
      (!['main-document', 'child-frame', 'worker'].includes(
        String(doc.context),
      ) ||
        !text(doc.contextId, 16) ||
        !/^[fw]\d+$/.test(doc.contextId) ||
        typeof doc.initialPrerendering !== 'boolean' ||
        !num(doc.observerMs) ||
        !count(doc.callbacks) ||
        (doc.terminal !== undefined &&
          !['closed', 'crashed'].includes(String(doc.terminal))) ||
        (doc.modules !== undefined &&
          (!Array.isArray(doc.modules) || doc.modules.length > 4)))
    )
      return null;
    const modules: NonNullable<BrowserTimings['documents'][number]['modules']> =
      [];
    if (v2 && Array.isArray(doc.modules))
      for (const module of doc.modules) {
        if (
          !object(module) ||
          !['annotations', 'container', 'self-profiling', 'video'].includes(
            String(module.name),
          ) ||
          ![
            'enabled',
            'unsupported',
            'blocked',
            'unavailable',
            'partial',
          ].includes(String(module.status)) ||
          !count(module.count) ||
          !count(module.dropped)
        )
          return null;
        modules.push({
          name: module.name as (typeof modules)[number]['name'],
          status: module.status as (typeof modules)[number]['status'],
          count: module.count,
          dropped: module.dropped,
        });
      }
    documents.push({
      ...(v2
        ? {
            context: doc.context as 'main-document' | 'child-frame' | 'worker',
            contextId: doc.contextId as string,
            initialPrerendering: doc.initialPrerendering as boolean,
            observerMs: doc.observerMs as number,
            callbacks: doc.callbacks as number,
            modules,
            ...(doc.terminal
              ? { terminal: doc.terminal as 'closed' | 'crashed' }
              : {}),
          }
        : {}),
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
    const details = v2 ? timingDetails(entry) : {};
    if (details === null) return null;
    const scripts: NonNullable<BrowserTimingRecord['scripts']> = [];
    if (entry.scripts !== undefined) {
      if (!Array.isArray(entry.scripts) || entry.scripts.length > (v2 ? 8 : 4))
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
        if (
          v2 &&
          ((script.resourceKey !== undefined &&
            !token(script.resourceKey, 'r')) ||
            ['startTime', 'executionStart', 'sourceCharPosition'].some(
              key => script[key] !== undefined && !num(script[key], 1e13),
            ) ||
            (script.invokerType !== undefined && !text(script.invokerType, 80)))
        )
          return null;
        scripts.push({
          ...(v2
            ? {
                ...(script.resourceKey !== undefined
                  ? { resourceKey: script.resourceKey as string }
                  : {}),
                ...(script.startTime !== undefined
                  ? { startTime: script.startTime as number }
                  : {}),
                ...(script.executionStart !== undefined
                  ? { executionStart: script.executionStart as number }
                  : {}),
                ...(script.sourceCharPosition !== undefined
                  ? { sourceCharPosition: script.sourceCharPosition as number }
                  : {}),
                ...(script.invokerType !== undefined
                  ? { invokerType: script.invokerType as string }
                  : {}),
              }
            : {}),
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
      ...details,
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
              ...(v2 && token(target.resourceKey, 'r')
                ? { resourceKey: target.resourceKey as string }
                : {}),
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
    schemaVersion: v2 ? 2 : 1,
    collector: v2 ? 'performance-observer-v2' : 'performance-observer-v1',
    scope: v2 ? 'selected-contexts' : 'main-document',
    status: value.status as BrowserTimings['status'],
    startedAtEpochMs: value.startedAtEpochMs,
    options,
    documents,
    entries,
    summaries: [],
    dropped: value.dropped,
  };
  result.summaries = summarizeBrowserTimings(result);
  if (v2) {
    result.routes = summarizeTimingRoutes(result);
    const overhead = value.overhead;
    if (overhead !== undefined) {
      if (
        !object(overhead) ||
        !count(overhead.packets) ||
        !num(overhead.observerMs) ||
        !num(overhead.flushMs) ||
        !count(overhead.flushTimeouts)
      )
        return null;
      result.overhead = {
        packets: overhead.packets,
        observerMs: overhead.observerMs,
        flushMs: overhead.flushMs,
        flushTimeouts: overhead.flushTimeouts,
      };
    }
  }
  return result;
}

/** Security output intentionally contains no cookie values, header policies, URLs or source text. */
export function readBrowserSecurityAudit(
  value: unknown,
): BrowserSecurityAudit | null {
  if (
    !object(value) ||
    !budget(value, 128 * 1024) ||
    !(
      (value.schemaVersion === 1 && value.analyzer === 'passive-browser-v1') ||
      (value.schemaVersion === 2 && value.analyzer === 'passive-browser-v2')
    ) ||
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
  const v2 = value.schemaVersion === 2;
  let configuration: BrowserSecurityAudit['configuration'];
  let modules: BrowserSecurityAudit['modules'];
  let outcomes: BrowserSecurityAudit['outcomes'];
  let policies: BrowserSecurityAudit['policies'];
  let inventory: BrowserSecurityAudit['inventory'];
  let overhead: BrowserSecurityAudit['overhead'];
  if (v2) {
    const config = value.configuration;
    if (
      value.ruleRevision !== 2 ||
      !object(config) ||
      typeof config.policyFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(config.policyFingerprint) ||
      !['thirdParty', 'sri', 'serviceWorkers'].every(
        key => typeof config[key] === 'boolean',
      ) ||
      !count(config.allowedOrigins, 32) ||
      !count(config.storageKeyCount, 32) ||
      !Array.isArray(config.suppressedRules) ||
      config.suppressedRules.length > 32 ||
      !config.suppressedRules.every(
        rule => typeof rule === 'string' && SECURITY_RULE_IDS.includes(rule),
      ) ||
      new Set(config.suppressedRules).size !== config.suppressedRules.length
    )
      return null;
    configuration = {
      policyFingerprint: config.policyFingerprint,
      thirdParty: config.thirdParty as boolean,
      sri: config.sri as boolean,
      serviceWorkers: config.serviceWorkers as boolean,
      allowedOrigins: config.allowedOrigins,
      storageKeyCount: config.storageKeyCount,
      suppressedRules: [...config.suppressedRules].sort(),
    };
    const selectedModules = value.modules;
    if (
      !object(selectedModules) ||
      !['thirdParty', 'sri', 'serviceWorkers', 'storage'].every(key =>
        ['not-selected', 'observed', 'partial', 'unavailable'].includes(
          String(selectedModules[key]),
        ),
      )
    )
      return null;
    modules = Object.fromEntries(
      ['thirdParty', 'sri', 'serviceWorkers', 'storage'].map(key => [
        key,
        selectedModules[key],
      ]),
    ) as NonNullable<BrowserSecurityAudit['modules']>;
    const moduleSelections = {
      thirdParty: configuration.thirdParty,
      sri: configuration.sri,
      serviceWorkers: configuration.serviceWorkers,
      storage: configuration.storageKeyCount > 0,
    };
    if (
      Object.entries(moduleSelections).some(
        ([key, selected]) =>
          selected ===
          (modules![key as keyof typeof moduleSelections] === 'not-selected'),
      )
    )
      return null;
    const fields = <T>(data: unknown, keys: string[], max = 1e9): T | null =>
      !object(data) || !keys.every(key => count(data[key], max))
        ? null
        : (Object.fromEntries(keys.map(key => [key, data[key]])) as T);
    const rawOutcomes = value.outcomes;
    const counts = fields<
      Omit<
        NonNullable<BrowserSecurityAudit['outcomes']>,
        'cookieScope' | 'inventoryScope' | 'capture'
      >
    >(rawOutcomes, [
      'responseHeaders',
      'redirects',
      'failedNavigations',
      'documents',
      'snapshotFailures',
      'sensitivePolicyHeaders',
    ]);
    if (
      !counts ||
      !object(rawOutcomes) ||
      !['completed', 'failed', 'cancelled'].includes(
        String(rawOutcomes.capture),
      ) ||
      rawOutcomes.cookieScope !== 'final-url' ||
      rawOutcomes.inventoryScope !== 'final-document' ||
      counts.responseHeaders > value.navigations ||
      counts.redirects > value.navigations ||
      counts.failedNavigations > value.navigations ||
      counts.documents > 64 ||
      counts.sensitivePolicyHeaders > 8
    )
      return null;
    outcomes = {
      ...counts,
      capture: rawOutcomes.capture as 'completed' | 'failed' | 'cancelled',
      cookieScope: 'final-url',
      inventoryScope: 'final-document',
    };
    policies =
      fields(value.policies, [
        'enforced',
        'reportOnly',
        'malformed',
        'duplicateDirectives',
      ]) ?? undefined;
    inventory =
      fields(value.inventory, [
        'thirdPartyRequests',
        'unapprovedRequests',
        'integrityElements',
        'integrityMissing',
        'integrityInvalid',
        'serviceWorkerRegistrations',
        'serviceWorkerControllers',
        'storageKeys',
        'matchedStorageKeys',
      ]) ?? undefined;
    if (
      !policies ||
      !inventory ||
      inventory.unapprovedRequests > inventory.thirdPartyRequests ||
      inventory.integrityMissing + inventory.integrityInvalid >
        inventory.integrityElements ||
      inventory.serviceWorkerRegistrations > 64 ||
      inventory.serviceWorkerControllers > 1 ||
      inventory.storageKeys > 256 ||
      inventory.matchedStorageKeys > inventory.storageKeys
    )
      return null;
    if (
      !object(value.overhead) ||
      !['headerReads', 'snapshotTimeouts'].every(key =>
        count((value.overhead as Record<string, unknown>)[key]),
      ) ||
      !['headerReadMs', 'analysisMs', 'snapshotMs'].every(key =>
        num((value.overhead as Record<string, unknown>)[key]),
      )
    )
      return null;
    overhead = {
      headerReads: value.overhead.headerReads as number,
      headerReadMs: value.overhead.headerReadMs as number,
      analysisMs: value.overhead.analysisMs as number,
      snapshotMs: value.overhead.snapshotMs as number,
      snapshotTimeouts: value.overhead.snapshotTimeouts as number,
    };
  }
  if (
    v2 &&
    Object.values(value.cookieAttributes).some(
      attribute =>
        typeof attribute !== 'number' || attribute > Number(value.cookieCount),
    )
  )
    return null;
  const status: BrowserSecurityAudit['status'] =
    v2 && value.navigations === 0
      ? 'unavailable'
      : v2 &&
          value.status === 'ready' &&
          (value.dropped > 0 ||
            outcomes!.capture !== 'completed' ||
            outcomes!.failedNavigations > 0 ||
            outcomes!.snapshotFailures > 0 ||
            outcomes!.sensitivePolicyHeaders > 0 ||
            !Object.values(value.coverage).every(Boolean) ||
            Object.values(modules!).some(module =>
              ['partial', 'unavailable'].includes(module),
            ))
        ? 'partial'
        : (value.status as BrowserSecurityAudit['status']);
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
    if (
      v2 &&
      ((finding.revision !== undefined && finding.revision !== 2) ||
        (finding.fingerprint !== undefined &&
          finding.fingerprint !== `security-v2:${finding.rule}`) ||
        (finding.suppressed !== undefined &&
          typeof finding.suppressed !== 'boolean'))
    )
      return null;
    findings.push({
      ...(v2
        ? {
            revision: 2 as const,
            fingerprint: `security-v2:${finding.rule}`,
            suppressed: configuration!.suppressedRules.includes(finding.rule),
          }
        : {}),
      rule: finding.rule,
      severity: finding.severity as 'warning' | 'info',
      confidence: finding.confidence as 'observed' | 'heuristic',
      navigation: finding.navigation,
      count: finding.count,
    });
  }
  return {
    schemaVersion: v2 ? 2 : 1,
    analyzer: v2 ? 'passive-browser-v2' : 'passive-browser-v1',
    ...(v2
      ? {
          ruleRevision: 2 as const,
          configuration,
          modules,
          outcomes,
          policies,
          inventory,
          overhead,
        }
      : {}),
    scope: 'observed-main-document',
    status,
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
    (value.schemaVersion !== 1 && value.schemaVersion !== 2) ||
    (filename === 'browser-timings.json'
      ? readBrowserTimings(value) !== null
      : readBrowserSecurityAudit(value) !== null)
  );
}

/** Compare authorized snapshots offline; an absent observation is not proof that a defect was fixed. */
export function compareBrowserSecurityAudits(
  before: unknown,
  after: unknown,
): BrowserSecurityComparison {
  const first = readBrowserSecurityAudit(before),
    second = readBrowserSecurityAudit(after);
  const empty = { added: [], notObserved: [], changed: [], unchanged: [] };
  if (
    !first ||
    !second ||
    first.schemaVersion !== 2 ||
    second.schemaVersion !== 2 ||
    first.ruleRevision !== second.ruleRevision
  )
    return {
      status: 'unavailable',
      reason: 'incompatible-definition',
      ...empty,
    };
  if (
    first.configuration!.policyFingerprint !==
    second.configuration!.policyFingerprint
  )
    return { status: 'unavailable', reason: 'different-options', ...empty };
  const complete = (audit: BrowserSecurityAudit) =>
    audit.status === 'ready' &&
    audit.outcomes!.capture === 'completed' &&
    !audit.dropped &&
    Object.values(audit.coverage).every(Boolean) &&
    Object.values(audit.modules!).every(state =>
      ['observed', 'not-selected'].includes(state),
    ) &&
    !audit.outcomes!.failedNavigations &&
    !audit.outcomes!.snapshotFailures &&
    !audit.outcomes!.sensitivePolicyHeaders;
  if (!complete(first) || !complete(second))
    return { status: 'unavailable', reason: 'incomplete-coverage', ...empty };
  const counts = (audit: BrowserSecurityAudit) => {
    const map = new Map<string, number>();
    for (const finding of audit.findings)
      if (!finding.suppressed)
        map.set(
          finding.fingerprint!,
          (map.get(finding.fingerprint!) ?? 0) + finding.count,
        );
    return map;
  };
  const left = counts(first),
    right = counts(second),
    result: BrowserSecurityComparison = { status: 'comparable', ...empty };
  for (const id of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    if (!left.has(id)) result.added.push(id);
    else if (!right.has(id)) result.notObserved.push(id);
    else if (left.get(id) !== right.get(id)) result.changed.push(id);
    else result.unchanged.push(id);
  }
  return result;
}
