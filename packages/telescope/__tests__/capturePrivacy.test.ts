import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { BrowserContext } from 'playwright';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { BrowserConfig } from '../src/browsers.js';
import {
  capturedOptions,
  redactSensitiveHeaderValues,
  sanitizeCapturedHar,
} from '../src/capturePrivacy.js';
import { launchTest } from '../src/index.js';
import {
  parseLocalOptions,
  reusableLocalOptions,
} from '../src/localOptions.js';
import { TestRunner } from '../src/testRunner.js';
import type { LaunchOptions } from '../src/types.js';

const secret = 'sensitive-header-fixture';
interface CaptureHar {
  log: {
    entries: {
      request: {
        url: string;
        headers: { name: string; value: string }[];
        postData?: { text?: string };
        cookies?: unknown[];
      };
      response: {
        headers: { name: string; value: string }[];
        content: {
          text?: string;
          encoding?: string;
          _file?: string;
          _sha1?: string;
        };
        cookies?: unknown[];
      };
    }[];
  };
}
const options: LaunchOptions = {
  url: 'https://example.com/',
  headers: { 'X-Private': secret, Accept: 'application/json' },
  sensitiveHeaders: [
    'x-PRIVATE',
    'Cookie',
    'set-COOKIE',
    'X-Response-Private',
    'Authorization',
  ],
  command: ['--headers', JSON.stringify({ 'X-Private': secret })],
};
const fixture = (): CaptureHar => ({
  log: {
    entries: [
      {
        request: {
          url: options.url,
          headers: [
            { name: 'X-PRIVATE', value: secret },
            { name: 'Accept', value: 'application/json' },
          ],
          cookies: [{ name: 'session', value: 'private-cookie' }],
          postData: { text: 'request-body' },
        },
        response: {
          headers: [{ name: 'X-Response-Private', value: 'private-response' }],
          cookies: [{ name: 'session', value: 'private-cookie' }],
          content: {
            text: 'response-body',
            encoding: 'base64',
            _file: 'body',
            _sha1: 'body',
          },
        },
      },
    ],
  },
});

