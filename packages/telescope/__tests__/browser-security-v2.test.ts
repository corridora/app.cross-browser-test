import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import path from 'node:path';
import playwright from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BrowserConfig } from '../src/browsers.js';
import { launchTest } from '../src/index.js';
import { TestIdSchema } from '../src/contracts.js';
import {
  BrowserSecurityCollector,
  analyzeSecurityPolicies,
} from '../src/browserSecurity.js';
import {
  compareBrowserSecurityAudits,
  readBrowserSecurityAudit,
  readBrowserSecurityOptions,
  validObservationArtifact,
} from '../src/captureObservations.js';
import { parseLocalOptions } from '../src/localOptions.js';
import { parseTelescopeCaptureOptions } from '../src/managedOptions.js';
import { renderObservationReport } from '../src/observationReport.js';

let directory = '',
  origin = '',
  thirdParty = '',
  workerOrigin = '';
const script = 'window.thirdPartyFixture=true;';
const sri = `sha384-${createHash('sha384').update(script).digest('base64')}`;
const handler = (request: IncomingMessage, response: ServerResponse) => {
  response.setHeader('access-control-allow-origin', '*');
  if (request.url === '/redirect') {
    response.writeHead(302, {
      location: `${origin}/secure`,
      'set-cookie': 'path_only_marker=PATH_SECRET; Path=/redirect-only; Secure',
    });
    response.end();
    return;
  }
  if (request.url === '/fail') {
    response.destroy();
    return;
  }
  if (request.url === '/sw.js') {
    response.setHeader('content-type', 'application/javascript');
    response.end(
      "self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));",
    );
    return;
  }
  if (request.url?.endsWith('.js')) {
    response.setHeader('content-type', 'application/javascript');
    response.end(
      request.url === '/app.js'
        ? `localStorage.setItem('auth_token_fixture','STORAGE_VALUE_MUST_NOT_APPEAR');sessionStorage.setItem('unselected_key','OTHER_STORAGE_SECRET');window.fixtureReady=true;window.workerOutcome=navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(()=>true,()=>false);`
        : script,
    );
    return;
  }
  response.setHeader('content-type', 'text/html');
  response.setHeader(
    'strict-transport-security',
    'max-age=31536000; includeSubDomains',
  );
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  response.setHeader('permissions-policy', 'camera=(), geolocation=(self)');
  response.setHeader('content-security-policy', [
    "script-src 'self' https:; img-src 'self'; frame-ancestors 'none'",
    "object-src 'none'",
  ]);
  response.setHeader(
    'content-security-policy-report-only',
    "script-src 'none'",
  );
  response.setHeader('set-cookie', [
    'session_marker=COOKIE_VALUE_MUST_NOT_APPEAR; Secure; SameSite=Lax; Path=/',
    'application_marker=APP_COOKIE_SECRET; HttpOnly; Secure; SameSite=Strict; Path=/',
    '__Host-rejected=REJECTED_COOKIE_SECRET; Secure; Domain=invalid.example; Path=/',
  ]);
  response.end(
    `<!doctype html><h1>Security fixture</h1><script>window.blockedFixture=true;</script><script src="/app.js"></script><script src="${thirdParty}/valid.js" crossorigin="anonymous" integrity="${sri}"></script><script src="${thirdParty}/missing.js"></script><script src="${thirdParty}/invalid.js" integrity="invalid-metadata"></script>`,
  );
};
let workerServer: ReturnType<typeof createHttpServer>;
let server: ReturnType<typeof createServer>,
  other: ReturnType<typeof createServer>;
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-security-v2-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      path.join(directory, 'key.pem'),
      '-out',
      path.join(directory, 'cert.pem'),
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
    ],
    { stdio: 'ignore' },
  );
  const options = {
    key: await readFile(path.join(directory, 'key.pem')),
    cert: await readFile(path.join(directory, 'cert.pem')),
  };
  server = createServer(options, handler);
  other = createServer(options, handler);
  for (const instance of [server, other]) {
    instance.listen(0, '127.0.0.1');
    await once(instance, 'listening');
  }
  workerServer = createHttpServer(handler);
  workerServer.listen(0, '127.0.0.1');
  await once(workerServer, 'listening');
  workerOrigin = `http://127.0.0.1:${(workerServer.address() as { port: number }).port}`;
  origin = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
  thirdParty = `https://127.0.0.1:${(other.address() as { port: number }).port}`;
}, 30000);
afterAll(async () => {
  for (const instance of [server, other, workerServer]) {
    instance?.closeAllConnections();
    if (instance)
      await new Promise<void>(resolve => instance.close(() => resolve()));
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

it('validates bounded explicit modules, legacy booleans and canonical comparison options', () => {
  const securityChecks = {
    allowedThirdPartyOrigins: ['https://example.test', 'https://example.test'],
    sri: true,
    serviceWorkers: true,
    storageKeyNames: ['token'],
    suppressRules: ['sri-missing'],
  };
  expect(readBrowserSecurityOptions(securityChecks)).toEqual({
    ...securityChecks,
    allowedThirdPartyOrigins: ['https://example.test'],
  });
  expect(parseTelescopeCaptureOptions({ securityChecks })).toEqual({
    securityChecks: readBrowserSecurityOptions(securityChecks),
  });
  expect(
    parseLocalOptions({ url: 'https://example.test', securityChecks })
      .securityChecks,
  ).toEqual(readBrowserSecurityOptions(securityChecks));
  for (const securityChecks of [
    { allowedThirdPartyOrigins: ['https://example.test/'] },
    { allowedThirdPartyOrigins: ['https://a:b@example.test'] },
    { storageKeyNames: ['token\nsecret'] },
    { suppressRules: ['invented'] },
    { sri: 'true' },
    { scanner: true },
    { allowedThirdPartyOrigins: Array(33).fill('https://example.test') },
  ]) {
    expect(readBrowserSecurityOptions(securityChecks)).toBeNull();
    expect(() => parseTelescopeCaptureOptions({ securityChecks })).toThrow();
  }
  expect(readBrowserSecurityOptions(true)).toBe(true);
  expect(readBrowserSecurityOptions(false)).toBe(false);
});
it('parses policy lists, duplicate-first directives and bounded failures without inventing effective protection', () => {
  const input = {
    navigation: 1,
    https: true,
    headers: {
      'content-type': ['text/html'],
      'strict-transport-security': ['max-age="31536000"; includeSubDomains'],
      'content-security-policy': [
        "script-src 'UNSAFE-INLINE'; script-src 'none', frame-ancestors 'none'",
      ],
      'content-security-policy-report-only': ["script-src 'none'"],
      'permissions-policy': ['camera=(broken)'],
    },
  };
  const result = analyzeSecurityPolicies(input);
  expect(result.policies).toMatchObject({
    enforced: 2,
    reportOnly: 1,
    duplicateDirectives: 1,
  });
  expect(result.findings.map(value => value.rule)).toEqual(
    expect.arrayContaining([
      'csp-permissive',
      'csp-parse-review',
      'permissions-policy-review',
    ]),
  );
  expect(
    result.findings.some(value =>
      ['hsts-missing', 'framing-policy', 'csp-missing'].includes(value.rule),
    ),
  ).toBe(false);
  const malformed = analyzeSecurityPolicies({
    ...input,
    headers: {
      ...input.headers,
      'content-security-policy': [
        "bad_name value; script-src 'unsafe-inline' 'nonce-'",
      ],
      'strict-transport-security': ['max-age=10; max-age=20'],
    },
  });
  expect(malformed.policies.malformed).toBe(1);
  expect(
    malformed.findings.some(value => value.rule === 'csp-permissive'),
  ).toBe(true);
  expect(
    malformed.findings.some(value => value.rule === 'hsts-parse-review'),
  ).toBe(true);
  expect(
    analyzeSecurityPolicies({
      ...input,
      headers: {
        'content-security-policy': Array(17).fill("default-src 'none'"),
      },
    }).incomplete,
  ).toBe(true);
  const privateHeader = analyzeSecurityPolicies({
    ...input,
    excluded: [
      'content-security-policy',
      'content-security-policy-report-only',
      'strict-transport-security',
    ],
  });
  expect(
    privateHeader.policies.enforced + privateHeader.policies.reportOnly,
  ).toBe(0);
  expect(
    privateHeader.findings.some(value =>
      /^(csp|hsts|framing)/.test(value.rule),
    ),
  ).toBe(false);
});

const selected = BrowserConfig.getBrowsers().filter(name =>
  ['chrome', 'firefox', 'safari'].includes(name),
);
for (const browserName of selected)
  it(`collects real HTTPS/redirect/rejected-cookie/cross-origin/CSP evidence and explicit modules in ${browserName}`, async () => {
    const config = BrowserConfig.browserConfigs[browserName];
    const browser = await playwright[config.engine].launch({
      headless: true,
      ...(config.engine === 'chromium' ? { channel: 'chrome' } : {}),
    });
    try {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const requests: string[] = [];
      page.on('request', request => requests.push(request.url()));
      const collector = new BrowserSecurityCollector([], {
        allowedThirdPartyOrigins: [],
        sri: true,
        serviceWorkers: true,
        storageKeyNames: ['auth_token_fixture'],
        suppressRules: ['sri-missing'],
      });
      await collector.start(context, page);
      await page.goto(origin + '/redirect');
      await page.waitForFunction(
        () => Reflect.get(window, 'fixtureReady') === true,
      );
      const worker = await page.evaluate(() =>
        Reflect.get(window, 'workerOutcome'),
      );
      await page.waitForTimeout(100);
      const before = [...requests];
      const audit = await collector.stop();
      expect(await collector.stop()).toBe(audit);
      expect(requests).toEqual(before);
      expect(
        readBrowserSecurityAudit(audit),
        JSON.stringify(audit),
      ).not.toBeNull();
      expect(audit.schemaVersion).toBe(2);
      expect(audit.outcomes!.redirects).toBe(1);
      expect(audit.outcomes!.responseHeaders).toBe(2);
      expect(audit.policies!.enforced).toBeGreaterThanOrEqual(2);
      expect(audit.policies!.reportOnly).toBeGreaterThanOrEqual(1);
      expect(audit.policyEnforced).toBeGreaterThan(0);
      expect(audit.policyReportOnly).toBeGreaterThan(0);
      // Engines may retry a script; count observed requests rather than HTML tags.
      const crossOriginRequests = before.filter(
        url => new URL(url).origin === thirdParty,
      );
      for (const pathname of ['/valid.js', '/missing.js', '/invalid.js']) {
        expect(
          crossOriginRequests.some(url => new URL(url).pathname === pathname),
        ).toBe(true);
      }
      expect(crossOriginRequests.length).toBeGreaterThanOrEqual(3);
      expect(audit.inventory).toMatchObject({
        thirdPartyRequests: crossOriginRequests.length,
        unapprovedRequests: crossOriginRequests.length,
        integrityElements: 3,
        integrityMissing: 1,
        integrityInvalid: 1,
        storageKeys: 2,
        matchedStorageKeys: 1,
      });
      expect(audit.modules).toMatchObject({
        thirdParty: 'observed',
        sri: 'observed',
        storage: 'observed',
        serviceWorkers: 'observed',
      });
      if (worker)
        expect(audit.inventory!.serviceWorkerRegistrations).toBeGreaterThan(0);
      expect(audit.cookieCount).toBe(2);
      expect(
        audit.findings.find(finding => finding.rule === 'sri-missing'),
      ).toMatchObject({
        revision: 2,
        fingerprint: 'security-v2:sri-missing',
        suppressed: true,
      });
      expect(
        audit.findings.some(finding => finding.rule === 'cookie-httponly'),
      ).toBe(true);
      expect(JSON.stringify(audit)).not.toMatch(
        /session_marker|path_only_marker|auth_token_fixture|STORAGE_VALUE|COOKIE_VALUE|REJECTED_COOKIE|https:|script-src|thirdPartyFixture/,
      );
      await writeFile(
        path.join(directory, 'security-audit.json'),
        JSON.stringify(audit),
      );
      expect(renderObservationReport(directory)).toContain(
        'Browser security checks',
      );
      const clone = JSON.parse(JSON.stringify(audit));
      clone.status = 'ready';
      clone.dropped = 0;
      clone.coverage = {
        headers: true,
        cookies: true,
        mixedContent: true,
        policyViolations: true,
      };
      expect(compareBrowserSecurityAudits(clone, clone).status).toBe(
        'comparable',
      );
      clone.configuration.policyFingerprint = 'f'.repeat(64);
      expect(compareBrowserSecurityAudits(audit, clone).reason).toBe(
        'different-options',
      );
      const malformed = {
        ...audit,
        inventory: { ...audit.inventory, matchedStorageKeys: 257 },
      };
      expect(readBrowserSecurityAudit(malformed)).toBeNull();
      expect(
        validObservationArtifact('security-audit.json', { schemaVersion: 2 }),
      ).toBe(false);
      expect(
        validObservationArtifact('security-audit.json', {
          schemaVersion: 3,
          future: true,
        }),
      ).toBe(true);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 60000);

it('keeps optional modules off, respects sensitive policy/cookie headers and records failed or closed coverage', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const collector = new BrowserSecurityCollector([
      'content-security-policy',
      'content-security-policy-report-only',
      'set-cookie',
    ]);
    await collector.start(context, page);
    await page.goto(origin + '/secure');
    await page.waitForTimeout(150);
    const audit = await collector.stop();
    expect(audit.modules).toEqual({
      thirdParty: 'not-selected',
      sri: 'not-selected',
      serviceWorkers: 'not-selected',
      storage: 'not-selected',
    });
    expect(audit.cookieCount).toBe(0);
    expect(audit.coverage.cookies).toBe(false);
    expect(audit.policyViolations).toBe(0);
    expect(audit.policies!.enforced + audit.policies!.reportOnly).toBe(0);
    expect(audit.status).toBe('partial');
    expect(
      audit.findings.some(finding =>
        /^(csp|framing|cookie)/.test(finding.rule),
      ),
    ).toBe(false);
    const failed = new BrowserSecurityCollector();
    await failed.start(context, page);
    await page.goto(origin + '/fail', { timeout: 3000 }).catch(() => undefined);
    await page.close();
    const partial = await failed.stop();
    expect(partial.status).toBe('partial');
    expect(partial.outcomes!.failedNavigations).toBeGreaterThan(0);
    expect(partial.coverage.cookies).toBe(false);
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);

it('bounds post-measurement inventory when a renderer is busy and preserves idempotent cancellation cleanup', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const collector = new BrowserSecurityCollector([], {
      storageKeyNames: ['auth_token_fixture'],
    });
    await collector.start(context, page);
    await page.goto(origin + '/secure');
    await page.waitForFunction(
      () => Reflect.get(window, 'fixtureReady') === true,
    );
    const busy = page
      .evaluate(() => {
        const end = performance.now() + 3000;
        while (performance.now() < end) {
          /* controlled fixture workload */
        }
      })
      .catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, 50));
    const start = performance.now();
    const audit = await collector.stop();
    expect(performance.now() - start).toBeLessThan(2000);
    expect(audit.overhead!.snapshotTimeouts).toBe(1);
    expect(audit.modules!.storage).toBe('partial');
    expect(audit.status).toBe('partial');
    expect(await collector.stop()).toBe(audit);
    await page.close();
    await busy;
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);

it('compares stable categories offline only with matching definitions/options and complete coverage', async () => {
  const audit = new BrowserSecurityCollector().result;
  Object.assign(audit, {
    status: 'ready',
    navigations: 1,
    coverage: {
      headers: true,
      cookies: true,
      mixedContent: true,
      policyViolations: true,
    },
    findings: [
      {
        rule: 'csp-missing',
        severity: 'warning',
        confidence: 'observed',
        navigation: 1,
        count: 1,
      },
    ],
  });
  audit.outcomes!.responseHeaders = 1;
  const after = JSON.parse(JSON.stringify(audit));
  after.findings = [
    {
      rule: 'sri-missing',
      severity: 'info',
      confidence: 'observed',
      navigation: 1,
      count: 2,
    },
  ];
  expect(compareBrowserSecurityAudits(audit, after)).toMatchObject({
    status: 'comparable',
    added: ['security-v2:sri-missing'],
    notObserved: ['security-v2:csp-missing'],
  });
  after.findings = audit.findings.map(finding => ({ ...finding, count: 2 }));
  expect(compareBrowserSecurityAudits(audit, after).changed).toEqual([
    'security-v2:csp-missing',
  ]);
  after.dropped = 1;
  expect(compareBrowserSecurityAudits(audit, after).reason).toBe(
    'incomplete-coverage',
  );
  after.dropped = 0;
  after.configuration.policyFingerprint = 'f'.repeat(64);
  expect(compareBrowserSecurityAudits(audit, after).reason).toBe(
    'different-options',
  );
  expect(
    compareBrowserSecurityAudits(
      { ...audit, schemaVersion: 1, analyzer: 'passive-browser-v1' },
      audit,
    ).reason,
  ).toBe('incompatible-definition');
  const poisoned = {
    ...audit,
    findings: [
      { ...audit.findings[0], fingerprint: '<script>secret</script>' },
    ],
  };
  expect(readBrowserSecurityAudit(poisoned)).toBeNull();
  await writeFile(path.join(directory, 'before.json'), JSON.stringify(audit));
  await writeFile(path.join(directory, 'after.json'), JSON.stringify(audit));
  const output = execFileSync(
    process.execPath,
    [
      'scripts/compareSecurityAudits.mjs',
      path.join(directory, 'before.json'),
      path.join(directory, 'after.json'),
    ],
    { encoding: 'utf8' },
  );
  expect(JSON.parse(output).unchanged).toEqual(['security-v2:csp-missing']);
});

it('observes an actual service-worker registration on a trustworthy loopback origin without modifying TLS policy', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const collector = new BrowserSecurityCollector([], {
      serviceWorkers: true,
    });
    await collector.start(context, page);
    await page.goto(workerOrigin + '/worker');
    await page.waitForFunction(
      () => Reflect.get(window, 'fixtureReady') === true,
    );
    expect(
      await page.evaluate(() => Reflect.get(window, 'workerOutcome')),
    ).toBe(true);
    const audit = await collector.stop();
    expect(audit.modules!.serviceWorkers).toBe('observed');
    expect(audit.inventory!.serviceWorkerRegistrations).toBe(1);
    expect(
      audit.findings.some(finding => finding.rule === 'service-worker'),
    ).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('sw.js');
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);

it('preserves optional JSON security selections through the real CLI and private sidecar', async () => {
  const output = path.join(directory, 'cli-output');
  await promisify(execFile)(
    process.execPath,
    [
      'dist/src/cli.js',
      '--url',
      workerOrigin + '/cli',
      '--browser',
      'chrome',
      '--resultsDir',
      output,
      '--timeout',
      '10000',
      '--securityChecks',
      JSON.stringify({ storageKeyNames: ['auth_token_fixture'], sri: true }),
    ],
    { timeout: 30000, maxBuffer: 1024 * 1024 },
  );
  const captures = (await readdir(output)).filter(
    name => TestIdSchema.safeParse(name).success,
  );
  expect(captures.length).toBe(1);
  const audit = readBrowserSecurityAudit(
    JSON.parse(
      await readFile(
        path.join(output, captures[0], 'security-audit.json'),
        'utf8',
      ),
    ),
  );
  expect(audit).not.toBeNull();
  expect(audit!.modules!.storage).toBe('observed');
  expect(audit!.inventory!.matchedStorageKeys).toBe(1);
  expect(audit!.configuration!.sri).toBe(true);
}, 60000);

for (const outcome of ['failed', 'cancelled'] as const)
  it(`retains the ${outcome} measured-journey outcome without treating it as complete coverage`, async () => {
    const abort = new AbortController();
    const capture = await launchTest({
      url: workerOrigin + '/journey',
      browser: 'chrome',
      resultsDir: path.join(directory, outcome),
      securityChecks: { storageKeyNames: ['auth_token_fixture'] },
      signal: abort.signal,
      script: {
        steps: [
          {
            name: 'Interrupted document',
            kind: 'navigation',
            run: async ({ page }) => {
              await page.goto(workerOrigin + '/journey');
              await page.waitForFunction(
                () => Reflect.get(window, 'fixtureReady') === true,
              );
              if (outcome === 'cancelled')
                abort.abort(new Error('Controlled cancellation'));
              throw new Error('Controlled journey failure');
            },
          },
        ],
      },
    });
    expect(capture.success).toBe(false);
    expect(capture.resultsPath).toBeTruthy();
    const audit = readBrowserSecurityAudit(
      JSON.parse(
        await readFile(
          path.join(capture.resultsPath!, 'security-audit.json'),
          'utf8',
        ),
      ),
    );
    expect(audit).not.toBeNull();
    expect(audit!.outcomes!.capture).toBe(outcome);
    expect(audit!.status).toBe('partial');
    expect(compareBrowserSecurityAudits(audit, audit).reason).toBe(
      'incomplete-coverage',
    );
  }, 60000);

it('bounds malformed long policy parsing without a backtracking parser', () => {
  const program =
    "import {analyzeSecurityPolicies} from './dist/src/browserSecurity.js'; const findings=analyzeSecurityPolicies({navigation:1,https:true,headers:{'permissions-policy':['camera=('+'self '.repeat(900)+'broken)']}}).findings; if(!findings.some(item=>item.rule==='permissions-policy-review')) throw new Error('Missing syntax hint');";
  expect(() =>
    execFileSync(process.execPath, ['--input-type=module', '-e', program], {
      timeout: 2000,
      stdio: 'pipe',
    }),
  ).not.toThrow();
});
