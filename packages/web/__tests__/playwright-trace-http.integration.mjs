import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { retainPlaywrightTrace } from '../../telescope/dist/src/playwrightTrace.js';
import { playwrightTraceViewer } from '../scripts/playwright-trace-viewer.mjs';

// Exercise the actual capture controls, Insights composition and unmodified viewer.
test('capture defaults off and Insights opens a native trace without third-party hosting', { timeout: 60_000 }, async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const temporary = await mkdtemp(path.join(tmpdir(), 'cbt-trace-viewer-'));
  let browser; let server;
  t.after(async () => { await browser?.close(); await server?.close(); await rm(temporary, { recursive: true, force: true }); });
  const source = name => JSON.stringify(path.join(root, 'src/lib/host', name));
  await writeFile(path.join(temporary, 'state.js'), 'export const page = {url: new URL(location.href)}; export const base = "";');
  await writeFile(path.join(temporary, 'Harness.svelte'), `<script>
    import Controls from ${source('TelescopeCaptureControls.svelte')};
    import Insights from ${source('TelescopeInsights.svelte')};
    import {createTelescopeCaptureDraft,parseTelescopeCaptureDraft} from ${source('telescope-capture-controls.ts')};
    let draft=$state(createTelescopeCaptureDraft());
    let available=$state(true); let active=$state(true);
    const submitted=$derived(parseTelescopeCaptureDraft(draft).options?.includePlaywrightReport===true);
  </script>
  <Controls bind:draft section="general" runCount={1} timeout={30000}/>
  <output aria-label="Submitted trace capture">{String(submitted)}</output>
  <button onclick={()=>available=!available}>Toggle artifact</button>
  <button onclick={()=>active=!active}>Toggle active tab</button>
  <Insights playwrightTrace={available ? '/playwright-trace.zip' : null} {active}/>`);
  await writeFile(path.join(temporary, 'entry.js'), `import {mount} from 'svelte'; import Harness from './Harness.svelte'; mount(Harness,{target:document.getElementById('app')});`);
  server = await createServer({ configFile: false, root,
    plugins: [playwrightTraceViewer(), svelte()],
    resolve: { alias: { '$app/state': path.join(temporary, 'state.js'), '$app/paths': path.join(temporary, 'state.js') }, dedupe: ['svelte', '@corridora/waterfall'] },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [root, temporary, path.resolve(root, '../..')] } },
  });
  server.middlewares.stack.unshift({ route: '', handle: async (req, res, next) => {
    if (req.url === '/trace-check') { res.setHeader('content-type', 'text/html'); res.end(`<div id="app"></div><script type="module" src="/@fs/${temporary}/entry.js"></script>`); }
    else if (req.url === '/trace-fixture.html') { res.setHeader('content-type', 'text/html'); res.end('<h1>Trace fixture</h1><script>console.log("trace-fixture-loaded")</script>'); }
    else if (req.url === '/playwright-trace.zip') { res.setHeader('content-type', 'application/zip'); res.end(await readFile(path.join(temporary, 'trace.zip'))); }
    else next();
  } });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
  browser = await chromium.launch({ headless: true });
  const capture = await browser.newContext();
  await capture.tracing.start({ screenshots: true, snapshots: true });
  const capturedPage = await capture.newPage();
  await capturedPage.goto(`${origin}/trace-fixture.html`);
  await capture.tracing.stop({ path: path.join(temporary, 'raw-trace.zip') });
  retainPlaywrightTrace(path.join(temporary, 'raw-trace.zip'), path.join(temporary, 'trace.zip'), { url: `${origin}/trace-fixture.html` });
  await capture.close();
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/trace-check`);
  page.setDefaultTimeout(10_000);
  const checkbox = page.getByRole('checkbox', { name: 'Include Playwright report' });
  assert.equal(await checkbox.isChecked(), false);
  await page.getByRole('button', { name: 'About Include Playwright report', exact: true }).focus();
  await page.getByRole('tooltip').getByText('Off by default. Capture the default Playwright report', { exact: true }).waitFor();
  await page.getByText('Include Playwright report', { exact: true }).click();
  await page.waitForFunction(() => document.querySelector('output').textContent === 'true');
  const panelTitles = await page.getByRole('heading').allTextContents();
  assert.ok(panelTitles.indexOf('Playwright report') > panelTitles.indexOf('Carbon estimate'), panelTitles.join(', '));
  await page.getByRole('button', { name: 'Show trace report' }).click();
  const viewer = page.frameLocator('iframe[title="Playwright Trace Viewer"]');
  try {
    await viewer.getByText(/Navigate|goto/).first().waitFor({ timeout: 20_000 });
  } catch (error) {
    console.error('Viewer content:', await viewer.locator('body').innerText());
    throw error;
  }
  assert.equal(await viewer.getByText('Failed to load trace').count(), 0);
  assert.ok((await page.getByRole('link', { name: 'Open Trace Viewer', exact: true }).getAttribute('href')).startsWith('/cbt-trace-viewer/index.html?trace='));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.getByRole('button', { name: 'Toggle active tab' }).click();
  assert.equal(await page.locator('iframe').count(), 0);
  await page.getByRole('button', { name: 'Toggle artifact' }).click();
  await page.getByText('No Playwright trace report is available', { exact: false }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
