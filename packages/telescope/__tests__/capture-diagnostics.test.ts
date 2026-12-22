import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchTest } from '../src/index.js';
import { measureVisualProgress } from '../src/visualMetrics.js';
import type { BrowserTelemetry, VisualProgress } from '../src/types.js';

const rgb = (value: number) => new Uint8Array(32 * 32 * 3).fill(value);
it('integrates measured progress over actual frame intervals and rejects ambiguous or unsettled endpoints', () => {
  const result = measureVisualProgress([
    { ms: 0, rgb: rgb(0) }, { ms: 100, rgb: rgb(128) }, { ms: 500, rgb: rgb(255) },
    { ms: 600, rgb: rgb(255) }, { ms: 700, rgb: rgb(255) },
  ]);
  expect(result.status).toBe('ready');
  expect(result.samples[0].percent).toBe(0);
  expect(result.samples[1].percent).toBeGreaterThan(50);
  expect(result.samples.at(-1)?.percent).toBe(100);
  expect(result.speedIndex).toBeGreaterThan(250);
  expect(result.speedIndex).toBeLessThan(310);
  expect(measureVisualProgress([{ ms: 0, rgb: rgb(0) }, { ms: 100, rgb: rgb(255) }, { ms: 200, rgb: rgb(0) }]).status).toBe('unavailable');
  expect(measureVisualProgress([{ ms: 0, rgb: rgb(0) }, { ms: 100, rgb: rgb(128) }, { ms: 200, rgb: rgb(255) }]).speedIndex).toBeNull();
});

const server = createServer((request, response) => {
  if (request.url === '/data') {
    setTimeout(() => { response.setHeader('Content-Type', 'application/octet-stream'); response.end(Buffer.alloc(65536, 42)); }, 700);
    return;
  }
  response.setHeader('Content-Type', 'text/html');
  response.end(`<!doctype html><body style="margin:0;background:white"><script>
    fetch('/data');
    setTimeout(() => { document.body.style.background = 'gray'; const end = performance.now() + 180; while (performance.now() < end) {} }, 150);
    setTimeout(() => document.body.style.background = 'blue', 500);
    </script></body>`);
});
let origin = '';
let directory = '';
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-diagnostics-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture address unavailable');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  if (directory) await rm(directory, { recursive: true, force: true });
});

it('retains real CPU, task, network and visual evidence in a verified native Chrome capture', async () => {
  const result = await launchTest({ url: origin, browser: 'chrome', resultsDir: directory,
    browserTelemetry: true, visualMetrics: true, frameRate: 10, timeout: 10000 });
  expect(result.success).toBe(true);
  if (!result.resultsPath) throw new Error('Capture output unavailable');
  const telemetry: BrowserTelemetry = JSON.parse(await readFile(path.join(result.resultsPath, 'browser-telemetry.json'), 'utf8'));
  expect(telemetry.scope).toBe('page-main-thread');
  expect(telemetry.samples.length).toBeGreaterThan(2);
  expect(telemetry.samples.some(sample => (sample.cpuPercent ?? 0) > 0)).toBe(true);
  expect(telemetry.samples.some(sample => (sample.mainThreadMs ?? 0) > 50)).toBe(true);
  expect(telemetry.samples.reduce((sum, sample) => sum + (sample.receivedBytes ?? 0), 0)).toBeGreaterThan(60000);
  expect(telemetry.longTasks.some(task => task.durationMs >= 100)).toBe(true);
  expect(telemetry.samples.length).toBeLessThanOrEqual(4096);
  const progress: VisualProgress = JSON.parse(await readFile(path.join(result.resultsPath, 'visual-progress.json'), 'utf8'));
  expect(progress.origin).toBe('navigation');
  expect(progress.samples.length).toBeGreaterThan(3);
  expect(progress.samples.at(-1)?.percent).toBe(100);
  const manifest = JSON.parse(await readFile(path.join(result.resultsPath, 'result.json'), 'utf8'));
  expect(manifest.artifacts['browser-telemetry.json'].sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(manifest.artifacts['visual-progress.json'].size).toBeGreaterThan(0);
  expect(manifest.artifacts['video.webm'].size).toBeGreaterThan(0);
}, 60000);
