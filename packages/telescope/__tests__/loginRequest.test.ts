import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { launchTest } from '../src/index.js';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { describe, it, expect } from 'vitest';
import { submitLoginRequest } from '../src/loginRequest.js';
import { capturedOptions, sanitizeCapturedHar } from '../src/capturePrivacy.js';
import { parseLocalOptions } from '../src/localOptions.js';
import { managedScenario } from '../src/managedScenario.js';
import type { TelescopeLoginRequest } from '../src/types.js';

const login: TelescopeLoginRequest = {
  endpoint: 'https://example.com/login',
  usernameField: 'email',
  username: 'private-user',
  passwordField: 'pass',
  password: 'private-password',
  method: 'POST',
  capture: true,
  excludeHeaders: ['x-secret'],
  excludeCookies: ['session'],
};

describe('endpoint login', () => {
  it('validates defaults, omits saved credentials and captures authentication first only once', () => {
    const options = parseLocalOptions({
      url: 'https://example.com',
      loginRequest: login,
      repeatView: true,
    });
    expect(options.loginRequest).toEqual(login);
    expect(capturedOptions(options).loginRequest).toBeUndefined();
    const steps = managedScenario(options).steps;
    expect(steps[0].name).toBe('Authentication');
    expect(steps.filter(step => step.name === 'Authentication')).toHaveLength(
      1,
    );
    expect(() =>
      parseLocalOptions({
        url: options.url,
        loginRequest: { ...login, endpoint: 'file:///etc/passwd' },
      }),
    ).toThrow();
  });

  it('removes credentials and selected headers/cookies even when body capture is enabled', () => {
    const har = {
      log: {
        entries: [
          {
            request: {
              url: login.endpoint,
              headers: [
                { name: 'Authorization', value: 'Bearer private-token' },
                {
                  name: 'Cookie',
                  value: 'session=private-session; preference=dark',
                },
              ],
              cookies: [
                { name: 'session', value: 'private-session' },
                { name: 'preference', value: 'dark' },
              ],
              postData: { text: 'email=private-user&pass=private-password' },
            },
            response: {
              headers: [
                { name: 'X-Secret', value: 'private-header' },
                {
                  name: 'Set-Cookie',
                  value: 'session=private-session; HttpOnly',
                },
              ],
              cookies: [{ name: 'session', value: 'private-session' }],
              content: { text: 'private-user private-password' },
            },
          },
        ],
      },
    };
    const safe = JSON.stringify(
      sanitizeCapturedHar(har, {
        url: 'https://example.com',
        loginRequest: login,
        captureRequestBodies: true,
        captureResponseBodies: true,
      }),
    );
    for (const secret of [
      'private-user',
      'private-password',
      'private-token',
      'private-header',
      'private-session',
    ])
      expect(safe).not.toContain(secret);
    expect(safe).toContain('preference=dark');
  });

  it('submits one login per browser session and carries cookies into the tested page', async () => {
    let submissions = 0;
    let body = '';
    const server = createServer((req, res) => {
      if (req.url === '/login') {
        submissions++;
        req.on('data', chunk => {
          body += chunk;
        });
        req.on('end', () => {
          res.writeHead(200, {
            'set-cookie': 'session=signed; Path=/',
            'content-type': 'text/html',
          });
          res.end('<html>Logged in</html>');
        });
      } else {
        res.end(req.headers.cookie ?? '');
      }
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');
    const origin = `http://127.0.0.1:${address.port}`;
    const browser = await chromium.launch({ headless: true });
    try {
      for (const capture of [true, false]) {
        const page = await browser.newPage();
        await submitLoginRequest(
          page,
          { ...login, endpoint: `${origin}/login` },
          capture,
        );
        await page.goto(origin);
        expect(await page.content()).toContain('session=signed');
        await page.context().close();
      }
      const directory = mkdtempSync(path.join(tmpdir(), 'cbt-login-'));
      try {
        const result = await launchTest({
          url: origin,
          browser: 'chromium',
          headless: true,
          resultsDir: directory,
          loginRequest: { ...login, endpoint: `${origin}/login` },
          captureRequestBodies: true,
          captureResponseBodies: true,
        });
        if (!result.success) throw new Error(result.error);
        const scenario = JSON.parse(
          readFileSync(path.join(result.resultsPath, 'scenario.json'), 'utf8'),
        );
        expect(scenario.steps[0].name).toBe('Authentication');
        expect(scenario.steps).toHaveLength(2);
        const config = readFileSync(
          path.join(result.resultsPath, 'config.json'),
          'utf8',
        );
        expect(config).not.toContain(login.username);
        expect(config).not.toContain(login.password);
        const har = readFileSync(
          path.join(result.resultsPath, 'pageload.har'),
          'utf8',
        );
        expect(har).not.toContain(login.password);
        expect(har).toContain('/login');
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
      expect(submissions).toBe(3);
      expect(body).toContain('email=private-user&pass=private-password');
    } finally {
      await browser.close();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }, 90_000);
});
