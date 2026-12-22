import crypto from 'node:crypto';
import type { BrowserContext, Page, Request, Response } from 'playwright';
import type { BrowserSecurityAudit, BrowserSecurityFinding } from './types.js';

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
}
/** Evaluate bounded observed policies. Findings are review guidance, not exploitability or a security score. */
export function analyzeSecurityHeaders(
  observation: HeaderObservation,
): BrowserSecurityFinding[] {
  const { headers, navigation, https } = observation;
  const findings: BrowserSecurityFinding[] = [];
  const add = (
    rule: string,
    severity: 'warning' | 'info' = 'warning',
    confidence: 'observed' | 'heuristic' = 'observed',
  ) => findings.push({ rule, severity, confidence, navigation, count: 1 });
  const get = (name: string) => headers[name] ?? [];
  const ages = (get('strict-transport-security')[0] ?? '')
    .split(';')
    .map(value => value.trim())
    .filter(value => /^max-age\b/i.test(value));
  const age =
    ages.length === 1
      ? /^max-age\s*=\s*(?:"(\d+)"|(\d+))$/i.exec(ages[0])
      : null;
  if (!https) add('http-navigation');
  else if (!age || !/[1-9]/.test(age[1] ?? age[2] ?? '')) add('hsts-missing');
  if (
    !get('x-content-type-options').some(
      value => value.trim().toLowerCase() === 'nosniff',
    )
  )
    add('nosniff-missing');
  const referrers = get('referrer-policy')
    .flatMap(value =>
      value
        .toLowerCase()
        .split(',')
        .map(token => token.trim()),
    )
    .filter(token =>
      [
        'no-referrer',
        'no-referrer-when-downgrade',
        'same-origin',
        'origin',
        'strict-origin',
        'origin-when-cross-origin',
        'strict-origin-when-cross-origin',
        'unsafe-url',
      ].includes(token),
    );
  if (
    ![
      'no-referrer',
      'same-origin',
      'strict-origin',
      'strict-origin-when-cross-origin',
    ].includes(referrers.at(-1) ?? '')
  )
    add('referrer-policy', 'info', 'heuristic');
  if (!get('permissions-policy').length) add('permissions-policy', 'info');
  const html = get('content-type').some(value =>
    /^\s*(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(value),
  );
  if (!html) return findings;
  const policies = get('content-security-policy').map(value => {
    const directives = new Map<string, string[]>();
    for (const segment of value.split(';').slice(0, 64)) {
      const [name, ...sources] = segment.trim().split(/\s+/);
      if (!directives.has(name.toLowerCase()))
        directives.set(name.toLowerCase(), sources);
    }
    return directives;
  });
  if (!policies.length) add('csp-missing');
  // Multiple policies intersect. A permissive token is a review hint, not proof that another policy permits execution.
  if (
    policies.some(policy => {
      const scripts = (
        policy.get('script-src') ??
        policy.get('default-src') ??
        []
      ).map(source => source.toLowerCase());
      return (
        scripts.includes("'unsafe-eval'") ||
        (scripts.includes("'unsafe-inline'") &&
          !scripts.some(source =>
            /^'(?:nonce-|sha(?:256|384|512)-)/.test(source),
          ))
      );
    })
  )
    add('csp-permissive', 'info', 'heuristic');
  const framed =
    policies.some(policy => {
      const sources = policy.get('frame-ancestors');
      return sources && sources.length > 0 && !sources.includes('*');
    }) ||
    (get('x-frame-options').length === 1 &&
      get('x-frame-options').some(value =>
        /^(?:deny|sameorigin)$/i.test(value.trim()),
      ));
  if (!framed) add('framing-policy', 'info', 'heuristic');
  return findings;
}

/** Passive observations only: never fetch extra URLs, change policies, inspect values or execute attack payloads. */
export class BrowserSecurityCollector {
  readonly result: BrowserSecurityAudit = {
    schemaVersion: 1,
    analyzer: 'passive-browser-v1',
    scope: 'observed-main-document',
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
  };
  private context?: BrowserContext;
  private page?: Page;
  private observations: HeaderObservation[] = [];
  private pending = new Set<Promise<void>>();
  private stopped = false;
  private stopping?: Promise<BrowserSecurityAudit>;
  private lastUrl = '';
  private requestNavigation = new WeakMap<Request, number>();
  private listener?: (response: Response) => void;
  private requestListener?: (request: Request) => void;
  constructor(private sensitiveHeaders: readonly string[] = []) {}
  private add(
    rule: string,
    navigation: number,
    confidence: 'observed' | 'heuristic' = 'observed',
    severity: 'warning' | 'info' = 'warning',
  ): void {
    const existing = this.result.findings.find(
      finding =>
        finding.rule === rule &&
        finding.navigation === navigation &&
        finding.confidence === confidence,
    );
    if (existing) {
      existing.count++;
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
      count: 1,
    });
  }
  /** Attach to the measured page before navigation, including policy events otherwise absent from HAR. */
  async start(context: BrowserContext, page: Page): Promise<void> {
    this.context = context;
    this.page = page;
    const binding = `__cbt_policy_${crypto.randomUUID().replaceAll('-', '')}`;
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
      };
      if (data.truncated === true) this.result.dropped++;
      if (data.supported === true) this.result.coverage.policyViolations = true;
      if (
        data.violation === true &&
        ['enforce', 'report'].includes(String(data.disposition))
      ) {
        this.result.policyViolations++;
        if (data.disposition === 'enforce') this.result.policyEnforced++;
        else this.result.policyReportOnly++;
        this.add('csp-violation', this.result.navigations, 'observed', 'info');
      }
    });
    await context.addInitScript(name => {
      if (window.top !== window) return;
      const send = (
        globalThis as unknown as Record<
          string,
          (value: unknown) => Promise<void>
        >
      )[name];
      const supported = typeof SecurityPolicyViolationEvent !== 'undefined';
      void send({ supported }).catch(() => undefined);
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
    }, binding);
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
          this.lastUrl = url.href;
          this.result.navigations++;
          this.requestNavigation.set(request, this.result.navigations);
        } else if (
          url.protocol === 'http:' &&
          new URL(frame.url()).protocol === 'https:'
        )
          this.add('mixed-content', this.result.navigations);
      } catch {
        /* non-HTTP browser resources have no web transport policy */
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
          // Marked header policies are not reintroduced through a derived finding.
          if (HEADER_NAMES.some(name => this.sensitiveHeaders.includes(name))) {
            this.result.dropped++;
            return;
          }
          const headers: Record<string, string[]> = {};
          for (const field of fields) {
            const name = field.name.toLowerCase();
            if (HEADER_NAMES.includes(name))
              (headers[name] ??= []).push(field.value);
          }
          this.observations.push({
            navigation,
            https: response.url().startsWith('https:'),
            headers,
          });
          this.result.coverage.headers = true;
        })
        .catch(() => {
          this.result.dropped++;
        })
        .finally(() => {
          if (timer) clearTimeout(timer);
          this.pending.delete(operation);
        });
      this.pending.add(operation);
    };
    page.on('request', this.requestListener);
    page.on('response', this.listener);
    this.result.coverage.mixedContent = true;
  }
  /** Analyze after native timing capture and discard raw policy/cookie data before retention. */
  stop(): Promise<BrowserSecurityAudit> {
    return (this.stopping ??= this.finish());
  }
  private async finish(): Promise<BrowserSecurityAudit> {
    if (this.listener) this.page?.off('response', this.listener);
    if (this.requestListener) this.page?.off('request', this.requestListener);
    await Promise.allSettled([...this.pending]);
    for (const observation of this.observations)
      for (const finding of analyzeSecurityHeaders(observation))
        this.add(
          finding.rule,
          finding.navigation,
          finding.confidence,
          finding.severity,
        );
    if (this.observations.length < this.result.navigations)
      this.result.dropped += this.result.navigations - this.observations.length;
    this.observations = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (this.context && /^https?:/.test(this.lastUrl)) {
        const cookies = await Promise.race([
          this.context.cookies([this.lastUrl]),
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
          if (this.lastUrl.startsWith('https:') && !cookie.secure)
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
    this.stopped = true;
    this.result.status = !this.result.navigations
      ? 'unavailable'
      : this.result.dropped ||
          !Object.values(this.result.coverage).every(Boolean)
        ? 'partial'
        : 'ready';
    return this.result;
  }
}
