import { createServer } from 'node:http';
import { once } from 'node:events';
import { performance as clock } from 'node:perf_hooks';
import playwright from 'playwright';
import { BrowserTimingCollector } from '../dist/src/browserTimings.js';
import { readBrowserTimingOptions } from '../dist/src/captureObservations.js';

// Local qualification only. No managed submission, telemetry publication or default-policy change.
const options = readBrowserTimingOptions(
  JSON.parse(process.env.CBT_TIMING_BENCH_OPTIONS ?? '{}'),
);
if (!options) throw new Error('Choose valid browser timing options.');
const server = createServer((request, response) => {
  response.setHeader('content-type', 'text/html');
  response.setHeader('Document-Policy', 'js-profiling');
  response.end(
    `<!doctype html><main id="content">${'<p>Controlled fixture row</p>'.repeat(1500)}</main><button>Work</button><script>document.querySelector('button').onclick=()=>{const end=performance.now()+24;while(performance.now()<end){};document.querySelector('main').style.paddingTop=(Math.random()*5)+'px';};</script>`,
  );
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
const rows = [];
let browser;
try {
  browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  for (let pair = 0; pair < 3; pair++)
    for (const enabled of pair % 2 ? [true, false] : [false, true]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const collector = enabled ? new BrowserTimingCollector(options) : null;
      try {
        const setup = clock.now();
        await collector?.start(context, page);
        const setupMs = clock.now() - setup;
        const start = clock.now();
        await page.goto(`http://127.0.0.1:${port}/`);
        for (let count = 0; count < 10; count++)
          await page.getByRole('button', { name: 'Work' }).click();
        await collector?.flush();
        await page.goto(`http://127.0.0.1:${port}/next`);
        await page.waitForTimeout(100);
        const elapsedMs = clock.now() - start;
        const data = await collector?.stop();
        rows.push({
          pair: pair + 1,
          enabled,
          setupMs,
          elapsedMs,
          observerMs: data?.overhead?.observerMs ?? 0,
          flushMs: data?.overhead?.flushMs ?? 0,
          packets: data?.overhead?.packets ?? 0,
          entries: data?.entries.length ?? 0,
          documents: data?.documents.length ?? 0,
          bytes: data ? Buffer.byteLength(JSON.stringify(data)) : 0,
          dropped: data?.dropped ?? 0,
        });
      } finally {
        await collector?.stop();
        await context.close();
      }
    }
  const median = values =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  console.log(
    JSON.stringify(
      {
        kind: 'local-native-timing-qualification',
        browser: browser.version(),
        node: process.version,
        platform: process.platform,
        architecture: process.arch,
        rows,
        medianElapsedMs: {
          off: median(
            rows.filter(row => !row.enabled).map(row => row.elapsedMs),
          ),
          on: median(rows.filter(row => row.enabled).map(row => row.elapsedMs)),
        },
        limitations:
          'Three local pairs are not fleet overhead thresholds or a production/default-on decision. Observer/flush accounting is not page slowdown and is never subtracted.',
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
