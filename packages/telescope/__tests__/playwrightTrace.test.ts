import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { launchTest } from '../src/index.js';
import { DEFAULT_OPTIONS } from '../src/defaultOptions.js';
import { parseTelescopeCaptureOptions } from '../src/managedOptions.js';
import {
  parseLocalOptions,
  reusableLocalOptions,
} from '../src/localOptions.js';
import type { ResultManifest } from '../src/types.js';

const root = mkdtempSync(path.join(tmpdir(), 'cbt-playwright-trace-'));
const server = createServer((request, response) => {
  response.setHeader(
    'Content-Type',
    request.url === '/payload' ? 'application/json' : 'text/html',
  );
  response.setHeader('X-Private-Response', 'trace-response-secret');
  response.end(
    request.url === '/payload'
      ? '{"marker":"trace-response-payload"}'
      : '<h1>Trace fixture</h1><script>fetch("/payload",{method:"POST",body:"trace-request-payload"}).then(r=>r.json()).then(()=>console.log("trace-loaded"))</script>',
  );
});
let url: string;
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture listener');
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
});

test('trace is off by default and strictly validated through every runner entry point', () => {
  expect(DEFAULT_OPTIONS.includePlaywrightReport).toBe(false);
  expect(
    parseTelescopeCaptureOptions({ includePlaywrightReport: false }),
  ).toEqual({});
  expect(
    parseTelescopeCaptureOptions({ includePlaywrightReport: true })
      .includePlaywrightReport,
  ).toBe(true);
  expect(() =>
    parseTelescopeCaptureOptions({ includePlaywrightReport: 'true' }),
  ).toThrow();
  const options = parseLocalOptions({ url, includePlaywrightReport: true });
  expect(reusableLocalOptions(options).includePlaywrightReport).toBe(true);
});

test.each([false, true])(
  'native capture includes trace only when enabled: %s',
  async enabled => {
    const result = await launchTest({
      url,
      browser: 'chromium',
      resultsDir: root,
      includePlaywrightReport: enabled,
      headers: { 'X-Private': 'trace-request-secret' },
      sensitiveHeaders: ['X-Private', 'X-Private-Response'],
      timeout: 10_000,
    });
    if (!result.success) throw new Error(result.error);
    const directory = path.join(root, result.testId);
    const filename = path.join(directory, 'playwright-trace.zip');
    expect(existsSync(filename)).toBe(enabled);
    const manifest = JSON.parse(
      readFileSync(path.join(directory, 'result.json'), 'utf8'),
    ) as ResultManifest;
    expect(Boolean(manifest.artifacts['playwright-trace.zip'])).toBe(enabled);
    if (!enabled) return;
    const zip = new AdmZip(filename);
    const trace = zip.readAsText('trace.trace');
    expect(trace).toContain('"method":"goto"');
    expect(trace).toContain('frame-snapshot');
    const network = zip.readAsText('trace.network');
    expect(network).toContain('/payload');
    expect(network).not.toContain('postData');
    expect(network).not.toContain('"_sha1"');
    for (const entry of zip.getEntries()) {
      const content = entry.getData().toString('utf8');
      expect(content).not.toContain('trace-request-secret');
      expect(content).not.toContain('trace-response-secret');
      expect(content).not.toContain('trace-response-payload');
    }
  },
  60_000,
);

test('opted-in payloads remain viewable in a native trace', async () => {
  const result = await launchTest({
    url,
    browser: 'chromium',
    resultsDir: root,
    includePlaywrightReport: true,
    captureRequestBodies: true,
    captureResponseBodies: true,
    timeout: 10_000,
  });
  if (!result.success) throw new Error(result.error);
  const zip = new AdmZip(
    path.join(root, result.testId, 'playwright-trace.zip'),
  );
  const combined = zip
    .getEntries()
    .map(entry => entry.getData().toString('utf8'))
    .join('\n');
  expect(combined).toContain('trace-response-payload');
  expect(combined).toContain('trace-request-payload');
}, 60_000);

test('failed scripted sessions retain one full-session trace', async () => {
  const result = await launchTest({
    url,
    browser: 'chromium',
    resultsDir: root,
    includePlaywrightReport: true,
    script: {
      steps: [
        {
          name: 'Load page',
          kind: 'navigation',
          run: async ({ page }) => {
            await page.goto(url);
          },
        },
        {
          name: 'Failure',
          kind: 'interaction',
          run: async ({ page }) => {
            await page.locator('h1').click();
            throw new Error('trace-fixture-failure');
          },
        },
      ],
    },
    timeout: 10_000,
  });
  expect(result.success).toBe(false);
  if (!result.testId) throw new Error('Failed capture has no identity');
  const directory = path.join(root, result.testId);
  const zip = new AdmZip(path.join(directory, 'playwright-trace.zip'));
  expect(zip.readAsText('trace.trace')).toContain('"method":"goto"');
  expect(zip.readAsText('trace.trace')).toContain('"method":"click"');
  const manifest = JSON.parse(
    readFileSync(path.join(directory, 'result.json'), 'utf8'),
  ) as ResultManifest;
  expect(manifest.status).toBe('failed');
  expect(manifest.artifacts['playwright-trace.zip']).toBeTruthy();
}, 60_000);
