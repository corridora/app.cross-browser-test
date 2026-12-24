import { createServer } from 'node:http';
import { once } from 'node:events';
import { performance as runnerClock } from 'node:perf_hooks';
import playwright from 'playwright';
import { BrowserTelemetryCollector } from '../dist/src/browserTelemetry.js';

// Controlled local qualification, never a production performance guarantee.
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<!doctype html><body><script>
    window.retained=Array.from({length:20000},(_,id)=>({id,value:'retained-'+id}));
    const tree=document.createDocumentFragment();for(let i=0;i<2000;i++){const node=document.createElement('div');node.textContent='Node '+i;tree.append(node);}document.body.append(tree);
    setTimeout(()=>{const end=performance.now()+75;while(performance.now()<end){}},100);
    </script></body>`);
});
const rows = [];
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture listener unavailable');
  const url = `http://127.0.0.1:${address.port}`;
  browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  for (let pair = 0; pair < 3; pair++)
    for (const enabled of pair % 2 ? [true, false] : [false, true]) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const collector = enabled ? new BrowserTelemetryCollector() : null;
      try {
        const setup = runnerClock.now();
        await collector?.start(context, page, {
          url,
          browser: 'chrome',
          headless: true,
        });
        const setupMs = runnerClock.now() - setup;
        const started = runnerClock.now();
        await page.goto(url);
        await page.waitForTimeout(750);
        const elapsedMs = runnerClock.now() - started;
        const loadMs = await page.evaluate(
          () =>
            globalThis.performance.getEntriesByType('navigation')[0]?.toJSON()
              .loadEventEnd ?? null,
        );
        const evidence = await collector?.stop();
        rows.push({
          pair: pair + 1,
          enabled,
          setupMs,
          elapsedMs,
          loadMs,
          queryTotalMs: evidence?.overhead?.queryTotalMs ?? 0,
          queryMaxMs: evidence?.overhead?.queryMaxMs ?? 0,
          queries: evidence?.overhead?.queries ?? 0,
          missedTicks: evidence?.overhead?.missedTicks ?? 0,
          dropped: evidence?.dropped ?? 0,
        });
      } finally {
        await collector?.stop();
        await context.close();
      }
    }
  const median = values =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = enabled =>
    Object.fromEntries(
      [
        'setupMs',
        'elapsedMs',
        'loadMs',
        'queryTotalMs',
        'queryMaxMs',
        'queries',
        'missedTicks',
        'dropped',
      ].map(field => [
        field,
        median(
          rows.filter(row => row.enabled === enabled).map(row => row[field]),
        ),
      ]),
    );
  console.log(
    JSON.stringify(
      {
        fixture: 'dom-workload-v1',
        browserVersion: browser.version(),
        pairs: 3,
        off: summary(false),
        on: summary(true),
        trials: rows,
        scope:
          'Local fixture qualification only; query wall time is not page perturbation and is not subtracted.',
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
