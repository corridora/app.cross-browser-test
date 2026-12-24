import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, access } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import playwright from 'playwright';
import { expect, it } from 'vitest';
import { browserTimingInstrumentation } from '../src/browserTimings.js';
import {
  readBrowserTimings,
  TIMING_TYPES,
} from '../src/captureObservations.js';

it('records a real native prerender activation without a DevTools session or synthetic lifecycle dispatch', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'cbt-native-prerender-'));
  const packets: Record<string, unknown>[] = [];
  let prerenderRequests = 0;
  let complete: (value: Record<string, unknown>) => void = () => {};
  const activated = new Promise<Record<string, unknown>>(resolve => {
    complete = resolve;
  });
  let root = '';
  const script = browserTimingInstrumentation(
    {},
    'fixtureSend',
    'fixtureControl',
  );
  const server = createServer(async (req, res) => {
    if (req.url === '/packet' || req.url === '/activated') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const value = JSON.parse(body);
      if (req.url === '/packet') packets.push(value);
      else complete(value);
      res.end('ok');
      return;
    }
    res.setHeader('content-type', 'text/html');
    res.setHeader('cache-control', 'public,max-age=60');
    if (req.url === '/target') {
      if (req.headers['sec-purpose']?.includes('prerender'))
        prerenderRequests++;
      res.end(`<!doctype html><script>window.fixtureSend=async packet=>fetch('/packet',{method:'POST',body:JSON.stringify(packet)});${script}
      async function finish(){await window.fixtureControl(true);await fetch('/activated',{method:'POST',body:JSON.stringify({prerendering:document.prerendering,activationStart:performance.getEntriesByType('navigation')[0].activationStart})});}
      if(document.prerendering)document.addEventListener('prerenderingchange',()=>setTimeout(finish,100),{once:true});else setTimeout(finish,100);</script><h1>Native prerender target</h1>`);
    } else
      res.end(
        `<!doctype html><script type="speculationrules">{"prerender":[{"source":"list","urls":["${root}/target"],"eagerness":"immediate"}]}</script><p>Native prerender host</p><script>setTimeout(()=>location.href='/target',2500)</script>`,
      );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No native fixture port');
  root = `http://127.0.0.1:${address.port}`;
  const candidates = [
    process.env.CBT_NATIVE_CHROME_BIN,
    process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : process.platform === 'linux'
        ? '/opt/google/chrome/chrome'
        : undefined,
    playwright.chromium.executablePath(),
  ].filter((value): value is string => !!value);
  let executable = '';
  for (const candidate of candidates)
    try {
      await access(candidate);
      executable = candidate;
      break;
    } catch {
      /* try installed browser */
    }
  if (!executable)
    throw new Error(
      'Install Chrome or set CBT_NATIVE_CHROME_BIN for native prerender qualification.',
    );
  const browser = spawn(
    executable,
    [
      '--headless=new',
      // This trusted loopback fixture also runs in the root-only CI container.
      ...(process.env.CI === 'true' && process.getuid?.() === 0
        ? ['--no-sandbox']
        : []),
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-default-apps',
      '--disable-sync',
      `--user-data-dir=${path.join(directory, 'profile')}`,
      root,
    ],
    { stdio: 'ignore' },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      activated,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `No native activation; ${prerenderRequests} prerenders, ${packets.length} packets`,
              ),
            ),
          20000,
        );
      }),
    ]);
    expect(prerenderRequests).toBeGreaterThan(0);
    expect(result.activationStart).toBeGreaterThan(0);
    expect(result.prerendering).toBe(false);
    const last = packets.at(-1)!;
    const entries = packets
      .flatMap(packet => packet.entries as Record<string, unknown>[])
      .map((entry, index) => ({ ...entry, id: index + 1, documentId: 'd1' }));
    const data = readBrowserTimings({
      schemaVersion: 2,
      collector: 'performance-observer-v2',
      scope: 'selected-contexts',
      status: 'ready',
      startedAtEpochMs: Date.now(),
      options: {},
      dropped: 0,
      documents: [
        {
          id: 'd1',
          context: 'main-document',
          contextId: 'f1',
          timeOrigin: last.timeOrigin,
          initialVisibility: last.initialVisibility,
          initialPrerendering: last.initialPrerendering,
          late: false,
          supported: (last.supported as string[]).filter(type =>
            (TIMING_TYPES as readonly string[]).includes(type),
          ),
          enabled: last.enabled,
          failed: last.failed,
          interactionCount: last.interactionCount,
          endTime: last.endTime,
          dropped: last.dropped,
          browserDropped: last.browserDropped,
          clockUncertaintyMs: 1,
          clockMapping: 'epoch-only',
          clockOffsetMs: 0,
          modules: last.modules,
          observerMs: last.observerMs,
          callbacks: last.callbacks,
        },
      ],
      entries,
      summaries: [],
    });
    expect(data, JSON.stringify(last)).not.toBeNull();
    expect(data?.documents[0].initialPrerendering).toBe(true);
    expect(
      data?.entries.some(entry => entry.name === 'prerender-activation'),
    ).toBe(true);
    expect(
      data?.entries.some(entry => (entry.values.activationStart ?? 0) > 0),
    ).toBe(true);
    expect(
      data?.summaries.every(
        summary =>
          summary.observedInpMs === null && summary.blockingMs === null,
      ),
    ).toBe(true);
  } finally {
    if (timer) clearTimeout(timer);
    if (browser.exitCode === null) {
      browser.kill('SIGTERM');
      await once(browser, 'exit');
    }
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
}, 30000);
