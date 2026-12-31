import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

async function checkFramePosition(page, ms) {
  const geometry = await page.locator('.har-waterfall').evaluate(root => {
    const rect = selector => root.querySelector(selector).getBoundingClientRect();
    const ruler = rect('.wf-ruler');
    const entries = root.querySelector('waterfall-chart').har.log.entries;
    const origin = Date.parse(entries[0].startedDateTime);
    const duration = Math.max(...entries.map(entry => Date.parse(entry.startedDateTime) - origin + entry.time));
    return {
      cursor: rect('.har-media-cursor').left,
      start: ruler.left, width: ruler.width, duration,
      tracks: ['.wf-bar-wrap', '.wf-grid-overlay', '.wf-events-overlay'].map(selector => {
        const { left, width } = rect(selector);
        return { left, width };
      }),
    };
  });
  // In this fixture the first request and the recorded frames share time zero.
  const expected = geometry.start + ms / geometry.duration * geometry.width;
  assert.ok(geometry.width > 0 && Math.abs(geometry.cursor - expected) < 1,
    `At ${ms} ms, expected the marker at ${expected}px, got ${geometry.cursor}px`);
  for (const track of geometry.tracks) {
    assert.ok(Math.abs(track.left - geometry.start) < 1 && Math.abs(track.width - geometry.width) < 1);
  }
}

test('saved report waterfall composes collapsible media for page, journey and missing captures', { timeout: 90_000 }, async t => {
  const api = createServer((_req, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"unauthorized"}'); });
  api.listen(0, '127.0.0.1'); await once(api, 'listening');
  t.after(() => new Promise(resolve => api.close(resolve)));
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['build/index.js'], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), ORIGIN: origin,
      CORRIDORA_API_URL: `http://127.0.0.1:${api.address().port}`, TELESCOPE_LOCAL_CONTROLLER: 'false' },
  });
  let logs = '';
  for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-12000); });
  t.after(async () => { if (server.exitCode === null) { server.kill('SIGTERM'); await once(server, 'exit'); } });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${origin}/preview`)).ok) { ready = true; break; } } catch { /* startup */ }
    await delay(100);
  }
  assert.ok(ready, logs);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(`${origin}/preview/cbt/result?tab=waterfall`);
  await page.getByRole('button', { name: 'Expand Video and filmstrip' }).click();
  await page.getByRole('button', { name: /^Jump to FCP at / }).click();
  assert.notEqual(await page.getByRole('slider', { name: 'Media time' }).inputValue(), '0');
  await page.getByRole('button', { name: 'Seek to captured frame at 1.500 s' }).click();
  await page.waitForFunction(() => document.querySelector('.har-media-cursor')?.dataset.timeMs === '1500');
  await page.locator('.har-media-cursor').waitFor({ state: 'visible' });
  await checkFramePosition(page, 1500);
  await page.getByRole('button', { name: 'Play filmstrip' }).click();
  await page.waitForFunction(() => Number(document.querySelector('input[aria-label="Media time"]').value) > 1600);
  await page.getByRole('button', { name: 'Collapse Video and filmstrip' }).click();
  assert.equal(await page.locator('.har-media-cursor').isVisible(), false);
  await page.getByRole('button', { name: 'Expand Video and filmstrip' }).click();
  assert.equal(await page.getByRole('button', { name: 'Play filmstrip', exact: true }).count(), 1);
  await page.getByRole('button', { name: 'Play filmstrip' }).click();
  await page.getByRole('tab', { name: 'Filmstrip & Video', exact: true }).click();
  await page.getByRole('slider', { name: 'Media time' }).waitFor({ state: 'detached' });
  await page.getByRole('tab', { name: 'Waterfall', exact: true }).click();
  await page.getByRole('button', { name: 'Expand Video and filmstrip' }).waitFor();

  await page.goto(`${origin}/preview/cbt/result?example=journey&tab=waterfall`);
  await page.getByRole('button', { name: 'Expand Video and filmstrip' }).click();
  assert.match(await page.getByRole('region', { name: 'Scrollable waterfall and media' }).innerText(), /Alignment uncertainty: ±42 ms/);
  await page.getByRole('button', { name: 'Seek to captured frame at 0.500 s' }).click();
  assert.equal(await page.getByRole('slider', { name: 'Media time' }).inputValue(), '500');

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await checkFramePosition(page, 500);
  await page.locator('.wf-toggle-cols').click();
  await page.locator('.wf-list-wrap.cols-expanded').waitFor();
  await page.locator('.wf-list-wrap').evaluate(list => { list.scrollLeft = list.scrollWidth; });
  await checkFramePosition(page, 500);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(`${origin}/preview/cbt/result?example=missing&tab=waterfall`);
  await page.getByRole('button', { name: 'Expand Video and filmstrip' }).click();
  assert.equal(await page.getByRole('slider', { name: 'Media time' }).isDisabled(), true);
  assert.equal(await page.getByText('HAR data is unavailable for this capture.', { exact: true }).count(), 1);
  assert.deepEqual(errors, []);
});
