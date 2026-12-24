import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import playwright from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BrowserConfig } from '../src/browsers.js';
import { BrowserTimingCollector } from '../src/browserTimings.js';
import { readBrowserTimings } from '../src/captureObservations.js';

let root = '',
  directory = '',
  video = Buffer.alloc(0),
  prerenderRequests = 0;
const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', root || 'http://localhost');
  if (url.pathname === '/video.webm') {
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0,
      end = range?.[2] ? Number(range[2]) : video.length - 1;
    response.writeHead(range ? 206 : 200, {
      'content-type': 'video/webm',
      'content-length': end - start + 1,
      'accept-ranges': 'bytes',
      ...(range
        ? { 'content-range': `bytes ${start}-${end}/${video.length}` }
        : {}),
    });
    response.end(video.subarray(start, end + 1));
    return;
  }
  if (url.pathname === '/worker.js') {
    response.setHeader('content-type', 'text/javascript');
    response.end(
      "setInterval(()=>{performance.mark('PRIVATE_WORKER_LABEL');fetch('/PRIVATE_RESOURCE?token=secret')},80)",
    );
    return;
  }
  if (url.pathname === '/PRIVATE_RESOURCE') {
    response.end('ok');
    return;
  }
  response.setHeader('content-type', 'text/html');
  response.setHeader('cache-control', 'public,max-age=60');
  if (url.pathname === '/modules')
    response.setHeader('Document-Policy', 'js-profiling');
  if (request.headers['sec-purpose']?.includes('prerender'))
    prerenderRequests++;
  if (url.pathname === '/prerender') {
    response.end(
      `<script type="speculationrules">{"prerender":[{"source":"list","urls":["${root}/target"],"eagerness":"immediate"}]}</script><a href="/target">Activate prerender</a>`,
    );
    return;
  }
  if (url.pathname === '/child') {
    response.end(
      '<p>Child content</p><script>setTimeout(()=>{const end=performance.now()+80;while(performance.now()<end){}},100)</script>',
    );
    return;
  }
  const modules = url.pathname === '/modules';
  response.end(`<!doctype html><style>body{margin:0}#content{font:24px sans-serif}</style><h1 id="heading">Native fixture</h1><p id="preserved" elementtiming="existing">Preserve this annotation</p><main id="content">Initial route content</main><div id="container">Container content</div><button id="route">Paint then URL</button><button id="expand">Larger paint</button><a href="/next">Next document</a>
  ${modules ? `<iframe src="/child"></iframe><video muted autoplay src="/video.webm"></video><video id="paused" src="/video.webm" muted></video>` : ''}
  <script>
    window.activations=[];addEventListener('pageshow',event=>activations.push({persisted:event.persisted,time:performance.now()}));
    document.querySelector('#route').onclick=()=>{document.querySelector('#content').textContent='New content triggered by a trusted interaction. '.repeat(20);setTimeout(()=>history.pushState({},'', '/route-changed'),180);};
    document.querySelector('#expand').onclick=()=>{document.querySelector('#content').textContent+=' Larger unrelated content. '.repeat(60);const end=performance.now()+90;while(performance.now()<end){}};
    ${modules ? `window.worker=new Worker('/worker.js');setTimeout(()=>{const end=performance.now()+150;while(performance.now()<end){};document.querySelector('#container').style.marginTop='80px';},200);` : ''}
  </script>`);
});
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-native-contexts-'));
  await promisify(execFile)('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x100:rate=10:duration=2',
    '-an',
    '-c:v',
    'libvpx',
    '-threads',
    '1',
    path.join(directory, 'video.webm'),
  ]);
  video = await readFile(path.join(directory, 'video.webm'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No fixture port');
  root = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await rm(directory, { recursive: true, force: true });
});

