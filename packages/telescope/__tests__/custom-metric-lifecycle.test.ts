import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import playwright from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserConfig } from '../src/browsers.js';
import { collectCustomMetrics } from '../src/customMetrics.js';
import { launchTest } from '../src/index.js';
import type {
  CustomMetricResult,
  TelescopeCustomMetric,
} from '../src/types.js';

let origin = '';
let requests = 0;
const server = createServer((request, response) => {
  if (request.url === '/metric-network') requests++;
  response.setHeader('content-type', 'text/html');
  response.setHeader('cache-control', 'public, max-age=3600');
  response.end(
    '<!doctype html><title>Metric fixture</title><p>Native evidence</p><script>window.zero=0;window.$WPT_REQUESTS=[{fabricated:true}];</script>',
  );
});
let root = '';
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'cbt-custom-lifecycle-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture unavailable');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true });
});
const definition = (
  id: string,
  source: string,
  type: TelescopeCustomMetric['type'] = 'number',
): TelescopeCustomMetric => ({
  id,
  name: id,
  source,
  type,
  revision: 1,
  scope: 'view',
  kind: 'javascript',
});
const browsers = BrowserConfig.getBrowsers();
const engines = [
  ...new Set(browsers.map(name => BrowserConfig.browserConfigs[name].engine)),
];
async function document(directory: string) {
  return JSON.parse(
    await readFile(path.join(directory, 'custom-metrics.json'), 'utf8'),
  ) as {
    results: CustomMetricResult[];
    dataObjects: Record<string, boolean>;
    capabilities: {
      profile: string;
      dataObjects: Record<string, { status: string; source: unknown }>;
    };
    overhead: {
      durationMs: number;
      restoration: string;
      cleanupStatus: string;
    };
  };
}

