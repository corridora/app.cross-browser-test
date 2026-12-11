import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('built CBT loads configured RUM in the head only after consent', { timeout: 30_000 }, async t => {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['build/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), ORIGIN: origin,
      RUM_SCRIPT_URL: 'https://rum.example.test/corridora-rum.js?ckid=fixture-public-key',
      RUM_APP_NAME: 'CBT', PUBLIC_INGEST_URL: 'https://ingest.example.test',
      OTEL_SERVER_KEY: 'private-fixture-key', NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs += chunk; });
  t.after(async () => { if (server.exitCode === null) { server.kill('SIGTERM'); await once(server, 'exit'); } });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(origin + '/cbt')).ok) { ready = true; break; } } catch { /* startup */ }
    if (server.exitCode !== null) break;
    await delay(100);
  }
  assert.ok(ready, logs);
  const browser = await chromium.launch(); t.after(() => browser.close());
  const page = await browser.newPage();
  let downloads = 0;
  await page.route('https://rum.example.test/**', route => {
    downloads++;
    return route.fulfill({ contentType: 'text/javascript', body: `
      window.CorridoraRum = {
        consentVersion: 2,
        init(config) { window.fixtureRumConfig = config; },
        async setConsent(choice) { window.fixtureRumChoice = choice; }
      };
    ` });
  });
  const response = await page.goto(origin + '/cbt');
  const html = await response.text();
  assert.ok(html.includes('fixture-public-key'));
  assert.ok(!html.includes('private-fixture-key'));
  await page.getByRole('button', { name: 'Allow analytics', exact: true }).waitFor();
  assert.equal(downloads, 0);
  await page.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await page.waitForFunction(() => window.fixtureRumChoice === 'granted');
  assert.equal(await page.locator('head > script[src*="fixture-public-key"][async]').count(), 1);
  assert.deepEqual(await page.evaluate(() => ({
    service: window.fixtureRumConfig.serviceName, key: window.fixtureRumConfig.ingestKey,
  })), { service: 'CBT', key: 'fixture-public-key' });
  await page.goto(origin + '/cbt?otel=0');
  await page.waitForLoadState('networkidle');
  assert.equal(downloads, 1);
  assert.equal(await page.locator('script[src*="fixture-public-key"]').count(), 0);
  const account = await page.goto(origin + '/cbt/accept-invite?token=private-token');
  assert.ok(!(await account.text()).includes('fixture-public-key'));
});
