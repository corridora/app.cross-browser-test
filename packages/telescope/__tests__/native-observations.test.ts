import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchTest } from '../src/index.js';
import { BrowserConfig } from '../src/browsers.js';
import {
  parseTelescopeCaptureOptions,
  TELESCOPE_OPTIONS_VERSION,
} from '../src/managedOptions.js';
import {
  readBrowserTimings,
  readBrowserSecurityAudit,
  summarizeBrowserTimings,
} from '../src/captureObservations.js';
import { analyzeSecurityHeaders } from '../src/browserSecurity.js';
import type { BrowserTimings, BrowserTimingRecord } from '../src/types.js';

const server = createServer((request, response) => {
  if (request.url === '/app.js') {
    response.setHeader('Content-Type', 'application/javascript');
    response.end(`document.querySelector('button').addEventListener('click',()=>{const end=performance.now()+160;while(performance.now()<end){};history.pushState({},'', '/changed');document.querySelector('h1').textContent='Changed content';});
      setTimeout(()=>{const script=document.createElement('script');script.textContent='window.sensitiveSourceMustNotBeRetained=true';document.head.append(script);},100);`);
    return;
  }
  response.setHeader('Content-Type', 'text/html');
  response.setHeader(
    'Content-Security-Policy',
    "script-src 'self'; img-src 'self'; frame-ancestors 'none'",
  );
  response.setHeader(
    'Set-Cookie',
    'session_marker=COOKIE_VALUE_MUST_NOT_APPEAR; Path=/; SameSite=Lax',
  );
  response.end(
    '<!doctype html><h1 elementtiming="heading">Annotated content</h1><button>Change view</button><script src="/app.js"></script>',
  );
});
let origin = '',
  directory = '';
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-native-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No fixture address');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await rm(directory, { recursive: true, force: true });
});