describe.each(engines)('Custom metric lifecycle: %s', engine => {
  const open = () =>
    playwright[engine].launch({
      headless: true,
      timeout: 8000,
      ...(engine === 'chromium' ? { channel: 'chrome' } : {}),
    });

  it('validates all value types and bounds in the parent, preserves private redaction, and never spoofs WPT capabilities', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'values-'));
      const listeners = ['close', 'crash', 'framenavigated'].map(name =>
        page.listenerCount(name),
      );
      await collectCustomMetrics(
        page,
        {
          url: origin,
          parameters: {
            secret: { type: 'string', value: 'sensitive-marker', secret: true },
          },
          customMetrics: [
            definition('zero', 'return 0;'),
            definition('false_value', 'return false;', 'boolean'),
            definition('null_value', 'return null;', 'json'),
            definition('missing', 'return undefined;'),
            definition('nonfinite', 'return Infinity;'),
            definition('nested_nonfinite', 'return {x:NaN};', 'json'),
            definition(
              'cycle',
              'const value={};value.self=value;return value;',
              'json',
            ),
            definition('oversized', 'return "x".repeat(17000);', 'string'),
            definition('mismatch', 'return "zero";'),
            definition('secret', 'return parameters.secret;', 'string'),
            definition('unsupported', 'return typeof $WPT_REQUESTS;', 'string'),
            definition('object', 'return {safe:[0,false,null]};', 'json'),
            definition('throw_value', 'throw new Error("sensitive-marker");'),
          ],
        },
        directory,
        'view',
      );
      const data = await document(directory);
      expect(data.results.map(value => value.status)).toEqual([
        'success',
        'success',
        'null',
        'unavailable',
        'error',
        'error',
        'error',
        'error',
        'error',
        'success',
        'success',
        'success',
        'error',
      ]);
      expect(data.results.slice(0, 3).map(value => value.value)).toEqual([
        0,
        false,
        null,
      ]);
      expect(data.results[9].value).toBe('[redacted]');
      expect(data.results[10].value).toBe('undefined');
      expect(data.dataObjects).toEqual({
        requests: false,
        bodies: false,
        accessibility: false,
        cookies: false,
        dns: false,
      });
      expect(
        Object.values(data.capabilities.dataObjects).every(
          value => value.status === 'unsupported' && value.source === null,
        ),
      ).toBe(true);
      expect(JSON.stringify(data)).not.toContain('sensitive-marker');
      expect(
        data.results.every(
          value => Number.isFinite(value.durationMs) && value.durationMs! >= 0,
        ),
      ).toBe(true);
      expect(data.overhead.durationMs).toBeGreaterThan(0);
      expect(data.overhead.restoration).toBe('restored');
      expect(
        ['close', 'crash', 'framenavigated'].map(name =>
          page.listenerCount(name),
        ),
      ).toEqual(listeners);
      // Definitions cannot fetch fresh HTTP data, and normal browser networking is restored afterward.
      const before = requests;
      await collectCustomMetrics(
        page,
        {
          url: origin,
          customMetrics: [
            definition(
              'offline',
              'return fetch("/metric-network").then(()=>false,()=>true);',
              'boolean',
            ),
          ],
        },
        directory,
        'view',
      );
      expect((await document(directory)).results[0].value).toBe(true);
      expect(requests).toBe(before);
      await page.goto(origin + '/metric-network');
      expect(requests).toBe(before + 1);
    } finally {
      await browser.close();
    }
  }, 30000);

  it.each(['return new Promise(() => {});', 'while (true) {}'])(
    'stops a hung definition and cannot run later definitions after timeout: %s',
    async source => {
      const browser = await open();
      try {
        const page = await browser.newPage();
        await page.goto(origin);
        const directory = await mkdtemp(path.join(root, 'deadline-'));
        const started = Date.now();
        await collectCustomMetrics(
          page,
          {
            url: origin,
            customMetrics: [
              definition('hung', source),
              definition('later', 'return 123;'),
            ],
          },
          directory,
          'view',
        );
        expect(Date.now() - started).toBeLessThan(8000);
        const data = await document(directory);
        expect(data.results.map(value => value.status)).toEqual([
          'timeout',
          'unavailable',
        ]);
        expect(data.results[1]).not.toHaveProperty('value');
        expect(page.isClosed()).toBe(true);
      } finally {
        await browser.close();
      }
    },
    15000,
  );

  it('interrupts in-flight work on abort and marks every remaining definition cancelled', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'abort-'));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 150);
      const started = Date.now();
      try {
        await collectCustomMetrics(
          page,
          {
            url: origin,
            signal: controller.signal,
            customMetrics: [
              definition('cancel', 'return new Promise(() => {});'),
              definition('later', 'return 123;'),
            ],
          },
          directory,
          'view',
        );
      } finally {
        clearTimeout(timer);
      }
      expect(Date.now() - started).toBeLessThan(1800);
      expect(
        (await document(directory)).results.map(value => value.status),
      ).toEqual(['cancelled', 'cancelled']);
      expect(page.isClosed()).toBe(true);
    } finally {
      await browser.close();
    }
  }, 15000);

  it('detects same-URL document replacement instead of accepting values from a new document', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      // Reload a local data document: collection intentionally blocks fresh HTTP navigation.
      await page.goto('data:text/html,<title>Same URL</title>');
      const directory = await mkdtemp(path.join(root, 'document-'));
      const collection = collectCustomMetrics(
        page,
        {
          url: origin,
          customMetrics: [
            definition('document', 'return new Promise(() => {});'),
            definition('later', 'return 123;'),
          ],
        },
        directory,
        'view',
      );
      await page.waitForTimeout(100);
      await page
        .reload({ waitUntil: 'domcontentloaded' })
        .catch(() => undefined);
      await collection;
      const data = await document(directory);
      expect(data.results[0].status).toBe('error');
      expect(data.results[0].reason).toBe('document-changed');
      expect(data.results[1].status).toBe('unavailable');
    } finally {
      await browser.close();
    }
  }, 15000);

  it('retains explicit unavailable results when the page closes during evaluation', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'closed-'));
      const collection = collectCustomMetrics(
        page,
        {
          url: origin,
          customMetrics: [
            definition('closed', 'return new Promise(() => {});'),
          ],
        },
        directory,
        'view',
      );
      await page.waitForTimeout(100);
      await page.close();
      await collection;
      expect((await document(directory)).results[0]).toMatchObject({
        status: 'unavailable',
        reason: 'page-closed',
      });
    } finally {
      await browser.close();
    }
  }, 15000);

  it('does not evaluate already-cancelled work or retain redaction-expanded oversized output', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'preabort-'));
      const controller = new AbortController();
      controller.abort();
      await collectCustomMetrics(
        page,
        {
          url: origin,
          signal: controller.signal,
          customMetrics: [
            definition('early', 'window.executed=true;return 1;'),
          ],
        },
        directory,
        'view',
      );
      expect(await page.evaluate(() => 'executed' in window)).toBe(false);
      expect((await document(directory)).results[0].status).toBe('cancelled');
      await collectCustomMetrics(
        page,
        {
          url: origin,
          parameters: { short: { type: 'string', value: 'a', secret: true } },
          customMetrics: [
            definition('expansion', 'return "a".repeat(10000);', 'string'),
          ],
        },
        directory,
        'view',
      );
      expect((await document(directory)).results[0]).toMatchObject({
        status: 'error',
        reason: 'output-limit',
      });
    } finally {
      await browser.close();
    }
  }, 15000);

  it('keeps secret numeric and boolean parameters out of scalar and JSON outputs', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'typed-secret-'));
      await collectCustomMetrics(
        page,
        {
          url: origin,
          parameters: {
            n: { type: 'number', value: 42, secret: true },
            b: { type: 'boolean', value: true, secret: true },
          },
          customMetrics: [
            definition('numeric', 'return parameters.n;'),
            definition('boolean_value', 'return parameters.b;', 'boolean'),
            definition(
              'json_value',
              'return {n:parameters.n,b:parameters.b};',
              'json',
            ),
          ],
        },
        directory,
        'view',
      );
      const values = (await document(directory)).results;
      expect(values.map(value => value.status)).toEqual([
        'unavailable',
        'unavailable',
        'success',
      ]);
      expect(values[0].reason).toBe('redacted-value');
      expect(values[1].reason).toBe('redacted-value');
      expect(values[2].value).toEqual({ n: '[redacted]', b: '[redacted]' });
    } finally {
      await browser.close();
    }
  }, 15000);

  it('rejects page-overridden serialization that claims a non-finite scalar', async () => {
    const browser = await open();
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'parent-validation-'));
      await collectCustomMetrics(
        page,
        {
          url: origin,
          customMetrics: [
            definition('overflow', 'JSON.stringify=()=>"1e999";return 1;'),
          ],
        },
        directory,
        'view',
      );
      expect((await document(directory)).results[0]).toMatchObject({
        status: 'error',
        reason: 'invalid-json-value',
      });
    } finally {
      await browser.close();
    }
  }, 15000);
});

