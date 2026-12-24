import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import type { BrowserContext, Page } from 'playwright';
import { BrowserTelemetryCollector } from '../src/browserTelemetry.js';
import { readBrowserTelemetry } from '../../web/src/lib/host/telescope-diagnostics.ts';

it('bounds long captures and boundaries, separates reset/failed windows, and releases diagnostic sessions', async () => {
  vi.useFakeTimers({
    toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  });
  let count = 0,
    counter = 0,
    detached = 0,
    sessions = 0,
    clockQueries = 0;
  const frame = {
    evaluate: async () => {
      clockQueries++;
      return 1000;
    },
  };
  const page = Object.assign(new EventEmitter(), {
    mainFrame: () => frame,
    viewportSize: () => ({ width: 800, height: 600 }),
    evaluate: async () => undefined,
    isClosed: () => false,
  });
  const context = Object.assign(new EventEmitter(), {
    browser: () => ({
      browserType: () => ({ name: () => 'chromium' }),
      version: () => '145.0.0.0',
    }),
    exposeBinding: async () => undefined,
    addInitScript: async () => undefined,
    newCDPSession: async () => {
      const wall = sessions++ === 0;
      return Object.assign(new EventEmitter(), {
        detach: async () => {
          detached++;
        },
        send: async (command: string) => {
          if (command === 'Memory.getDOMCounters')
            return {
              documents: 1,
              nodes: 100,
              listeners: 999,
              jsEventListeners: 3,
            };
          if (command !== 'Performance.getMetrics') return {};
          if (wall) {
            count++;
            if (count === 20) counter = 0;
            else counter += 0.05;
            if (count === 30) throw new Error('Simulated target query failure');
          }
          if (!wall && count === 35)
            throw new Error('Simulated CPU query failure');
          return {
            metrics: [
              ['TaskDuration', counter],
              ['ScriptDuration', counter / 2],
              ['LayoutDuration', counter / 4],
              ['RecalcStyleDuration', counter / 8],
              ['JSHeapUsedSize', 2000000],
              ['JSHeapTotalSize', 4000000],
            ].map(([name, value]) => ({ name, value })),
          };
        },
      });
    },
  });
  const collector = new BrowserTelemetryCollector();
  try {
    await collector.start(
      context as unknown as BrowserContext,
      page as unknown as Page,
      { url: 'https://example.invalid/', browser: 'chrome' },
    );
    await vi.advanceTimersByTimeAsync(250 * 40);
    for (let index = 0; index < 70; index++) page.emit('framenavigated', frame);
    await vi.advanceTimersByTimeAsync(250 * 5000);
    const completedClockQueries = clockQueries;
    page.emit('framenavigated', frame);
    await vi.advanceTimersByTimeAsync(0);
    expect(clockQueries).toBe(completedClockQueries);
    for (let index = 0; index < 300; index++)
      await collector.boundary('step-end', String(index + 1).padStart(4, '0'));
    const data = await collector.stop();
    expect(data.samples.length).toBeLessThanOrEqual(2048);
    expect(data.segments?.length).toBeLessThanOrEqual(64);
    expect(data.boundaries?.length).toBeLessThanOrEqual(256);
    expect(Buffer.byteLength(JSON.stringify(data))).toBeLessThanOrEqual(
      1024 * 1024,
    );
    expect(
      data.samples.some(
        sample => sample.gap === 'counter-reset' && sample.cpuPercent === null,
      ),
    ).toBe(true);
    expect(
      data.samples.some(
        sample =>
          sample.gap === 'query-failed' && sample.heapUsedBytes === null,
      ),
    ).toBe(true);
    expect(data.dropped).toBeGreaterThan(0);
    expect(data.overhead?.queryFailures).toBeGreaterThanOrEqual(2);
    expect(data.status).toBe('partial');
    expect(readBrowserTelemetry(data)).not.toBeNull();
    expect(detached).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
    const frozen = JSON.stringify(data);
    await vi.advanceTimersByTimeAsync(10000);
    expect(JSON.stringify(await collector.stop())).toBe(frozen);
  } finally {
    await collector.stop();
    vi.useRealTimers();
  }
});