it('gates passive collectors with a strict versioned structured contract', () => {
  expect(TELESCOPE_OPTIONS_VERSION).toBe(10);
  expect(
    parseTelescopeCaptureOptions({ browserTimings: {}, securityChecks: true }),
  ).toEqual({ browserTimings: {}, securityChecks: true });
  expect(
    parseTelescopeCaptureOptions({
      browserTimings: false,
      securityChecks: false,
    }),
  ).toEqual({});
  for (const browserTimings of [
    true,
    { event: 'true' },
    { eventDurationThreshold: 15 },
    { eventDurationThreshold: 17 },
    { arbitraryScript: 'payload' },
  ])
    expect(() => parseTelescopeCaptureOptions({ browserTimings })).toThrow();
});
it('uses actual browser input, streams native timing evidence and emits value-free security findings', async () => {
  const capture = await launchTest({
    url: origin,
    browser: 'chrome',
    resultsDir: directory,
    browserTimings: {},
    securityChecks: true,
    html: true,
    sensitiveHeaders: ['x-fixture-secret'],
    headers: { 'x-fixture-secret': 'HEADER_VALUE_MUST_NOT_APPEAR' },
    timeout: 10000,
    script: {
      steps: [
        {
          name: 'Navigate',
          kind: 'navigation',
          run: async ({ page }) => {
            await page.goto(origin);
            await page.waitForTimeout(700);
          },
        },
        {
          name: 'Trusted interaction',
          kind: 'interaction',
          run: async ({ page }) => {
            await page.getByRole('button', { name: 'Change view' }).click();
            await page.waitForTimeout(600);
          },
        },
        {
          name: 'Next document',
          kind: 'navigation',
          run: async ({ page }) => {
            await page.goto(origin + '/next');
            await page.waitForTimeout(300);
          },
        },
      ],
    },
  });
  expect(capture.success, JSON.stringify(capture)).toBe(true);
  if (!capture.resultsPath) throw new Error('No capture');
  const timings = readBrowserTimings(
    JSON.parse(
      await readFile(
        path.join(capture.resultsPath, 'browser-timings.json'),
        'utf8',
      ),
    ),
  );
  expect(timings).not.toBeNull();
  expect(JSON.stringify(timings)).not.toContain('HEADER_VALUE_MUST_NOT_APPEAR');
  if (!timings) return;
  expect(timings.documents.length).toBe(2);
  expect(timings.documents.every(doc => doc.clockMapping === 'bracketed')).toBe(
    true,
  );
  expect(
    timings.summaries.find(summary => summary.documentId === 'd2')
      ?.observedInpMs,
  ).toBeNull();
  expect(timings.entries.some(entry => entry.target?.id)).toBe(true);
  expect(
    timings.entries.some(
      entry =>
        entry.entryType === 'event' &&
        entry.values.interactionId > 0 &&
        entry.duration >= 80,
    ),
  ).toBe(true);
  expect(
    timings.entries.some(
      entry => entry.entryType === 'longtask' && entry.duration >= 100,
    ),
  ).toBe(true);
  expect(
    timings.summaries.some(summary => (summary.observedInpMs ?? 0) >= 80),
    JSON.stringify({
      documents: timings.documents,
      summaries: timings.summaries,
      dropped: timings.dropped,
    }),
  ).toBe(true);
  expect(
    timings.summaries.some(summary => (summary.blockingMs ?? 0) >= 50),
  ).toBe(true);
  if (timings.documents[0].enabled.includes('element'))
    expect(timings.entries.some(entry => entry.entryType === 'element')).toBe(
      true,
    );
  const auditRaw = await readFile(
    path.join(capture.resultsPath, 'security-audit.json'),
    'utf8',
  );
  const audit = readBrowserSecurityAudit(JSON.parse(auditRaw));
  expect(audit).not.toBeNull();
  expect(
    audit?.findings.some(finding => finding.rule === 'csp-violation'),
  ).toBe(true);
  expect(
    audit?.findings.some(finding => finding.rule === 'cookie-httponly'),
  ).toBe(true);
  expect(auditRaw).not.toContain('COOKIE_VALUE_MUST_NOT_APPEAR');
  expect(auditRaw).not.toContain('sensitiveSourceMustNotBeRetained');
  expect(auditRaw).not.toContain('session_marker');
  const manifest = JSON.parse(
    await readFile(path.join(capture.resultsPath, 'result.json'), 'utf8'),
  );
  expect(manifest.artifacts['browser-timings.json'].sha256).toMatch(
    /^[a-f0-9]{64}$/,
  );
  expect(manifest.artifacts['security-audit.json'].size).toBeLessThan(
    128 * 1024,
  );
  const report = await readFile(
    path.join(capture.resultsPath, 'index.html'),
    'utf8',
  );
  expect(report).toContain('Native browser timings');
  expect(report).toContain('Browser security checks');
}, 60000);
it('deduplicates related interaction events and clips/merges actual blocking segments', () => {
  const doc: BrowserTimings['documents'][number] = {
    id: 'd1',
    timeOrigin: 1000,
    initialVisibility: 'visible',
    late: false,
    supported: ['event', 'longtask', 'paint'],
    enabled: ['event', 'longtask', 'paint', 'lifecycle'],
    failed: [],
    interactionCount: 1,
    endTime: 250,
    dropped: 0,
    browserDropped: 0,
    clockUncertaintyMs: 1,
  };
  const entries: BrowserTimingRecord[] = [
    {
      id: 1,
      documentId: 'd1',
      activation: 0,
      entryType: 'paint',
      name: 'first-contentful-paint',
      startTime: 100,
      duration: 0,
      values: {},
    },
    ...[2, 3].map(id => ({
      id,
      documentId: 'd1',
      activation: 0,
      entryType: 'longtask' as const,
      name: '',
      startTime: 20,
      duration: 200,
      values: {},
    })),
    ...[4, 5].map(id => ({
      id,
      documentId: 'd1',
      activation: 0,
      entryType: 'event' as const,
      name: 'click',
      startTime: 120,
      duration: id === 4 ? 120 : 80,
      values: { interactionId: 7 },
    })),
  ];
  const data = { documents: [doc], entries, dropped: 0, options: {} };
  expect(summarizeBrowserTimings(data)[0]).toMatchObject({
    observedInpMs: 120,
    observedInteractions: 1,
    blockingMs: 120,
  });
  const hidden: BrowserTimingRecord = {
    id: 6,
    documentId: 'd1',
    activation: 0,
    entryType: 'lifecycle',
    name: 'hidden',
    startTime: 180,
    duration: 0,
    values: {},
  };
  expect(
    summarizeBrowserTimings({ ...data, entries: [...entries, hidden] })[0],
  ).toMatchObject({ blockingMs: 80, windowEnd: 180 });
  const setup: BrowserTimingRecord = {
    id: 6,
    documentId: 'd1',
    activation: 0,
    entryType: 'lifecycle',
    name: 'custom-metric-start',
    startTime: 240,
    duration: 0,
    values: {},
  };
  expect(
    summarizeBrowserTimings({ ...data, entries: [...entries, setup] })[0],
  ).toMatchObject({ status: 'partial', observedInpMs: null, blockingMs: null });
  expect(summarizeBrowserTimings({ ...data, dropped: 1 })[0]).toMatchObject({
    status: 'partial',
    observedInpMs: null,
    blockingMs: null,
  });
  expect(
    summarizeBrowserTimings({
      ...data,
      entries: entries.filter(entry => entry.entryType !== 'event'),
    })[0].observedInpMs,
  ).toBeNull();
});
it('keeps report-only CSP, absent HSTS and heuristic guidance distinct from proven vulnerabilities', () => {
  const findings = analyzeSecurityHeaders({
    navigation: 1,
    https: true,
    headers: {
      'content-type': ['text/html'],
      'content-security-policy-report-only': ["default-src 'none'"],
      'strict-transport-security': ['max-age=0'],
    },
  });
  expect(findings.map(finding => finding.rule)).toContain('csp-missing');
  expect(findings.map(finding => finding.rule)).toContain('hsts-missing');
  expect(
    analyzeSecurityHeaders({
      navigation: 1,
      https: true,
      headers: {
        'content-type': ['application/json'],
        'x-content-type-options': ['nosniff'],
      },
    }).some(finding => finding.rule === 'csp-missing'),
  ).toBe(false);
});

for (const browser of BrowserConfig.getBrowsers().filter(
  browser => browser === 'firefox' || browser === 'safari',
)) {
  it(`preserves native capture and explicit support outcomes in ${browser}`, async () => {
    const capture = await launchTest({
      url: origin,
      browser,
      resultsDir: directory,
      browserTimings: {},
      securityChecks: true,
      timeout: 10000,
    });
    expect(capture.success, JSON.stringify(capture)).toBe(true);
    if (!capture.resultsPath) throw new Error('No capture');
    const timings = readBrowserTimings(
      JSON.parse(
        await readFile(
          path.join(capture.resultsPath, 'browser-timings.json'),
          'utf8',
        ),
      ),
    );
    expect(timings).not.toBeNull();
    expect(timings?.documents.length).toBeGreaterThan(0);
    expect(
      timings?.summaries.every(summary => summary.observedInpMs === null),
    ).toBe(true);
    expect(
      readBrowserSecurityAudit(
        JSON.parse(
          await readFile(
            path.join(capture.resultsPath, 'security-audit.json'),
            'utf8',
          ),
        ),
      ),
    ).not.toBeNull();
  }, 60000);
}