describe('Capture privacy filtering', () => {
  test('omits sensitive headers, cookie mirrors, and both bodies by default', () => {
    const har = sanitizeCapturedHar(fixture(), options) as CaptureHar;
    const entry = har.log.entries[0];
    expect(entry.request.headers).toEqual([
      { name: 'Accept', value: 'application/json' },
    ]);
    expect(entry.response.headers).toEqual([]);
    expect(entry.request.cookies).toEqual([]);
    expect(entry.response.cookies).toEqual([]);
    expect(entry.request.postData).toBeUndefined();
    expect(entry.response.content).toEqual({});
    expect(options.headers?.['X-Private']).toBe(secret);
  });

  test.each([
    [true, false],
    [false, true],
    [true, true],
  ])(
    'retains payload directions only when enabled (%s, %s)',
    (captureRequestBodies, captureResponseBodies) => {
      const entry = (
        sanitizeCapturedHar(fixture(), {
          ...options,
          captureRequestBodies,
          captureResponseBodies,
        }) as CaptureHar
      ).log.entries[0];
      expect(Boolean(entry.request.postData)).toBe(captureRequestBodies);
      expect(Boolean(entry.response.content.text)).toBe(captureResponseBodies);
    },
  );

  test('removes marked headers and their original CLI command from saved and reusable configuration', () => {
    expect(capturedOptions(options).headers).toEqual({
      Accept: 'application/json',
    });
    expect(capturedOptions(options).command).toBeUndefined();
    const credentials = capturedOptions({
      ...options,
      auth: { username: 'private-user', password: 'private-password' },
      cookies: { name: 'session', value: 'private-cookie' },
    });
    expect(credentials.auth).toBeUndefined();
    expect(credentials.cookies).toBeUndefined();
    const reusable = reusableLocalOptions({
      ...options,
      captureResponseBodies: true,
    });
    expect(reusable.headers).toEqual({ Accept: 'application/json' });
    expect(reusable.sensitiveHeaders).toEqual(options.sensitiveHeaders);
    expect(reusable.captureResponseBodies).toBe(true);
  });

  test('rejects URL credentials marked as sensitive authorization before creating capture artifacts', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cbt-privacy-url-'));
    const input = {
      url: 'https://private-user:private-password@example.com/',
      sensitiveHeaders: ['AUTHORIZATION'],
    };
    try {
      expect(() => parseLocalOptions(input)).toThrow(
        'Use the auth option instead of URL credentials',
      );
      const result = await launchTest({ ...input, resultsDir: directory });
      expect(result).toMatchObject({
        success: false,
        error: expect.stringContaining(
          'Use the auth option instead of URL credentials',
        ),
      });
      expect(result).not.toHaveProperty('testId');
      expect(readdirSync(directory)).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('masks marked generated authorization and cookie credentials in diagnostic text', () => {
    const credentials = {
      ...options,
      auth: { username: 'private-user', password: 'private-password' },
      cookies: { name: 'session', value: 'private-cookie' },
    };
    const basic = Buffer.from('private-user:private-password').toString(
      'base64',
    );
    expect(
      redactSensitiveHeaderValues(
        `private-user private-password Basic ${basic} session=private-cookie`,
        credentials,
      ),
    ).toBe('[redacted] [redacted] [redacted] [redacted]');
  });

  test('omits HTTP credential sources from saved configuration when their header is marked', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cbt-privacy-config-'));
    const config = {
      ...options,
      resultsDir: directory,
      auth: { username: 'private-user', password: 'private-password' },
      cookies: { name: 'session', value: 'private-cookie' },
    };
    const browserConfig = new BrowserConfig().getBrowserConfig(
      'firefox',
      config,
    );
    browserConfig.httpCredentials = config.auth;
    const runner = new TestRunner(config, browserConfig);
    try {
      await runner.saveConfig();
      const captured = readFileSync(
        path.join(runner.paths.results, 'config.json'),
        'utf8',
      );
      expect(captured).not.toContain('private-user');
      expect(captured).not.toContain('private-password');
      expect(captured).not.toContain('private-cookie');
      expect(config.auth.password).toBe('private-password');
    } finally {
      await runner.cleanup();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test('fails closed and deletes the raw HAR when the browser emits invalid data', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cbt-privacy-invalid-'));
    const config = { ...options, resultsDir: directory, zip: true };
    const runner = new TestRunner(
      config,
      new BrowserConfig().getBrowserConfig('firefox', config),
    );
    writeFileSync(runner.selectedBrowser.recordHar.path, '{invalid');
    runner.browserInstance = {
      close: async () => undefined,
    } as unknown as BrowserContext;
    try {
      await expect(runner.postProcess()).rejects.toThrow(
        'privacy filtering failed',
      );
      await runner.finalizeFailure(new Error('capture failed'));
      expect(existsSync(runner.selectedBrowser.recordHar.path)).toBe(false);
      expect(existsSync(path.join(runner.paths.results, 'pageload.har'))).toBe(
        false,
      );
      expect(existsSync(path.join(directory, `${runner.TESTID}.zip`))).toBe(
        false,
      );
    } finally {
      await runner.cleanup().catch(() => undefined);
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

const received: { private: string | undefined; body: string }[] = [];
const server = createServer((request, response) => {
  let body = '';
  request.setEncoding('utf8');
  request.on('data', chunk => {
    body += chunk;
  });
  request.on('end', () => {
    received.push({
      private: request.headers['x-private'] as string | undefined,
      body,
    });
    response.setHeader('X-Response-Private', 'private-response-fixture');
    response.setHeader('Set-Cookie', 'session=private-cookie; Path=/');
    if (request.url === '/echo') {
      response.setHeader('Content-Type', 'text/plain');
      response.end('response-body-fixture');
    } else {
      response.setHeader('Content-Type', 'text/html');
      response.end(
        `<title>Capture fixture</title><h1>Capture fixture</h1><script>console.log('${secret}'); fetch('/echo', {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: 'request-body-fixture'}).then(response => response.text()).then(() => window.fixtureReady = true);</script>`,
      );
    }
  });
});
let origin: string;
let directory: string;
beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'cbt-capture-privacy-'));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing fixture server');
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  if (server.listening)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  rmSync(directory, { recursive: true, force: true });
});
const readHar = (filename: string): CaptureHar =>
  JSON.parse(readFileSync(filename, 'utf8')) as CaptureHar;
function assertHeaders(har: CaptureHar): void {
  for (const entry of har.log.entries) {
    expect(
      entry.request.headers.some(header =>
        options.sensitiveHeaders?.some(
          name => name.toLowerCase() === header.name.toLowerCase(),
        ),
      ),
    ).toBe(false);
    expect(
      entry.response.headers.some(header =>
        options.sensitiveHeaders?.some(
          name => name.toLowerCase() === header.name.toLowerCase(),
        ),
      ),
    ).toBe(false);
    expect(entry.request.cookies ?? []).toEqual([]);
    expect(entry.response.cookies ?? []).toEqual([]);
  }
}

describe.each(BrowserConfig.getBrowsers())(
  'Private browser capture: %s',
  browser => {
    test.each([
      [undefined, undefined],
      [true, false],
      [false, true],
      [true, true],
    ])(
      'uses sensitive headers and captures only selected body directions (%s, %s)',
      async (captureRequestBodies, captureResponseBodies) => {
        const result = await launchTest({
          ...options,
          url: origin,
          browser,
          resultsDir: directory,
          captureRequestBodies,
          captureResponseBodies,
          zip: true,
          headless: true,
        });
        if (!result.success) throw new Error(result.error);
        expect(
          received.some(
            request =>
              request.private === secret &&
              request.body === 'request-body-fixture',
          ),
        ).toBe(true);
        const har = readHar(path.join(result.resultsPath, 'pageload.har'));
        assertHeaders(har);
        const entry = har.log.entries.find(
          entry => entry.request.url === `${origin}/echo`,
        );
        expect(entry).toBeDefined();
        expect(entry?.request.postData?.text).toBe(
          captureRequestBodies ? 'request-body-fixture' : undefined,
        );
        expect(entry?.response.content.text).toBe(
          captureResponseBodies ? 'response-body-fixture' : undefined,
        );
        expect(
          readFileSync(path.join(result.resultsPath, 'config.json'), 'utf8'),
        ).not.toContain(secret);
        expect(
          readFileSync(path.join(result.resultsPath, 'console.json'), 'utf8'),
        ).not.toContain(secret);
        for (const entry of new AdmZip(
          path.join(directory, `${result.testId}.zip`),
        ).getEntries()) {
          if (/\.(?:json|har)$/.test(entry.entryName))
            expect(entry.getData().toString('utf8')).not.toContain(secret);
        }
        expect(
          existsSync(path.join(directory, '.telescope', 'tmp', result.testId)),
        ).toBe(false);
      },
      120_000,
    );

    test('filters session and per-step HARs before retaining a failed scripted capture', async () => {
      const result = await launchTest({
        ...options,
        url: origin,
        browser,
        resultsDir: directory,
        headless: true,
        zip: true,
        sensitiveHeaders: [
          ...(options.sensitiveHeaders ?? []),
          'x-telescope-id',
        ],
        script: {
          steps: [
            {
              name: 'Capture then fail',
              kind: 'navigation',
              run: async ({ page }) => {
                await page.goto(origin);
                await page.waitForFunction(() =>
                  Boolean(
                    (window as unknown as { fixtureReady: boolean })
                      .fixtureReady,
                  ),
                );
                throw new Error(`Failure ${secret}`);
              },
            },
          ],
        },
      });
      expect(result.success).toBe(false);
      if (result.success || !result.resultsPath)
        throw new Error('Expected failed capture');
      expect(result.error).toBe('Failure [redacted]');
      const session = readHar(path.join(result.resultsPath, 'pageload.har'));
      const step = readHar(
        path.join(result.resultsPath, 'steps/0001/pageload.har'),
      );
      for (const har of [session, step]) {
        expect(har.log.entries.length).toBeGreaterThan(0);
        assertHeaders(har);
        expect(
          har.log.entries.some(entry =>
            entry.request.headers.some(
              header => header.name.toLowerCase() === 'x-telescope-id',
            ),
          ),
        ).toBe(false);
        expect(
          har.log.entries.some(
            entry => entry.request.postData || entry.response.content.text,
          ),
        ).toBe(false);
      }
      expect(
        readFileSync(path.join(result.resultsPath, 'scenario.json'), 'utf8'),
      ).not.toContain(secret);
      expect(existsSync(path.join(directory, `${result.testId}.zip`))).toBe(
        true,
      );
    }, 120_000);
  },
);
