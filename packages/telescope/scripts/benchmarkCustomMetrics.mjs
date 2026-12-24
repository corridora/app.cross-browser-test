import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance as runnerClock } from 'node:perf_hooks';
import playwright from 'playwright';
import { collectCustomMetrics } from '../dist/src/customMetrics.js';

// A small reproducible qualification fixture, not a fleet overhead budget.
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(
    '<!doctype html><title>Metric overhead</title><script>window.fixture=Array.from({length:20000},(_,i)=>i);</script>',
  );
});
let browser;
const directory = await mkdtemp(path.join(tmpdir(), 'cbt-custom-overhead-'));
const trials = [];
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No fixture listener');
  const url = `http://127.0.0.1:${address.port}`;
  browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  for (let pair = 0; pair < 3; pair++)
    for (const enabled of pair % 2 ? [true, false] : [false, true]) {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      try {
        const page = await context.newPage();
        await page.goto(url);
        const navigation = await page.evaluate(
          () =>
            globalThis.performance.getEntriesByType('navigation')[0].toJSON()
              .loadEventEnd,
        );
        const started = runnerClock.now();
        await collectCustomMetrics(
          page,
          {
            url,
            customMetrics: enabled
              ? [
                  {
                    id: 'sum',
                    name: 'Array sum',
                    revision: 1,
                    type: 'number',
                    kind: 'javascript',
                    scope: 'view',
                    source:
                      'return window.fixture.reduce((sum,value)=>sum+value,0);',
                  },
                ]
              : [],
          },
          directory,
          'view',
        );
        const elapsedMs = runnerClock.now() - started;
        const result = enabled
          ? JSON.parse(
              await readFile(
                path.join(directory, 'custom-metrics.json'),
                'utf8',
              ),
            )
          : null;
        trials.push({
          pair: pair + 1,
          enabled,
          nativeLoadEventMs: navigation,
          collectionElapsedMs: elapsedMs,
          definitionMs: result?.results[0].durationMs ?? 0,
          status: result?.results[0].status ?? 'disabled',
          scalar: result?.results[0].value ?? null,
          restoration: result?.overhead.restoration ?? 'not-needed',
        });
      } finally {
        await context.close();
      }
    }
  const median = values =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = enabled =>
    Object.fromEntries(
      ['nativeLoadEventMs', 'collectionElapsedMs', 'definitionMs'].map(
        field => [
          field,
          median(
            trials
              .filter(row => row.enabled === enabled)
              .map(row => row[field]),
          ),
        ],
      ),
    );
  console.log(
    JSON.stringify(
      {
        fixture: 'typed-array-sum-v1',
        browserVersion: browser.version(),
        pairs: 3,
        off: summary(false),
        on: summary(true),
        trials,
        scope:
          'Post-native collector wall time, including user code, serialization, private writes and isolation restoration. No measured page slowdown or fleet budget is inferred; values are not subtracted.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
