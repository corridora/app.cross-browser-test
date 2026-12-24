import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

const dashboard = process.env.CBT_TIMING_REPORT_HOST === 'dashboard';
test(`native timing navigation in ${dashboard ? 'dashboard' : 'standalone'} saved reports`, { timeout: 90_000 }, async t => {
  const api = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url?.endsWith('/auth/me')) res.end(JSON.stringify({ user: { id: '00000000-0000-4000-8000-000000000001', username: 'fixture', is_system_admin: false }, tenants: [], selected_tenant_id: null, preferences: {}, demo_mode: false }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  api.listen(0, '127.0.0.1'); await once(api, 'listening');
  t.after(() => new Promise(resolve => api.close(resolve)));
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [dashboard ? 'dist-app/index.js' : 'build/index.js'], {
    cwd: dashboard ? new URL('../../../../app.corridora/src/web/dash/', import.meta.url) : new URL('../', import.meta.url),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), ORIGIN: origin, CORRIDORA_API_URL: `http://127.0.0.1:${api.address().port}`, TELESCOPE_LOCAL_CONTROLLER: 'false', OTEL_SDK_DISABLED: 'true' },
  });
  let logs = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
  t.after(async () => { if (server.exitCode === null) { server.kill('SIGTERM'); await once(server, 'exit'); } });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${origin}/${dashboard ? 'health' : 'preview'}`)).ok) { ready = true; break; } } catch { /* startup */ }
    await delay(100);
  }
  assert.ok(ready, logs);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(12000);
  await page.context().addCookies([{ name: 'corridora_session', value: 'fixture', url: origin }]);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const path = dashboard ? '/cbt/demo' : '/preview/cbt/result';
  await page.goto(`${origin}${path}?example=native&tab=insights`, { waitUntil: 'networkidle' });
  const consent = page.getByRole('button', { name: 'Essential only', exact: true });
  if (await consent.count()) await consent.click();
  await page.getByText('Illustrative native timing data; not a live capture.', { exact: true }).waitFor();
  const rows = page.locator('[aria-label="Native timing observations"] tbody tr');
  assert.equal(await rows.count(), 50);
  await page.getByRole('button', { name: 'Next timing page' }).click();
  await page.getByText(/Timing page 2 of 2/).waitFor();
  assert.equal(await rows.count(), 17);
  await page.getByRole('combobox', { name: 'Timing context', exact: true }).selectOption('d2');
  assert.equal(await rows.count(), 1);
  await page.getByRole('combobox', { name: 'Timing context', exact: true }).selectOption('all');
  await page.getByRole('combobox', { name: 'Timing entry type', exact: true }).selectOption('event');
  assert.equal(await rows.count(), 50);
  await page.getByRole('combobox', { name: 'Timing entry type', exact: true }).selectOption('long-animation-frame');
  assert.equal(await rows.count(), 1);
  await page.getByRole('button', { name: 'Inspect 3', exact: true }).click();
  await page.getByText('Attribution and provenance', { exact: true }).click();
  assert.match(await rows.innerText(), /script-attribution/);
  await page.getByRole('button', { name: 'Recorded resource r1', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Inspect 2', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Show selected time in waterfall' }).click();
  await page.waitForURL(url => url.searchParams.get('tab') === 'waterfall');
  const cursor = page.getByRole('slider', { name: 'Media time', exact: true });
  await cursor.waitFor();
  assert.equal(Number(await cursor.inputValue()), Number(new URL(page.url()).searchParams.get('mediaTime')));
  assert.equal(Number(await cursor.inputValue()), 500);
  await page.locator('.har-media-cursor').waitFor({ state: 'visible' });
  await page.goto(`${origin}${path}?example=native-unmapped&tab=insights`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Inspect 3', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Show selected time in waterfall' }).isDisabled(), true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
