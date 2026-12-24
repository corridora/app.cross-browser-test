import crypto from 'node:crypto';
import type { BrowserContext, Page, Request, Response } from 'playwright';
import {
  readBrowserSecurityAudit,
  readBrowserSecurityOptions,
} from './captureObservations.js';
import type {
  BrowserSecurityAudit,
  BrowserSecurityFinding,
  BrowserSecurityOptions,
} from './types.js';

const HEADER_NAMES = [
  'strict-transport-security',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'content-type',
];
interface HeaderObservation {
  navigation: number;
  https: boolean;
  headers: Record<string, string[]>;
  excluded?: readonly string[];
}
interface ParsedPolicies {
  policies: Map<string, string[]>[];
  malformed: number;
  duplicates: number;
  incomplete: boolean;
}
function parseCsp(fields: string[]): ParsedPolicies {
  const output: ParsedPolicies = {
    policies: [],
    malformed: 0,
    duplicates: 0,
    incomplete: false,
  };
  const serialized = fields.flatMap(field => field.split(','));
  if (serialized.length > 16) output.incomplete = true;
  for (const text of serialized.slice(0, 16)) {
    const directives = new Map<string, string[]>();
    const segments = text.split(';');
    if (segments.length > 64) output.incomplete = true;
    for (const segment of segments.slice(0, 64)) {
      if (!segment.trim()) continue;
      const [raw, ...tokens] = segment.trim().split(/[\t ]+/),
        name = raw.toLowerCase();
      if (
        !/^[a-z0-9-]+$/.test(name) ||
        tokens.length > 256 ||
        tokens.some(
          token =>
            token.length > 2048 ||
            Array.from(token).some(
              char => char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126,
            ),
        )
      ) {
        output.malformed++;
        continue;
      }
      if (directives.has(name)) {
        output.duplicates++;
        continue;
      }
      directives.set(name, tokens);
    }
    if (directives.size) output.policies.push(directives);
  }
  return output;
}
/** Linear bounded syntax hint; avoid backtracking over untrusted allowlist whitespace. */
function permissionsSyntax(value: string): boolean {
  if (value.length > 8192) return false;
  for (const declaration of value.split(',')) {
    const text = declaration.trim(),
      prefix = /^[a-z][a-z0-9-]*[ \t]*=[ \t]*/.exec(text);
    if (!prefix) return false;
    const body = text.slice(prefix[0].length);
    if (body === '*') continue;
    if (!body.startsWith('(') || !body.endsWith(')')) return false;
    const inner = body.slice(1, -1);
    let index = 0;
    while (index < inner.length) {
      while (inner[index] === ' ' || inner[index] === '\t') index++;
      if (index === inner.length) break;
      if (inner[index] === '"') {
        const end = inner.indexOf('"', index + 1);
        if (
          end < 0 ||
          Array.from(inner.slice(index + 1, end)).some(
            char => char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126,
          )
        )
          return false;
        index = end + 1;
      } else {
        const start = index;
        while (
          index < inner.length &&
          inner[index] !== ' ' &&
          inner[index] !== '\t'
        )
          index++;
        if (!['self', 'src'].includes(inner.slice(start, index))) return false;
      }
      if (index < inner.length && inner[index] !== ' ' && inner[index] !== '\t')
        return false;
    }
  }
  return true;
}
/** Bounded policy interpretation. Multiple CSP policies intersect; heuristics never prove effective permissions. */
export function analyzeSecurityPolicies(observation: HeaderObservation): {
  findings: BrowserSecurityFinding[];
  policies: NonNullable<BrowserSecurityAudit['policies']>;
  incomplete: boolean;
} {
  const { headers, navigation, https } = observation,
    findings: BrowserSecurityFinding[] = [];
  const excluded = new Set(observation.excluded ?? []),
    can = (...names: string[]) => names.every(name => !excluded.has(name));
  const add = (
    rule: string,
    severity: 'warning' | 'info' = 'warning',
    confidence: 'observed' | 'heuristic' = 'observed',
  ) => findings.push({ rule, severity, confidence, navigation, count: 1 });
  const get = (name: string) =>
    excluded.has(name) ? [] : (headers[name] ?? []);
  if (!https) add('http-navigation');
  else if (can('strict-transport-security')) {
    const fields = get('strict-transport-security'),
      segments = (fields[0] ?? '')
        .split(';')
        .map(value => value.trim())
        .filter(Boolean);
    const ages = segments.filter(value => /^max-age\b/i.test(value)),
      age =
        ages.length === 1
          ? /^max-age\s*=\s*(?:"(\d+)"|(\d+))$/i.exec(ages[0])
          : null;
    if (!age || !/[1-9]/.test(age[1] ?? age[2] ?? '')) add('hsts-missing');
    if (
      fields.length > 1 ||
      (fields.length > 0 &&
        (!age ||
          segments.some(
            value =>
              !/^max-age\b/i.test(value) &&
              !/^(?:includesubdomains|preload)$/i.test(value),
          )))
    )
      add('hsts-parse-review', 'info', 'heuristic');
  }
  if (
    can('x-content-type-options') &&
    !get('x-content-type-options').some(
      value => value.trim().toLowerCase() === 'nosniff',
    )
  )
    add('nosniff-missing');
  if (can('referrer-policy')) {
    const valid = [
      'no-referrer',
      'no-referrer-when-downgrade',
      'same-origin',
      'origin',
      'strict-origin',
      'origin-when-cross-origin',
      'strict-origin-when-cross-origin',
      'unsafe-url',
    ];
    const tokens = get('referrer-policy')
      .flatMap(value =>
        value
          .toLowerCase()
          .split(',')
          .map(value => value.trim()),
      )
      .filter(value => valid.includes(value));
    if (
      ![
        'no-referrer',
        'same-origin',
        'strict-origin',
        'strict-origin-when-cross-origin',
      ].includes(tokens.at(-1) ?? '')
    )
      add('referrer-policy', 'info', 'heuristic');
  }
  if (can('permissions-policy')) {
    const fields = get('permissions-policy');
    if (!fields.length) add('permissions-policy', 'info');
    // Deliberately a syntax hint, not a complete Structured Fields/feature-policy evaluator.
    else if (fields.some(value => !permissionsSyntax(value)))
      add('permissions-policy-review', 'info', 'heuristic');
  }
  const enforced = parseCsp(get('content-security-policy')),
    report = parseCsp(get('content-security-policy-report-only'));
  const policies = {
    enforced: enforced.policies.length,
    reportOnly: report.policies.length,
    malformed: enforced.malformed + report.malformed,
    duplicateDirectives: enforced.duplicates + report.duplicates,
  };
  if (
    policies.malformed ||
    policies.duplicateDirectives ||
    enforced.incomplete ||
    report.incomplete
  )
    add('csp-parse-review', 'info', 'heuristic');
  const html =
    can('content-type') &&
    get('content-type').some(value =>
      /^\s*(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(value),
    );
  if (html && can('content-security-policy')) {
    if (!enforced.policies.length) add('csp-missing');
    if (
      enforced.policies.some(policy => {
        const script =
          policy.get('script-src') ?? policy.get('default-src') ?? [];
        const elements = policy.get('script-src-elem') ?? script;
        const inline = (tokens: string[]) =>
          tokens.some(token => token.toLowerCase() === "'unsafe-inline'") &&
          !tokens.some(token =>
            /^'(?:nonce-[a-zA-Z0-9+/_-]+=*|sha(?:256|384|512)-[a-zA-Z0-9+/_-]+=*)'$/i.test(
              token,
            ),
          );
        return (
          script.some(token => token.toLowerCase() === "'unsafe-eval'") ||
          inline(elements) ||
          inline(policy.get('script-src-attr') ?? script)
        );
      })
    )
      add('csp-permissive', 'info', 'heuristic');
  }
  if (html && can('content-security-policy', 'x-frame-options')) {
    const framed =
      enforced.policies.some(policy => {
        const sources = policy.get('frame-ancestors');
        return sources && sources.length > 0 && !sources.includes('*');
      }) ||
      (get('x-frame-options').length === 1 &&
        /^(?:deny|sameorigin)$/i.test(get('x-frame-options')[0].trim()));
    if (!framed) add('framing-policy', 'info', 'heuristic');
  }
  return {
    findings,
    policies,
    incomplete: enforced.incomplete || report.incomplete,
  };
}
/** Existing header-only entry point remains compatible. */
export function analyzeSecurityHeaders(
  observation: HeaderObservation,
): BrowserSecurityFinding[] {
  return analyzeSecurityPolicies(observation).findings;
}

/** Runs after native measurement, reading selected names/metadata only. Never reads storage values or starts workers. */
function securitySnapshot(options: BrowserSecurityOptions) {
  const output = {
    documents: 1,
    timeOrigin: performance.timeOrigin,
    integrityElements: 0,
    integrityMissing: 0,
    integrityInvalid: 0,
    serviceWorkerRegistrations: 0,
    serviceWorkerControllers: 0,
    storageKeys: 0,
    matchedStorageKeys: 0,
    sri: 'not-selected',
    serviceWorkers: 'not-selected',
    storage: 'not-selected',
    dropped: 0,
  };
  const snapshot = async () => {
    if (options.sri) {
      output.sri = 'observed';
      const nodes = document.querySelectorAll(
        'script[src],link[rel~="stylesheet"][href]',
      );
      if (nodes.length > 512) {
        output.dropped += nodes.length - 512;
        output.sri = 'partial';
      }
      for (const node of Array.from(nodes).slice(0, 512)) {
        const raw =
          node.getAttribute(node.tagName === 'SCRIPT' ? 'src' : 'href') ?? '';
        let url: URL;
        try {
          url = new URL(raw, document.baseURI);
        } catch {
          continue;
        }
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.origin === location.origin
        )
          continue;
        output.integrityElements++;
        const metadata = node.getAttribute('integrity')?.trim() ?? '';
        if (!metadata) output.integrityMissing++;
        else if (
          metadata.length > 2048 ||
          !metadata.split(/\s+/).some(token => {
            const match =
              /^sha(256|384|512)-([a-zA-Z0-9+/_-]+)(={0,2})(?:\?[^\s]*)?$/.exec(
                token,
              );
            if (!match) return false;
            const shape = {
              '256': [43, '='],
              '384': [64, ''],
              '512': [86, '=='],
            }[match[1]];
            return (
              !!shape &&
              match[2].length === shape[0] &&
              (!match[3] || match[3] === shape[1])
            );
          })
        )
          output.integrityInvalid++;
      }
    }
    if (options.storageKeyNames?.length) {
      output.storage = 'observed';
      for (const kind of ['localStorage', 'sessionStorage'] as const) {
        try {
          const storage = window[kind],
            length = storage.length;
          const limit = Math.max(0, 256 - output.storageKeys);
          if (length > limit) {
            output.dropped += length - limit;
            output.storage = 'partial';
          }
          for (let index = 0; index < Math.min(length, limit); index++) {
            const key = storage.key(index);
            output.storageKeys++;
            if (key !== null && options.storageKeyNames.includes(key))
              output.matchedStorageKeys++;
          }
        } catch {
          output.storage = 'partial';
          output.dropped++;
        }
      }
    }
    if (options.serviceWorkers) {
      output.serviceWorkers = 'unavailable';
      if ('serviceWorker' in navigator) {
        try {
          const registrations =
            await navigator.serviceWorker.getRegistrations();
          output.serviceWorkerRegistrations = Math.min(
            64,
            registrations.length,
          );
          output.serviceWorkerControllers = Number(
            !!navigator.serviceWorker.controller,
          );
          output.serviceWorkers =
            registrations.length > 64 ? 'partial' : 'observed';
          output.dropped += Math.max(0, registrations.length - 64);
        } catch {
          output.serviceWorkers = 'partial';
          output.dropped++;
        }
      }
    }
    return output;
  };
  return snapshot();
}

