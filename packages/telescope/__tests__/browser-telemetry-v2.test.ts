import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchTest } from '../src/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import playwright from 'playwright';
import { BrowserTelemetryCollector } from '../src/browserTelemetry.js';
import { BrowserConfig } from '../src/browsers.js';
import type { BrowserTelemetry } from '../src/types.js';
import { readBrowserTelemetry } from '../../web/src/lib/host/telescope-diagnostics.ts';

const server = createServer((request, response) => {
  if (request.url === '/worker') {
    response.setHeader('Content-Type', 'application/javascript');
    response.end(
      'onmessage=()=>{const end=performance.now()+50;while(performance.now()<end){};postMessage("done");}',
    );
    return;
  }
  response.setHeader('Content-Type', 'text/html');
  if (request.url === '/frame') {
    response.end('<body>Child frame</body>');
    return;
  }
  response.end(`<!doctype html><body><div id="work"></div><iframe src="/frame"></iframe><script>
    window.retained = Array.from({length: 20000}, (_, i) => ({i, label:'retained'+i}));
    for(let i=0;i<300;i++){const node=document.createElement('button');node.textContent='Node '+i;node.addEventListener('click',()=>{});document.querySelector('#work').append(node);}
    setTimeout(()=>{const end=performance.now()+150;while(performance.now()<end){}}, 100);
    window.worker = new Worker('/worker'); window.worker.postMessage('run');
    </script></body>`);
});
let origin = '';
beforeAll(async () => {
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
});

function assertBounded(data: BrowserTelemetry) {
  expect(data.schemaVersion).toBe(2);
  expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThanOrEqual(
    1024 * 1024,
  );
  expect(data.segments!.length).toBeLessThanOrEqual(64);
  expect(data.boundaries!.length).toBeLessThanOrEqual(256);
  const projected = readBrowserTelemetry(data);
  expect(projected).not.toBeNull();
  expect(projected?.provenance).not.toHaveProperty('host');
  expect(projected?.provenance).not.toHaveProperty('page');
  expect(JSON.stringify(projected)).not.toContain('private-user-agent');
  return projected!;
}