it('collects explicitly selected native modules/child contexts and keeps their clocks, privacy and cleanup independent', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const collector = new BrowserTimingCollector({
      detailedAttribution: true,
      childFrames: true,
      workers: true,
      container: true,
      selfProfiling: true,
      annotations: [
        { selector: '#heading', kind: 'element' },
        { selector: '#preserved', kind: 'element' },
        { selector: '#container', kind: 'container' },
      ],
      videoSelectors: ['video:not(#paused)'],
    });
    await collector.start(context, page);
    await page.goto(root + '/modules');
    await page.waitForTimeout(1300);
    expect(
      await page.locator('#heading').getAttribute('elementtiming'),
    ).toMatch(/^cbt-/);
    expect(await page.locator('#preserved').getAttribute('elementtiming')).toBe(
      'existing',
    );
    expect(
      await page
        .locator('#paused')
        .evaluate((node: HTMLVideoElement) => node.paused),
    ).toBe(true);
    await page.getByRole('button', { name: 'Larger paint' }).click();
    await page.waitForTimeout(300);
    const data = await collector.stop();
    expect(readBrowserTimings(data), JSON.stringify(data)).not.toBeNull();
    expect(data.documents.some(doc => doc.context === 'child-frame')).toBe(
      true,
    );
    expect(
      data.documents.some(
        doc =>
          doc.context === 'worker' &&
          doc.late &&
          doc.clockMapping === 'bracketed',
      ),
    ).toBe(true);
    expect(
      data.summaries.every(
        summary =>
          data.documents.find(doc => doc.id === summary.documentId)?.context ===
          'main-document',
      ),
    ).toBe(true);
    const main = data.documents.find(doc => doc.context === 'main-document')!;
    expect(
      main.modules?.find(module => module.name === 'annotations')?.count,
    ).toBeGreaterThan(0);
    expect(
      main.modules?.find(module => module.name === 'container')?.status,
    ).toBe(main.supported.includes('container') ? 'enabled' : 'unsupported');
    expect(
      main.modules?.find(module => module.name === 'self-profiling')?.status,
    ).toMatch(/enabled|partial/);
    expect(
      data.entries.some(
        entry =>
          entry.entryType === 'profile' && entry.profile!.samples.length > 0,
      ),
    ).toBe(true);
    expect(data.entries.some(entry => entry.entryType === 'video-frame')).toBe(
      true,
    );
    expect(
      data.entries.some(entry =>
        entry.sources?.some(
          source => source.previousRect && source.currentRect,
        ),
      ),
    ).toBe(true);
    expect(data.entries.some(entry => entry.tasks?.length)).toBe(true);
    expect(data.entries.some(entry => entry.resourceKey && entry.origin)).toBe(
      true,
    );
    expect(JSON.stringify(data)).not.toMatch(
      /PRIVATE_WORKER_LABEL|PRIVATE_RESOURCE|token=secret/,
    );
    expect(
      await page.locator('#heading').getAttribute('elementtiming'),
    ).toBeNull();
    expect(await page.locator('#preserved').getAttribute('elementtiming')).toBe(
      'existing',
    );
    expect(data.overhead!.observerMs).toBeGreaterThanOrEqual(0);
    expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThanOrEqual(
      1024 * 1024,
    );
    console.log(
      JSON.stringify({
        browser: browser.version(),
        contexts: data.documents.map(doc => ({
          kind: doc.context,
          modules: doc.modules,
        })),
        entries: data.entries.length,
        dropped: data.dropped,
      }),
    );
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);
it('preserves native paint-before-URL histories without attaching a later unrelated interaction', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const collector = new BrowserTimingCollector({});
    await collector.start(context, page);
    await page.goto(root);
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Paint then URL' }).click();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'Larger paint' }).click();
    await page.waitForTimeout(250);
    const data = await collector.stop();
    const soft = data.entries.find(
      entry => entry.entryType === 'soft-navigation',
    );
    expect(soft).toBeTruthy();
    expect(soft?.values.interactionId).toBeGreaterThan(0);
    expect(soft?.initialPaint?.candidate).toBeTruthy();
    const route = data.routes?.find(
      route => route.interactionId === soft?.values.interactionId,
    );
    expect(route?.candidateCount).toBeGreaterThan(0);
    expect(route?.boundary).toBe('capture-end');
    expect(route?.status).toBe('partial');
    expect(
      data.entries
        .filter(
          entry =>
            route?.sourceIds.includes(entry.id) &&
            entry.entryType === 'interaction-contentful-paint',
        )
        .every(entry => entry.values.interactionId === route?.interactionId),
    ).toBe(true);
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);
it('respects denied self-profiling policy and leaves default DOM/context selections unchanged', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const collector = new BrowserTimingCollector({ selfProfiling: true });
    await collector.start(context, page);
    await page.goto(root + '/denied');
    const data = await collector.stop();
    expect(
      data.documents[0].modules?.find(
        module => module.name === 'self-profiling',
      )?.status,
    ).toBe('blocked');
    expect(
      await page.locator('#heading').getAttribute('elementtiming'),
    ).toBeNull();
    expect(data.documents.every(doc => doc.context === 'main-document')).toBe(
      true,
    );
    expect(data.entries.some(entry => entry.profile)).toBe(false);
    await context.close();
  } finally {
    await browser.close();
  }
}, 60000);
it('uses real BFCache identities and reports automation-disabled prerender without invented activation', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const collector = new BrowserTimingCollector({});
    await collector.start(context, page);
    await page.goto(root);
    await page.waitForTimeout(150);
    await collector.flush();
    await page.getByRole('link', { name: 'Next document' }).click();
    await page.waitForTimeout(100);
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Larger paint' }).click();
    await page.waitForTimeout(150);
    const restored = await page.evaluate(() =>
      (
        globalThis as unknown as { activations: { persisted: boolean }[] }
      ).activations.some(value => value.persisted),
    );
    expect(restored).toBe(true);
    const data = await collector.stop();
    expect(
      data.summaries.some(
        summary => summary.activation > 0 && (summary.observedInpMs ?? 0) >= 80,
      ),
      JSON.stringify({
        documents: data.documents,
        summaries: data.summaries,
        entries: data.entries.filter(entry =>
          ['lifecycle', 'event', 'first-input'].includes(entry.entryType),
        ),
        dropped: data.dropped,
      }),
    ).toBe(true);
    expect(
      data.entries.some(
        entry =>
          entry.entryType === 'lifecycle' &&
          entry.name === 'pageshow' &&
          entry.values.persisted === 1 &&
          entry.activation > 0,
      ),
    ).toBe(true);
    expect(
      data.summaries
        .filter(summary => summary.activation > 0)
        .every(summary => summary.blockingMs === null),
    ).toBe(true);
    await context.close();
    const next = await browser.newContext();
    const target = await next.newPage();
    const timings = new BrowserTimingCollector({});
    await timings.start(next, target);
    const cdp = await next.newCDPSession(target);
    const statuses: unknown[] = [];
    await cdp.send('Preload.enable');
    await cdp.send('Page.setPrerenderingAllowed', { isAllowed: true });
    cdp.on('Preload.prerenderStatusUpdated', value => statuses.push(value));
    await target.goto(root + '/prerender');
    await target.waitForTimeout(1500);
    await target
      .getByRole('link', { name: 'Activate prerender' })
      .click({ noWaitAfter: true });
    await target.waitForURL(root + '/target', { waitUntil: 'commit' });
    await target.waitForTimeout(200);
    const activation = await target.evaluate(
      () =>
        (
          performance.getEntriesByType(
            'navigation',
          )[0] as PerformanceNavigationTiming
        ).activationStart,
    );
    expect(prerenderRequests, JSON.stringify(statuses)).toBeGreaterThan(0);
    expect(activation).toBe(0);
    expect(JSON.stringify(statuses)).toContain(
      'PrerenderingDisabledByDevTools',
    );
    const evidence = await timings.stop();
    expect(
      evidence.entries.some(entry => entry.name === 'prerender-activation'),
    ).toBe(false);
    await next.close();
  } finally {
    await browser.close();
  }
}, 60000);

