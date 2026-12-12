import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { launchTest } from '../src/index.js';
import { TestRunner } from '../src/testRunner.js';
import { parseResultManifest } from '../src/contracts.js';

afterEach(() => vi.restoreAllMocks());

it.each([
  'timeout',
  'script-timeout',
  'browser-closed',
  'startup',
  'finalization',
])(
  'preserves the failure category in the portable capture (%s)',
  async failure => {
    const root = await mkdtemp(path.join(tmpdir(), 'cbt-outcomes-'));
    const server = createServer((request, response) => {
      if (request.url === '/pending.png') return;
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        failure === 'timeout'
          ? '<!doctype html><h1>Partial page</h1><script>fetch("/pending.png")</script>'
          : '<!doctype html><h1>Complete page</h1>',
      );
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      if (failure === 'startup')
        vi.spyOn(TestRunner.prototype, 'createBrowser').mockRejectedValue(
          new Error('Browser launch unavailable'),
        );
      if (failure === 'finalization')
        vi.spyOn(TestRunner.prototype, 'postProcess').mockRejectedValue(
          new Error('Result processing unavailable'),
        );
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Missing fixture address');
      const result = await launchTest({
        url: `http://127.0.0.1:${address.port}/`,
        browser: 'chromium',
        resultsDir: root,
        headless: true,
        timeout: failure === 'timeout' ? 3000 : 10_000,
        ...(failure === 'script-timeout' || failure === 'browser-closed'
          ? {
              script: {
                steps: [
                  {
                    name: 'Test action',
                    kind: 'navigation' as const,
                    timeout: 1500,
                    run: async ({ page, url: target }) => {
                      await page.goto(target);
                      if (failure === 'browser-closed') {
                        await page.close();
                        throw new Error('Browser page closed');
                      }
                      await new Promise<void>(() => {});
                    },
                  },
                ],
              },
            }
          : {}),
        html: false,
        zip: false,
      });
      expect(result.success).toBe(false);
      if (result.success || !result.resultsPath)
        throw new Error('Expected a saved failure');
      const manifest = parseResultManifest(
        JSON.parse(
          await readFile(path.join(result.resultsPath, 'result.json'), 'utf8'),
        ),
      );
      expect(manifest.status).toBe('failed');
      expect(manifest.failureKind).toBe(
        ['timeout', 'script-timeout'].includes(failure) ? 'test' : 'execution',
      );
      if (failure === 'timeout') {
        expect(manifest.error).toContain('Timeout');
        expect(manifest.artifacts['screenshot.png']).toBeTruthy();
        expect(manifest.artifacts['pageload.har']).toBeTruthy();
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);