/** Passive capture only: no scans, extra network calls, policy rewriting, storage values or attack payloads. */
export class BrowserSecurityCollector {
  readonly result: BrowserSecurityAudit;
  private context?: BrowserContext;
  private page?: Page;
  private observations: HeaderObservation[] = [];
  private pending = new Set<Promise<void>>();
  private stopped = false;
  private stopping?: Promise<BrowserSecurityAudit>;
  private documents = new Set<string>();
  private requestNavigation = new WeakMap<Request, number>();
  private listener?: (response: Response) => void;
  private requestListener?: (request: Request) => void;
  private failedListener?: (request: Request) => void;
  private closeListener?: () => void;
  private options: BrowserSecurityOptions;
  private sensitiveHeaders: string[];
  constructor(
    sensitiveHeaders: readonly string[] = [],
    options: boolean | BrowserSecurityOptions = true,
  ) {
    const selected = readBrowserSecurityOptions(options);
    if (selected === null) throw new Error('Invalid passive security options.');
    this.options = typeof selected === 'object' ? selected : {};
    this.sensitiveHeaders = [
      ...new Set(sensitiveHeaders.map(name => name.toLowerCase())),
    ].sort();
    this.result = {
      schemaVersion: 2,
      analyzer: 'passive-browser-v2',
      scope: 'observed-main-document',
      ruleRevision: 2,
      status: 'unavailable',
      navigations: 0,
      requests: 0,
      cookieCount: 0,
      dropped: 0,
      policyViolations: 0,
      policyEnforced: 0,
      policyReportOnly: 0,
      cookieAttributes: {
        secure: 0,
        httpOnly: 0,
        strict: 0,
        lax: 0,
        none: 0,
        session: 0,
      },
      coverage: {
        headers: false,
        cookies: false,
        mixedContent: false,
        policyViolations: false,
      },
      findings: [],
      configuration: {
        policyFingerprint: crypto
          .createHash('sha256')
          .update(
            JSON.stringify({
              options: this.options,
              sensitiveHeaders: this.sensitiveHeaders,
            }),
          )
          .digest('hex'),
        thirdParty: this.options.allowedThirdPartyOrigins !== undefined,
        allowedOrigins: this.options.allowedThirdPartyOrigins?.length ?? 0,
        sri: this.options.sri === true,
        serviceWorkers: this.options.serviceWorkers === true,
        storageKeyCount: this.options.storageKeyNames?.length ?? 0,
        suppressedRules: this.options.suppressRules ?? [],
      },
      modules: {
        thirdParty:
          this.options.allowedThirdPartyOrigins !== undefined
            ? 'observed'
            : 'not-selected',
        sri: this.options.sri ? 'unavailable' : 'not-selected',
        serviceWorkers: this.options.serviceWorkers
          ? 'unavailable'
          : 'not-selected',
        storage: this.options.storageKeyNames?.length
          ? 'unavailable'
          : 'not-selected',
      },
      outcomes: {
        responseHeaders: 0,
        redirects: 0,
        failedNavigations: 0,
        documents: 0,
        snapshotFailures: 0,
        sensitivePolicyHeaders: HEADER_NAMES.filter(name =>
          this.sensitiveHeaders.includes(name),
        ).length,
        capture: 'completed',
        cookieScope: 'final-url',
        inventoryScope: 'final-document',
      },
      policies: {
        enforced: 0,
        reportOnly: 0,
        malformed: 0,
        duplicateDirectives: 0,
      },
      inventory: {
        thirdPartyRequests: 0,
        unapprovedRequests: 0,
        integrityElements: 0,
        integrityMissing: 0,
        integrityInvalid: 0,
        serviceWorkerRegistrations: 0,
        serviceWorkerControllers: 0,
        storageKeys: 0,
        matchedStorageKeys: 0,
      },
      overhead: {
        headerReads: 0,
        headerReadMs: 0,
        analysisMs: 0,
        snapshotMs: 0,
        snapshotTimeouts: 0,
      },
    };
  }
  private add(
    rule: string,
    navigation: number,
    confidence: 'observed' | 'heuristic' = 'observed',
    severity: 'warning' | 'info' = 'warning',
    count = 1,
  ): void {
    if (!count) return;
    const existing = this.result.findings.find(
      finding =>
        finding.rule === rule &&
        finding.navigation === navigation &&
        finding.confidence === confidence,
    );
    if (existing) {
      existing.count += count;
      return;
    }
    if (this.result.findings.length >= 256) {
      this.result.dropped++;
      return;
    }
    this.result.findings.push({
      rule,
      navigation,
      confidence,
      severity,
      count,
      revision: 2,
      fingerprint: `security-v2:${rule}`,
      suppressed: this.options.suppressRules?.includes(rule) ?? false,
    });
  }
  /** Attach before navigation. Header interpretation and optional DOM inventory wait until after native measurements. */
  async start(context: BrowserContext, page: Page): Promise<void> {
    this.context = context;
    this.page = page;
    const binding = `__cbt_policy_${crypto.randomUUID().replaceAll('-', '')}`;
    const eventsAllowed = !this.sensitiveHeaders.some(name =>
      [
        'content-security-policy',
        'content-security-policy-report-only',
      ].includes(name),
    );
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
        supported?: unknown;
        violation?: unknown;
        disposition?: unknown;
        truncated?: unknown;
        document?: unknown;
      };
      if (
        typeof data.document === 'string' &&
        /^\d+(?:\.\d+)?$/.test(data.document) &&
        this.documents.size < 64
      )
        this.documents.add(data.document);
      if (data.truncated === true) this.result.dropped++;
      if (data.supported === true) this.result.coverage.policyViolations = true;
      if (
        eventsAllowed &&
        data.violation === true &&
        ['enforce', 'report'].includes(String(data.disposition)) &&
        this.result.policyViolations < 16384
      ) {
        this.result.policyViolations++;
        if (data.disposition === 'enforce') this.result.policyEnforced++;
        else this.result.policyReportOnly++;
        this.add('csp-violation', this.result.navigations, 'observed', 'info');
      }
    });
    await context.addInitScript(
      ({ name, eventsAllowed }) => {
        if (window.top !== window || !/^https?:$/.test(location.protocol))
          return;
        const send = (
          globalThis as unknown as Record<
            string,
            (value: unknown) => Promise<void>
          >
        )[name];
        void send({
          supported:
            eventsAllowed &&
            typeof SecurityPolicyViolationEvent !== 'undefined',
          document: String(performance.timeOrigin),
        }).catch(() => undefined);
        if (!eventsAllowed) return;
        let count = 0;
        document.addEventListener('securitypolicyviolation', event => {
          if (!event.isTrusted) return;
          if (count++ < 256)
            void send({
              violation: true,
              disposition: (event as SecurityPolicyViolationEvent).disposition,
            }).catch(() => undefined);
          else if (count === 257)
            void send({ truncated: true }).catch(() => undefined);
        });
      },
      { name: binding, eventsAllowed },
    );
    this.requestListener = request => {
      if (this.stopped) return;
      let frame;
      try {
        frame = request.frame();
      } catch {
        return;
      }
      if (frame !== page.mainFrame()) return;
      this.result.requests++;
      try {
        const url = new URL(request.url());
        if (request.isNavigationRequest()) {
          if (this.result.navigations >= 64) {
            this.result.dropped++;
            return;
          }
          this.result.navigations++;
          this.requestNavigation.set(request, this.result.navigations);
          if (request.redirectedFrom()) this.result.outcomes!.redirects++;
        } else if (['http:', 'https:'].includes(url.protocol)) {
          const document = new URL(frame.url());
          if (url.protocol === 'http:' && document.protocol === 'https:')
            this.add('mixed-content', this.result.navigations);
          if (
            this.options.allowedThirdPartyOrigins !== undefined &&
            ['http:', 'https:'].includes(document.protocol) &&
            url.origin !== document.origin
          ) {
            this.result.inventory!.thirdPartyRequests++;
            if (!this.options.allowedThirdPartyOrigins.includes(url.origin)) {
              this.result.inventory!.unapprovedRequests++;
              this.add(
                'third-party-origin',
                this.result.navigations,
                'observed',
                'info',
              );
            }
          }
        }
      } catch {
        /* Browser-internal resources have no HTTP origin policy. */
      }
    };
    this.failedListener = request => {
      if (!this.stopped && this.requestNavigation.has(request))
        this.result.outcomes!.failedNavigations++;
    };
    this.closeListener = () => {
      if (!this.stopped) {
        this.result.dropped++;
        this.result.status = 'partial';
      }
    };
    this.listener = response => {
      const navigation = this.requestNavigation.get(response.request());
      if (!navigation || this.stopped) return;
      if (this.pending.size >= 8) {
        this.result.dropped++;
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const started = performance.now();
      this.result.overhead!.headerReads++;
      const operation = Promise.race([
        response.headersArray(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Header observation timed out')),
            1000,
          );
        }),
      ])
        .then(fields => {
          if (this.stopped) return;
          if (
            fields.length > 256 ||
            fields.reduce(
              (sum, field) => sum + field.name.length + field.value.length,
              0,
            ) > 65536
          ) {
            this.result.dropped++;
            return;
          }
          const headers: Record<string, string[]> = {};
          for (const field of fields) {
            const name = field.name.toLowerCase();
            if (
              HEADER_NAMES.includes(name) &&
              !this.sensitiveHeaders.includes(name)
            )
              (headers[name] ??= []).push(field.value);
          }
          this.observations.push({
            navigation,
            https: response.url().startsWith('https:'),
            headers,
            excluded: this.sensitiveHeaders,
          });
          this.result.outcomes!.responseHeaders++;
          this.result.coverage.headers = true;
        })
        .catch(() => {
          if (!this.stopped) this.result.dropped++;
        })
        .finally(() => {
          if (timer) clearTimeout(timer);
          this.result.overhead!.headerReadMs += performance.now() - started;
          this.pending.delete(operation);
        });
      this.pending.add(operation);
    };
    page.on('request', this.requestListener);
    page.on('response', this.listener);
    page.on('requestfailed', this.failedListener);
    page.on('close', this.closeListener);
    page.on('crash', this.closeListener);
    this.result.coverage.mixedContent = true;
  }
  private async snapshot(): Promise<void> {
    if (
      !this.options.sri &&
      !this.options.serviceWorkers &&
      !this.options.storageKeyNames?.length
    )
      return;
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (
        !this.page ||
        this.page.isClosed() ||
        !/^https?:/.test(this.page.url())
      )
        throw new Error('No final HTTP document');
      const frame = this.page.mainFrame(),
        url = frame.url();
      const deadline = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          this.result.overhead!.snapshotTimeouts++;
          reject(new Error('Security snapshot timed out'));
        }, 1000);
      });
      const data = await Promise.race([
        frame.evaluate(securitySnapshot, this.options),
        deadline,
      ]);
      const finalOrigin = await Promise.race([
        frame.evaluate(() => performance.timeOrigin),
        deadline,
      ]);
      if (
        finalOrigin !== data.timeOrigin ||
        frame.isDetached() ||
        this.page.mainFrame() !== frame ||
        frame.url() !== url
      )
        throw new Error('Final document changed');
      for (const key of [
        'integrityElements',
        'integrityMissing',
        'integrityInvalid',
        'serviceWorkerRegistrations',
        'serviceWorkerControllers',
        'storageKeys',
        'matchedStorageKeys',
      ] as const)
        this.result.inventory![key] = data[key];
      for (const key of ['sri', 'serviceWorkers', 'storage'] as const)
        this.result.modules![key] = data[key] as NonNullable<
          BrowserSecurityAudit['modules']
        >[typeof key];
      this.result.dropped += data.dropped;
      this.add(
        'sri-missing',
        this.result.navigations,
        'observed',
        'info',
        data.integrityMissing,
      );
      this.add(
        'sri-invalid',
        this.result.navigations,
        'heuristic',
        'info',
        data.integrityInvalid,
      );
      this.add(
        'service-worker',
        this.result.navigations,
        'observed',
        'info',
        Math.max(
          data.serviceWorkerRegistrations,
          data.serviceWorkerControllers,
        ),
      );
      this.add(
        'storage-key',
        this.result.navigations,
        'heuristic',
        'info',
        data.matchedStorageKeys,
      );
    } catch {
      this.result.outcomes!.snapshotFailures++;
      this.result.dropped++;
      for (const key of ['sri', 'serviceWorkers', 'storage'] as const)
        if (this.result.modules![key] !== 'not-selected')
          this.result.modules![key] = 'partial';
    } finally {
      if (timer) clearTimeout(timer);
      this.result.overhead!.snapshotMs += performance.now() - start;
    }
  }
  /** Stop once after native timing; retain bounded safe evidence and discard policy/cookie inputs. */
  stop(
    outcome: 'completed' | 'failed' | 'cancelled' = 'completed',
  ): Promise<BrowserSecurityAudit> {
    return (this.stopping ??= this.finish(outcome));
  }
  private async finish(
    outcome: 'completed' | 'failed' | 'cancelled',
  ): Promise<BrowserSecurityAudit> {
    this.result.outcomes!.capture = outcome;
    if (this.listener) this.page?.off('response', this.listener);
    if (this.requestListener) this.page?.off('request', this.requestListener);
    if (this.failedListener)
      this.page?.off('requestfailed', this.failedListener);
    await Promise.allSettled([...this.pending]);
    const start = performance.now();
    for (const observation of this.observations) {
      const analysis = analyzeSecurityPolicies(observation);
      for (const finding of analysis.findings)
        this.add(
          finding.rule,
          finding.navigation,
          finding.confidence,
          finding.severity,
        );
      for (const key of [
        'enforced',
        'reportOnly',
        'malformed',
        'duplicateDirectives',
      ] as const)
        this.result.policies![key] += analysis.policies[key];
      if (analysis.incomplete) this.result.dropped++;
    }
    if (this.observations.length < this.result.navigations)
      this.result.dropped += this.result.navigations - this.observations.length;
    this.observations = [];
    this.result.overhead!.analysisMs = performance.now() - start;
    await this.snapshot();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finalUrl = this.page && !this.page.isClosed() ? this.page.url() : '';
    try {
      if (
        this.context &&
        /^https?:/.test(finalUrl) &&
        !this.sensitiveHeaders.some(name =>
          ['cookie', 'set-cookie'].includes(name),
        )
      ) {
        const cookies = await Promise.race([
          this.context.cookies([finalUrl]),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('Cookie observation timed out')),
              1000,
            );
          }),
        ]);
        this.result.cookieCount = Math.min(256, cookies.length);
        this.result.dropped += Math.max(0, cookies.length - 256);
        this.result.coverage.cookies = true;
        for (const cookie of cookies.slice(0, 256)) {
          this.result.cookieAttributes.secure += Number(cookie.secure);
          this.result.cookieAttributes.httpOnly += Number(cookie.httpOnly);
          this.result.cookieAttributes.strict += Number(
            cookie.sameSite === 'Strict',
          );
          this.result.cookieAttributes.lax += Number(cookie.sameSite === 'Lax');
          this.result.cookieAttributes.none += Number(
            cookie.sameSite === 'None',
          );
          this.result.cookieAttributes.session += Number(cookie.expires === -1);
          if (finalUrl.startsWith('https:') && !cookie.secure)
            this.add('cookie-secure', this.result.navigations);
          if (
            /(?:session|auth|token|(?:^|_)sid(?:$|_)|jwt)/i.test(cookie.name) &&
            !cookie.httpOnly
          )
            this.add(
              'cookie-httponly',
              this.result.navigations,
              'heuristic',
              'info',
            );
        }
      }
    } catch {
      this.result.dropped++;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (this.closeListener) {
      this.page?.off('close', this.closeListener);
      this.page?.off('crash', this.closeListener);
    }
    this.stopped = true;
    this.result.outcomes!.documents = this.documents.size;
    this.documents.clear();
    this.result.status = !this.result.navigations
      ? 'unavailable'
      : outcome !== 'completed' ||
          this.result.dropped ||
          this.result.outcomes!.failedNavigations ||
          this.result.outcomes!.sensitivePolicyHeaders ||
          !Object.values(this.result.coverage).every(Boolean) ||
          Object.values(this.result.modules!).some(value =>
            ['partial', 'unavailable'].includes(value),
          )
        ? 'partial'
        : 'ready';
    const checked = readBrowserSecurityAudit(this.result);
    if (checked) Object.assign(this.result, checked);
    else {
      this.result.status = 'partial';
      this.result.dropped++;
      this.result.findings = [];
    }
    return this.result;
  }
}