it.skipIf(!engines.includes('chromium'))(
  'persists a Chromium renderer crash as unavailable without waiting for the metric deadline',
  async () => {
    const browser = await playwright.chromium.launch({
      channel: 'chrome',
      headless: true,
    });
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const directory = await mkdtemp(path.join(root, 'crash-'));
      const session = await page.context().newCDPSession(page);
      const collection = collectCustomMetrics(
        page,
        {
          url: origin,
          customMetrics: [definition('crash', 'return new Promise(() => {});')],
        },
        directory,
        'view',
      );
      await page.waitForTimeout(100);
      void session.send('Page.crash').catch(() => undefined);
      await collection;
      expect((await document(directory)).results[0]).toMatchObject({
        status: 'unavailable',
        reason: 'page-crashed',
      });
      await session.detach().catch(() => undefined);
    } finally {
      await browser.close();
    }
  },
  15000,
);

it('retains hash-verified native evidence when a browser definition times out', async () => {
  const browser = browsers[0];
  const result = await launchTest({
    url: origin,
    browser,
    headless: true,
    resultsDir: root,
    customMetrics: [definition('hung', 'while (true) {}')],
    timeout: 10000,
  });
  if (!result.success) throw new Error(result.error);
  const manifest = JSON.parse(
    await readFile(path.join(result.resultsPath, 'result.json'), 'utf8'),
  );
  for (const name of [
    'pageload.har',
    'metrics.json',
    'custom-metrics.json',
    'screenshot.png',
  ]) {
    const bytes = await readFile(path.join(result.resultsPath, name));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      manifest.artifacts[name].sha256,
    );
  }
  expect((await document(result.resultsPath)).results[0].status).toBe(
    'timeout',
  );
}, 30000);