const runtimeBrowsers = BrowserConfig.getBrowsers().filter(
  (browser): browser is 'chrome' | 'firefox' | 'safari' =>
    ['chrome', 'firefox', 'safari'].includes(browser),
);
describe.each(runtimeBrowsers)('runtime v2 %s', browserName => {
  it('retains actual identity, scoped counters, document gaps and runner boundaries without inferring hardware', async () => {
    const browser =
      browserName === 'chrome'
        ? await playwright.chromium.launch({
            channel: 'chrome',
            headless: true,
          })
        : await (
            browserName === 'firefox' ? playwright.firefox : playwright.webkit
          ).launch({ headless: true });
    const context = await browser.newContext({
      userAgent: 'private-user-agent',
      viewport: { width: 900, height: 700 },
    });
    const page = await context.newPage();
    const collector = new BrowserTelemetryCollector();
    try {
      await collector.start(context, page, {
        url: origin,
        browser: browserName,
        headless: true,
        userAgent: 'private-user-agent',
      });
      await collector.boundary('setup-start');
      await page.goto(origin);
      await collector.boundary('setup-end');
      await collector.boundary('step-start', '0001');
      const popup = await context.newPage();
      await popup.goto(origin + '/frame');
      await popup.close();
      await page.waitForTimeout(950);
      await collector.boundary('step-end', '0001');
      await collector.boundary('custom-metric-start');
      await collector.boundary('custom-metric-end');
      await page.goto(origin.replace('127.0.0.1', 'localhost') + '/next');
      await page.waitForTimeout(650);
      const result = await collector.stop();
      expect(await collector.stop()).toBe(result);
      const data = assertBounded(result);
      expect(data.provenance?.engine).toBe(
        browserName === 'chrome'
          ? 'chromium'
          : browserName === 'firefox'
            ? 'firefox'
            : 'webkit',
      );
      expect(data.provenance?.browserVersion).toBe(browser.version());
      expect(data.provenance?.userAgentSource).toBe('explicit');
      expect(
        data.boundaries?.some(
          value => value.kind === 'step-end' && value.step === '0001',
        ),
      ).toBe(true);
      expect(
        data.segments?.filter(value => value.document !== null).length,
      ).toBeGreaterThan(1);
      expect(result.provenance?.host?.container).toBe('unknown');
      expect(data.provenance?.workers).toBe('not-collected');
      expect(data.provenance?.subframes).toBe('not-separated');
      expect(data.overhead?.popupCount).toBeGreaterThan(0);
      if (browserName === 'chrome') {
        expect(data.counterStatus).toBe('ready');
        expect(data.samples.some(value => (value.heapUsedBytes ?? 0) > 0)).toBe(
          true,
        );
        expect(data.samples.some(value => (value.nodes ?? 0) > 300)).toBe(true);
        expect(data.samples.some(value => (value.listeners ?? 0) >= 300)).toBe(
          true,
        );
        expect(data.samples.some(value => (value.scriptMs ?? 0) > 0)).toBe(
          true,
        );
        expect(
          data.samples.some(
            value => value.gap === 'navigation' && value.cpuPercent === null,
          ),
        ).toBe(true);
        expect(data.overhead!.queries).toBeGreaterThan(3);
        expect(data.overhead!.queryTotalMs).toBeGreaterThanOrEqual(
          data.overhead!.queryMaxMs,
        );
      } else {
        expect(data.cpuStatus).toBe('unsupported');
        expect(data.counterStatus).toBe('unsupported');
        expect(data.samples).toEqual([]);
        expect(
          data.provenance?.pageReported?.hardwareConcurrency,
        ).not.toBeUndefined();
      }
      const count = result.samples.length;
      await page.waitForTimeout(300);
      expect(result.samples.length).toBe(count);
    } finally {
      await collector.stop();
      await context.close();
      await browser.close();
    }
  }, 30000);
});

it('preserves a failed journey with bounded step markers and creates no sidecar when disabled', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'cbt-runtime-journey-'));
  try {
    const disabled = await launchTest({
      url: origin,
      browser: runtimeBrowsers[0] ?? 'chrome',
      headless: true,
      resultsDir: directory,
      browserTelemetry: false,
      timeout: 10000,
    });
    expect(disabled.success).toBe(true);
    await expect(
      access(path.join(disabled.resultsPath!, 'browser-telemetry.json')),
    ).rejects.toThrow();
    const failed = await launchTest({
      url: origin,
      browser: runtimeBrowsers[0] ?? 'chrome',
      headless: true,
      resultsDir: directory,
      browserTelemetry: true,
      userAgent: 'private-user-agent',
      parameters: {
        secretIdentity: {
          type: 'string',
          value: 'private-user-agent',
          secret: true,
        },
      },
      timeout: 10000,
      script: {
        steps: [
          {
            name: 'Load',
            kind: 'navigation',
            run: async ({ page }) => {
              await page.goto(origin);
            },
          },
          {
            name: 'Fail',
            kind: 'interaction',
            run: async () => {
              throw new Error('intentional runtime fixture failure');
            },
          },
        ],
      },
    });
    expect(failed.success).toBe(false);
    const data = JSON.parse(
      await readFile(
        path.join(failed.resultsPath!, 'browser-telemetry.json'),
        'utf8',
      ),
    ) as BrowserTelemetry;
    assertBounded(data);
    expect(JSON.stringify(data)).not.toContain('private-user-agent');
    expect(
      data.boundaries?.some(
        value => value.kind === 'step-end' && value.step === '0002',
      ),
    ).toBe(true);
    expect(data.boundaries?.at(-1)?.kind).toBe('capture-end');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60000);
