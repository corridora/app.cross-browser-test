import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserConfig } from '../src/browsers.js';
import { BrowserTrace } from '../src/browserTrace.js';
import { parseResultManifest } from '../src/contracts.js';
import { DEFAULT_OPTIONS } from '../src/defaultOptions.js';
import { launchTest } from '../src/index.js';
import {
  parseLocalOptions,
  reusableLocalOptions,
} from '../src/localOptions.js';
import { parseTelescopeCaptureOptions } from '../src/managedOptions.js';
import type { HarData } from '../src/types.js';

const target = 'https://example.test/';
const parent = /^00-((?!0{32})[a-f0-9]{32})-((?!0{16})[a-f0-9]{16})-01$/;

it('accepts an explicit boolean and retains only the setting for reruns', () => {
  expect(DEFAULT_OPTIONS.traceContext).toBe(false);
  expect(parseTelescopeCaptureOptions({ traceContext: false })).toEqual({});
  expect(parseTelescopeCaptureOptions({ traceContext: true }, 'edge')).toEqual({
    traceContext: true,
  });
  expect(() =>
    parseTelescopeCaptureOptions({ traceContext: 'true' }),
  ).toThrow();
  const config = parseLocalOptions({
    url: target,
    traceContext: true,
    browser: 'chrome',
  });
  expect(reusableLocalOptions(config).traceContext).toBe(true);
});

it.each(['firefox', 'safari'] as const)(
  'rejects an unsupported opt-in before launching %s',
  async browser => {
    const options = { url: target, traceContext: true, browser };
    expect(() => parseLocalOptions(options)).toThrow(/Chromium-based/);
    const result = await launchTest(options);
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/Chromium-based/),
    });
  },
);

it('generates one application trace per test and an independent parent per request', () => {
  const trace = new BrowserTrace({ url: target });
  const first = trace.headers(target, {})!;
  const next = trace.headers(target + 'resource', {})!;
  const other = new BrowserTrace({ url: target }).headers(target, {})!;
  expect(first.traceparent).toMatch(parent);
  expect(first.tracestate).toBe('corridora=cbt');
  expect(next.traceparent).not.toBe(first.traceparent);
  expect(parent.exec(next.traceparent)![1]).toBe(
    parent.exec(first.traceparent)![1],
  );
  expect(parent.exec(other.traceparent)![1]).not.toBe(
    parent.exec(first.traceparent)![1],
  );
});

it('leaves caller context, other origins and independently followed redirects alone', () => {
  const trace = new BrowserTrace({
    url: target,
    delay: { delayed: 10 },
    delayUsing: 'fulfill',
  });
  expect(trace.headers(target, { TraceParent: 'custom' })).toBeUndefined();
  expect(trace.headers(target, { TraceState: 'user=test' })).toBeUndefined();
  for (const url of [
    'http://example.test/',
    'https://example.test:8080/',
    'https://example.test.invalid/',
    target + 'delayed',
  ])
    expect(trace.headers(url, {})).toBeUndefined();
});