it('bounds real resource pressure and reports interrupted renderer/context collection instead of complete scores', async () => {
  const browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
  });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const collector = new BrowserTimingCollector({});
    await collector.start(context, page);
    await page.goto(root);
    await page.evaluate(async () => {
      for (let batch = 0; batch < 60; batch++)
        await Promise.all(
          Array.from({ length: 50 }, (_, index) =>
            fetch(`/PRIVATE_RESOURCE?batch=${batch}&i=${index}`),
          ),
        );
    });
    const data = await collector.stop();
    expect(data.entries.length).toBeLessThanOrEqual(2000);
    expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThanOrEqual(
      1024 * 1024,
    );
    expect(
      data.dropped +
        data.documents.reduce(
          (sum, doc) => sum + doc.dropped + doc.browserDropped,
          0,
        ),
    ).toBeGreaterThan(0);
    expect(data.status).toBe('partial');
    expect(
      data.summaries.every(
        summary =>
          summary.observedInpMs === null && summary.blockingMs === null,
      ),
    ).toBe(true);
    await context.close();
    const busyContext = await browser.newContext();
    const busy = await busyContext.newPage();
    const timing = new BrowserTimingCollector({});
    await timing.start(busyContext, busy);
    await busy.goto(root);
    await timing.flush();
    const blocked = busy
      .evaluate(() => {
        const end = performance.now() + 3000;
        while (performance.now() < end) {
          /* Deliberately occupy the disposable renderer. */
        }
      })
      .catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 100));
    const stopping = timing.stop();
    expect(timing.stop()).toBe(stopping);
    const partial = await stopping;
    expect(partial.overhead?.flushTimeouts).toBeGreaterThan(0);
    expect(partial.status).toBe('partial');
    expect(
      partial.summaries.every(summary => summary.observedInpMs === null),
    ).toBe(true);
    await busyContext.close();
    await blocked;
  } finally {
    await browser.close();
  }
}, 60000);
for (const name of (['firefox', 'webkit'] as const).filter(name =>
  BrowserConfig.getBrowsers().includes(
    name === 'webkit' ? 'safari' : 'firefox',
  ),
))
  it(`uses installed ${name} public APIs with explicit unsupported outcomes`, async () => {
    const browser = await playwright[name].launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const collector = new BrowserTimingCollector({
        container: true,
        selfProfiling: true,
      });
      await collector.start(context, page);
      await page.goto(root);
      await page.waitForTimeout(200);
      const data = await collector.stop();
      expect(readBrowserTimings(data)).not.toBeNull();
      expect(data.documents.length).toBeGreaterThan(0);
      const doc = data.documents[0];
      for (const module of doc.modules ?? [])
        expect([
          'unsupported',
          'blocked',
          'enabled',
          'unavailable',
          'partial',
        ]).toContain(module.status);
      if (!doc.enabled.includes('event'))
        expect(
          data.summaries.every(summary => summary.observedInpMs === null),
        ).toBe(true);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 60000);