const received = new Map<string, IncomingHttpHeaders[]>();
function record(url: string, headers: IncomingHttpHeaders) {
  const list = received.get(url) ?? [];
  list.push(headers);
  received.set(url, list);
}
const thirdParty = createServer((req, res) => {
  record(req.url!, req.headers);
  if (req.url === '/third.js') {
    res.writeHead(302, { location: origin + '/return.js' }).end();
    return;
  }
  res.setHeader('content-type', 'text/javascript');
  res.end('');
});
let otherOrigin: string;
const server = createServer((req, res) => {
  record(req.url!, req.headers);
  if (req.url === '/simple') {
    res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Simple</p>');
    return;
  }
  if (req.url === '/return.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end('');
    return;
  }
  if (req.url === '/redirect') {
    res.writeHead(302, { location: otherOrigin + '/outside.js' }).end();
    return;
  }
  if (req.url === '/asset.css') {
    res
      .writeHead(200, {
        'content-type': 'text/css',
        'cache-control': 'public, max-age=3600',
      })
      .end('body { color: blue }');
    return;
  }
  res.writeHead(200, {
    'content-type': 'text/html',
    'cache-control': 'no-store',
  });
  res.end(`<!doctype html><link rel="stylesheet" href="/asset.css">
    <script src="/redirect"></script><script src="${otherOrigin}/third.js"></script>`);
});
async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing server port');
  return `http://127.0.0.1:${address.port}`;
}
let origin: string;
let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-trace-'));
  origin = await listen(server);
  otherOrigin = await listen(thirdParty);
});
afterAll(async () => {
  for (const local of [server, thirdParty]) {
    local.closeAllConnections();
    local.close();
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

const browser = BrowserConfig.getBrowsers().find(
  name => BrowserConfig.browserConfigs[name].engine === 'chromium',
);
describe.runIf(browser)('Chromium trace propagation', () => {
  it('sends no trace headers and retains no ID by default', async () => {
    received.clear();
    const result = await launchTest({
      url: origin + '/simple',
      browser,
      headless: true,
      resultsDir: directory,
    });
    if (!result.success) throw new Error(result.error);
    const headers = received.get('/simple')![0];
    expect(headers.traceparent).toBeUndefined();
    expect(headers.tracestate).toBeUndefined();
    const manifest = await readFile(
      path.join(result.resultsPath, 'result.json'),
      'utf8',
    );
    expect(parseResultManifest(JSON.parse(manifest)).traceId).toBeUndefined();
  }, 60000);
  it.each([false, true])(
    'propagates W3C context on the wire and into private artifacts (repeat=%s)',
    async repeatView => {
      received.clear();
      const result = await launchTest({
        url: origin + '/start',
        browser,
        traceContext: true,
        headless: true,
        resultsDir: directory,
        repeatView,
        agentExtra: 'CBT/%CACHED%',
        headers: { 'X-Fixture': 'kept' },
      });
      if (!result.success) throw new Error(result.error);
      const read = async (name: string) =>
        readFile(path.join(result.resultsPath, name), 'utf8');
      const manifest = parseResultManifest(
        JSON.parse(await read('result.json')),
      );
      const traceId = manifest.traceId;
      if (!traceId) throw new Error('Missing application trace ID');
      expect(traceId).toMatch(/^[0-9a-f]{32}$/);
      for (const invalid of ['0'.repeat(32), 'A'.repeat(32), 'invalid']) {
        expect(() =>
          parseResultManifest({ ...manifest, traceId: invalid }),
        ).toThrow();
      }
      expect(await read('config.json')).not.toContain(traceId);
      expect(received.get('/start')).toHaveLength(repeatView ? 2 : 1);
      expect(received.get('/asset.css')).toHaveLength(1);
      const ids = new Set<string>();
      for (const key of ['/start', '/asset.css', '/redirect', '/return.js']) {
        for (const headers of received.get(key)!) {
          expect(headers['x-fixture']).toBe('kept');
          expect(headers.traceparent).toMatch(parent);
          const [, id, span] = parent.exec(headers.traceparent!)!;
          expect(id).toBe(traceId);
          expect(ids.has(span)).toBe(false);
          ids.add(span);
          expect(headers.tracestate).toBe('corridora=cbt');
          if (!repeatView) expect(headers['x-telescope-id']).toBeTruthy();
        }
      }
      for (const key of ['/outside.js', '/third.js']) {
        for (const headers of received.get(key)!) {
          expect(headers.traceparent).toBeUndefined();
          expect(headers.tracestate).toBeUndefined();
          if (!repeatView) expect(headers['x-telescope-id']).toBeTruthy();
        }
      }
      for (const name of [
        'pageload.har',
        ...(repeatView
          ? ['steps/0001/pageload.har', 'steps/0002/pageload.har']
          : []),
      ]) {
        const har: HarData = JSON.parse(await read(name));
        const entry = har.log.entries.find(
          entry => entry.request.url === origin + '/start',
        );
        if (!entry) throw new Error(`Missing navigation in ${name}`);
        const headers = Object.fromEntries(
          entry.request.headers.map(h => [h.name.toLowerCase(), h.value]),
        );
        const view = name.includes('0002') ? 1 : 0;
        expect(headers.traceparent).toBe(
          received.get('/start')![view].traceparent,
        );
        expect(headers.tracestate).toBe('corridora=cbt');
      }
    },
    60000,
  );

  it.each([false, true])(
    'respects sensitive headers and caller context (custom=%s)',
    async custom => {
      received.clear();
      const supplied = {
        TraceParent: '00-0123456789abcdef0123456789abcdef-123456789abcdef0-00',
        TraceState: 'fixture=user',
      };
      const result = await launchTest({
        url: origin + '/simple',
        browser,
        traceContext: true,
        headless: true,
        resultsDir: directory,
        ...(custom
          ? { headers: supplied }
          : { sensitiveHeaders: ['TraceParent', 'TraceState'] }),
      });
      if (!result.success) throw new Error(result.error);
      const read = async (name: string) =>
        readFile(path.join(result.resultsPath, name), 'utf8');
      const headers = received.get('/simple')![0];
      const har = await read('pageload.har');
      expect(
        parseResultManifest(JSON.parse(await read('result.json'))).traceId,
      ).toBeUndefined();
      if (custom) {
        expect(headers.traceparent).toBe(supplied.TraceParent);
        expect(headers.tracestate).toBe(supplied.TraceState);
        expect(har).toContain(supplied.TraceParent);
      } else {
        expect(headers.traceparent).toMatch(parent);
        expect(headers.tracestate).toBe('corridora=cbt');
        expect(har).not.toMatch(/traceparent|tracestate|corridora=cbt/i);
        expect(await read('result.json')).not.toContain(
          parent.exec(headers.traceparent!)![1],
        );
      }
    },
    60000,
  );
});
