import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { DEVELOPMENT_REPORT, DEVELOPMENT_JOURNEY } from '../scripts/dev-fixtures.mjs';

async function runLauncher(port) {
  const child = spawn(process.execPath, ['scripts/dev.mjs', '--port', String(port)], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const [code] = await once(child, 'exit');
  return { code, output };
}

async function startDevelopment(t) {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const dev = spawn(process.execPath, ['scripts/dev.mjs', '--port', String(port)], {
    cwd: new URL('../', import.meta.url), env: { ...process.env, CBT_DEV_HISTORY_FIXTURES: 'true' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  for (const stream of [dev.stdout, dev.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-24_000); });
  t.after(async () => {
    if (dev.exitCode === null) { dev.kill('SIGTERM'); await once(dev, 'exit'); }
  });
  for (let attempt = 0; !logs.includes('CBT development:'); attempt++) {
    assert.equal(dev.exitCode, null, logs);
    assert.ok(attempt < 200, logs);
    await delay(250);
  }
  return { origin, port };
}

test('request capture privacy controls default off and preserve execution-only header metadata', { timeout: 90_000 }, async t => {
  const { origin } = await startDevelopment(t);
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  assert.equal((await page.goto(`${origin}/cbt/locations/local/run`)).status(), 200);
  const privacy = page.getByRole('heading', { name: 'Privacy preferences', exact: true });
  await privacy.waitFor();
  await page.getByRole('button', { name: 'Essential only', exact: true }).click();
  await privacy.waitFor({ state: 'hidden' });
  const footer = page.locator('footer');
  assert.deepEqual(await footer.getByRole('navigation').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), ['CBT', 'Freebin', 'Corridora', 'Company']);
  for (const product of ['CBT', 'Freebin']) {
    assert.deepEqual(await footer.getByRole('navigation', { name: product, exact: true }).getByRole('link').allTextContents(), ['Home', 'Pricing', 'Features', 'Terms and Conditions', 'Docs']);
  }
  const freebinFooter = footer.getByRole('navigation', { name: 'Freebin', exact: true });
  for (const [label, href] of [['Home', 'https://corridora.ai/freebin'], ['Pricing', 'https://corridora.ai/freebin/pricing'], ['Features', 'https://corridora.ai/freebin/#capabilities'], ['Docs', 'https://corridora.ai/freebin/docs']]) {
    assert.equal(await freebinFooter.getByRole('link', { name: label, exact: true }).getAttribute('href'), href);
  }
  const cbtFooter = footer.getByRole('navigation', { name: 'CBT', exact: true });
  assert.equal(await cbtFooter.getByRole('link', { name: 'Docs', exact: true }).getAttribute('href'), 'https://corridora.ai/cbt/docs');
  assert.equal(await cbtFooter.getByRole('link', { name: 'Terms and Conditions', exact: true }).getAttribute('href'), 'https://corridora.ai/terms');
  assert.equal(await footer.getByRole('navigation', { name: 'Company', exact: true }).getByRole('link', { name: 'Contact us', exact: true }).getAttribute('href'), 'https://corridora.ai/contact');

  await page.waitForFunction(() => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent === '100');
  assert.equal(await page.getByRole('checkbox', { name: 'Run Lighthouse audit', exact: true }).isDisabled(), false);
  await page.getByRole('textbox', { name: 'URL', exact: true }).fill('https://example.com/');
  await page.getByRole('button', { name: 'Expand Advanced settings', exact: true }).click();
  const general = page.getByRole('tabpanel', { name: 'General', exact: true });
  const requests = page.getByRole('tabpanel', { name: 'Requests', exact: true });
  const requestBodies = general.getByRole('checkbox', { name: 'Capture request bodies', exact: true });
  const responseBodies = general.getByRole('checkbox', { name: 'Capture response bodies', exact: true });
  assert.equal(await page.getByRole('checkbox', { name: 'Capture request bodies', exact: true }).count(), 1);
  assert.equal(await requestBodies.isChecked(), false);
  assert.equal(await responseBodies.isChecked(), false);
  assert.equal(await general.getByRole('checkbox', { name: 'Native browser timings', exact: true }).isChecked(), false);
  assert.equal(await general.getByRole('checkbox', { name: 'Browser security checks', exact: true }).isChecked(), false);
  await general.getByRole('checkbox', { name: 'Native browser timings', exact: true }).check();
  await general.getByRole('checkbox', { name: 'Browser security checks', exact: true }).check();
  await requestBodies.check();
  assert.equal(await responseBodies.isChecked(), false);
  await requestBodies.uncheck();
  await responseBodies.check();
  await page.getByRole('tab', { name: 'Requests', exact: true }).click();
  await requests.getByRole('button', { name: 'Add header', exact: true }).click();
  await requests.getByRole('textbox', { name: 'Header 1 name', exact: true }).fill('X-Private');
  await requests.getByRole('textbox', { name: 'Header 1 value', exact: true }).fill('sensitive-fixture');
  await requests.getByRole('checkbox', { name: 'Sensitive', exact: true }).check();
  assert.equal(await requests.getByLabel('Header 1 value', { exact: true }).getAttribute('type'), 'password');
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  assert.equal(await requestBodies.isChecked(), false);
  assert.equal(await responseBodies.isChecked(), true);
  await page.getByRole('tab', { name: 'Requests', exact: true }).click();
  await page.getByRole('tab', { name: 'Scripting', exact: true }).click();
  const scripting = page.getByRole('tabpanel', { name: 'Scripting', exact: true });
  const scriptText = scripting.getByRole('textbox', { name: 'Script text', exact: true });
  await scriptText.fill('fill ["#password", "%password%"]\nselect ["#region", "eu"]\ncheck ["#terms", true]\nassert-text ["#status", "Welcome aboard"]');
  assert.equal(await scripting.getByRole('textbox', {name:'CSS selector',exact:true}).count(),4);
  await scripting.getByRole('textbox', {name:'Expected text',exact:true}).fill('Ready');
  assert.match(await scriptText.inputValue(), /assert-text \["#status","Ready"\]/);
  await scripting.getByRole('button', {name:'Add step',exact:true}).click();
  const addDialog = page.getByRole('dialog');
  await addDialog.getByRole('combobox', {name:'Action',exact:true}).fill('Assert visible');
  await page.getByRole('option', {name:'Assert visible',exact:true}).click();
  await addDialog.getByRole('textbox', {name:'CSS selector',exact:true}).fill('#status');
  await addDialog.getByRole('button', {name:'Add step',exact:true}).click();
  await scripting.getByRole('button', {name:'Add parameter',exact:true}).click();
  await scripting.getByRole('textbox', {name:'Parameter name',exact:true}).fill('password');
  await scripting.getByRole('textbox', {name:'Parameter value',exact:true}).fill('journey-secret-fixture');
  await scripting.getByRole('checkbox', {name:'Secret value',exact:true}).check();
  assert.equal(await scripting.getByLabel('Parameter value',{exact:true}).getAttribute('type'),'password');
  assert.deepEqual(await page.locator('form').evaluateAll(forms => forms.flatMap(form => [...form.querySelectorAll('input:invalid, select:invalid, textarea:invalid')].map(field => ({ name: field.getAttribute('aria-label') || field.getAttribute('name') || field.id, message: field.validationMessage })))), []);
  const submission = page.waitForResponse(response => response.url() === `${origin}/cbt/locations/local/managed-api/runs`);
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  const response = await submission;
  assert.equal(response.status(), 501);
  const submitted = response.request().postDataJSON();
  assert.deepEqual(submitted.browserTimings, {});
  assert.equal(submitted.securityChecks, true);
  assert.deepEqual(submitted.scriptSteps, [{type:'fill',selector:'#password',value:'%password%'},{type:'select',selector:'#region',value:'eu'},{type:'check',selector:'#terms',checked:true},{type:'assert-text',selector:'#status',value:'Ready'},{type:'assert-visible',selector:'#status'}]);
  assert.deepEqual(submitted.parameters.password,{type:'string',value:'journey-secret-fixture',secret:true});
  assert.equal(Boolean(submitted.captureRequestBodies), false);
  assert.equal(submitted.captureResponseBodies, true);
  assert.deepEqual(submitted.headers, { 'X-Private': 'sensitive-fixture' });
  assert.deepEqual(submitted.sensitiveHeaders, ['x-private']);
  await page.getByText('Local development uses fixture data. Browser tests are not executed or submitted to production.', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('quick settings submit emulation profiles, clear overrides, and preserve other test options', { timeout: 120_000 }, async t => {
  const { origin } = await startDevelopment(t);
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  assert.equal((await page.goto(`${origin}/cbt/locations/local/run`)).status(), 200);
  await page.getByRole('button', { name: 'Essential only', exact: true }).click();
  await page.getByRole('heading', { name: 'Privacy preferences', exact: true }).waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent === '100');
  const quickToggle = page.getByRole('button', { name: 'Expand Quick settings', exact: true });
  assert.equal(await quickToggle.getAttribute('aria-expanded'), 'false');
  await quickToggle.click();
  const quick = page.getByRole('group', { name: 'Quick settings', exact: true });
  await quick.getByText('Current settings: Emulated Android · Lower powered', { exact: true }).waitFor();
  await page.getByRole('textbox', { name: 'URL', exact: true }).fill('https://example.com/');
  await page.getByRole('textbox', { name: 'Test name', exact: true }).fill('Mobile checkout');
  await page.getByRole('checkbox', { name: 'Repeat view', exact: true }).check();
  await page.getByRole('button', { name: 'Expand Advanced settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Throttling', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Width', exact: true }).fill('1440');
  await page.getByRole('spinbutton', { name: 'Height', exact: true }).fill('900');
  await quick.getByText(/^Current settings: Custom/).waitFor();
  const browserPicker = page.getByRole('combobox', { name: 'Browser', exact: true });
  await browserPicker.fill('Firefox');
  await browserPicker.press('ArrowDown');
  await browserPicker.press('Enter');

  async function submit() {
    const response = page.waitForResponse(response => response.url() === `${origin}/cbt/locations/local/managed-api/runs`);
    await page.getByRole('button', { name: 'Run test', exact: true }).click();
    const submitted = await response;
    assert.equal(submitted.status(), 501);
    await page.getByText('Local development uses fixture data. Browser tests are not executed or submitted to production.', { exact: true }).waitFor();
    return submitted.request().postDataJSON();
  }
  for (const [label, device, cpuThrottle, connectionType, expectedBrowser] of [
    ['Emulated Android · Lower powered', 'CBT Android lower v1', 6, 'conservative-mobile', 'chromium'],
    ['Emulated Android · Flagship', 'CBT Android flagship v1', 2, 'conservative-mobile', 'chromium'],
    ['Emulated iPhone · Lower powered · Layout only', 'CBT iPhone lower v1', undefined, undefined, 'safari'],
    ['Emulated iPhone · Flagship · Layout only', 'CBT iPhone flagship v1', undefined, undefined, 'safari'],
  ]) {
    await quick.getByRole('button', { name: label, exact: true }).click();
    assert.equal(await quick.getByRole('button', { name: label, exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByRole('spinbutton', { name: 'Width', exact: true }).inputValue(), '');
    assert.equal(await page.getByRole('spinbutton', { name: 'Height', exact: true }).inputValue(), '');
    const submitted = await submit();
    assert.equal(submitted.device, device);
    assert.equal(submitted.cpuThrottle, cpuThrottle);
    assert.equal(submitted.connectionType, connectionType);
    assert.equal(submitted.width, undefined);
    assert.equal(submitted.height, undefined);
    assert.equal(submitted.browser, expectedBrowser);
    assert.equal(submitted.name, 'Mobile checkout');
    assert.equal(submitted.repeatView, true);
  }
  await page.getByRole('button', { name: 'Collapse Quick settings', exact: true }).click();
  assert.equal(await quick.isVisible(), false);
  await page.getByRole('button', { name: 'Expand Quick settings', exact: true }).press('Enter');
  await quick.getByText('Current settings: Emulated iPhone · Flagship · Layout only', { exact: true }).waitFor();
  await quick.getByRole('button', { name: 'Emulated Android · Lower powered', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'CPU slowdown', exact: true }).fill('3');
  await quick.getByText(/^Current settings: Custom/).waitFor();
  await quick.getByRole('button', { name: 'Use browser defaults', exact: true }).click();
  const reset = await submit();
  for (const key of ['device', 'cpuThrottle', 'connectionType', 'width', 'height']) assert.equal(reset[key], undefined);
  assert.equal(reset.name, 'Mobile checkout');
  assert.equal(reset.repeatView, true);
  await page.setViewportSize({ width: 320, height: 568 });
  assert.equal(await quick.evaluate(node => node.scrollWidth <= node.clientWidth), true);
  assert.equal(await quick.getByRole('button').evaluateAll(buttons => buttons.every(button => {
    const card = button.closest('.profile');
    return !card || button.getBoundingClientRect().right <= card.getBoundingClientRect().right;
  })), true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.CBT_DEV_SCREENSHOT_DIR) {
    await mkdir(process.env.CBT_DEV_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'quick-settings-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'quick-settings-desktop.png'), fullPage: true });
  }
  assert.deepEqual(errors, []);
});

test('an occupied port fails before launching apps and explains how to choose another port', { timeout: 10_000 }, async t => {
  const occupied = createServer(socket => socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'));
  occupied.listen(0, '127.0.0.1');
  await once(occupied, 'listening');
  t.after(() => occupied.close());
  const { code, output } = await runLauncher(occupied.address().port);
  assert.equal(code, 1);
  assert.match(output, /already in use/);
  assert.match(output, /npm run dev -- --port/);
  assert.doesNotMatch(output, /dev-server\.mjs|Node\.js|dev server exited/);
});

test('Chrome flag combobox adds removable pills, replaces singleton values, and submits selected flags', { timeout: 90_000 }, async t => {
  const { origin } = await startDevelopment(t);
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  assert.equal((await page.goto(`${origin}/cbt/locations/local/run`)).status(), 200);
  await page.getByRole('button', { name: 'Essential only', exact: true }).click();
  await page.getByRole('heading', { name: 'Privacy preferences', exact: true }).waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent === '100');
  await page.getByRole('textbox', { name: 'URL', exact: true }).fill('https://example.com/');
  await page.getByRole('button', { name: 'Expand Advanced settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Browser', exact: true }).click();
  const browserPanel = page.getByRole('tabpanel', { name: 'Browser', exact: true });
  const chooser = browserPanel.getByRole('combobox', { name: 'Chrome flags', exact: true });
  const pills = browserPanel.getByRole('list', { name: 'Chrome flag configuration', exact: true });
  async function selectFlag(query) {
    await chooser.fill(query);
    await chooser.press('ArrowDown');
    await chooser.press('Enter');
  }
  await selectFlag('scrollbars');
  assert.equal(await pills.getByRole('listitem').count(), 1);
  await chooser.fill('scrollbars');
  assert.equal(await page.getByRole('option', { name: '--hide-scrollbars', exact: true }).isDisabled(), true);
  await chooser.press('Enter');
  assert.equal(await pills.getByRole('listitem').count(), 1);
  await selectFlag('--force-color-profile=srgb');
  await selectFlag('--force-color-profile=display-p3');
  assert.equal(await pills.getByRole('button', { name: 'Remove --force-color-profile=srgb filter', exact: true }).count(), 0);
  await selectFlag('--lang=en-US');
  await selectFlag('--lang=es-MX');
  assert.equal(await pills.getByRole('button', { name: 'Remove --lang=en-US filter', exact: true }).count(), 0);
  await chooser.fill('--no-sandbox');
  assert.equal(await page.getByRole('option', { name: '--no-sandbox', exact: true }).count(), 0);
  await chooser.press('Enter');
  await chooser.press('Escape');
  assert.equal(await pills.getByRole('listitem').count(), 3);
  await pills.getByRole('button', { name: 'Remove --hide-scrollbars filter', exact: true }).click();
  assert.equal(await pills.getByRole('listitem').count(), 2);
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  await page.getByRole('tab', { name: 'Browser', exact: true }).click();
  assert.equal(await pills.getByRole('listitem').count(), 2);
  assert.deepEqual(await page.locator('form').evaluateAll(forms => forms.flatMap(form => [...form.querySelectorAll('input:invalid, select:invalid, textarea:invalid')].map(field => ({ name: field.getAttribute('aria-label') || field.getAttribute('name') || field.id, message: field.validationMessage })))), []);
  const submission = page.waitForResponse(response => response.url() === `${origin}/cbt/locations/local/managed-api/runs`);
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  const response = await submission;
  assert.equal(response.status(), 501);
  assert.deepEqual(response.request().postDataJSON().flags, ['--force-color-profile=display-p3', '--lang=es-MX']);
  assert.deepEqual(errors, []);
});

test('npm dev serves production CBT pages and the editable managed run form', { timeout: 120_000 }, async t => {
  const { origin, port } = await startDevelopment(t);
  const repeated = await runLauncher(port);
  assert.equal(repeated.code, 0, repeated.output);
  assert.match(repeated.output, /CBT is already running/);
  assert.equal((await fetch(`${origin}/__cbt_dev`)).status, 200);
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  const demoSignIns = [];
  page.on('request', request => { if (request.url().includes('/auth-api/demo-login')) demoSignIns.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  const failedScripts = [];
  page.on('response', response => {
    if (['script', 'stylesheet'].includes(response.request().resourceType()) && response.status() >= 400)
      failedScripts.push(`${response.status()} ${response.url()}`);
  });
  assert.equal((await page.goto(`${origin}/cbt`)).status(), 200);
  await page.locator('[data-telescope-landing]').waitFor();
  const privacy = page.getByRole('heading', { name: 'Privacy preferences', exact: true });
  await privacy.waitFor();
  const consent = page.getByRole('button', { name: 'Essential only', exact: true });
  await consent.click();
  await privacy.waitFor({ state: 'hidden' });
  assert.equal(await page.getByText('Design preview', { exact: true }).count(), 0);
  assert.equal(await page.getByRole('navigation', { name: 'Cross Browser Test (CBT) navigation' }).count(), 1);

  assert.equal((await page.goto(`${origin}/cbt/locations`)).status(), 200);
  await page.getByText('Local development', { exact: true }).waitFor();
  await page.locator('a[href="/cbt/locations/local/run"]').first().click();
  await page.waitForURL(`${origin}/cbt/locations/local/run`);
  const setup = page.getByRole('region', { name: 'Test setup', exact: true });
  await setup.waitFor();
  // Quota is loaded on mount, so this also proves the proxied form hydrated.
  await page.waitForFunction(() => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent === '100');
  const url = setup.getByRole('textbox', { name: 'URL', exact: true });
  await url.fill('https://example.com/');
  const chargePanel = setup.getByRole('region', { name: /^Test step breakdown/ });
  const chargeExpand = chargePanel.getByRole('button', { name: /^Expand Test step breakdown/ });
  assert.equal(await chargeExpand.getAttribute('aria-expanded'), 'false');
  assert.equal(await chargePanel.locator('.charge-breakdown').isVisible(), false);
  assert.equal(await chargePanel.evaluate(panel => panel.closest('.options').lastElementChild === panel.closest('.sub-panel-disclosure')), true);
  const extraBounds = await setup.getByRole('group', { name: 'Extra', exact: true }).boundingBox();
  const submitBounds = await setup.getByRole('button', { name: 'Run test', exact: true }).boundingBox();
  assert.ok(Math.abs(extraBounds.width - submitBounds.width) < 1);
  assert.ok(submitBounds.y >= extraBounds.y + extraBounds.height);
  await chargeExpand.click();
  assert.equal(await chargePanel.locator('.charge-breakdown').isVisible(), true);
  await chargePanel.getByRole('button', { name: /^Collapse Test step breakdown/ }).click();
  await page.getByRole('button', { name: 'Expand Advanced settings', exact: true }).click();
  assert.equal(await page.getByRole('tab', { name: 'General', exact: true }).isVisible(), true);
  const runsPanel = page.getByRole('tabpanel', { name: 'General', exact: true });
  const runSettings = runsPanel.getByRole('group', { name: 'Runs', exact: true });
  const capture = runsPanel.getByRole('group', { name: 'Capture', exact: true });
  const timing = runsPanel.getByRole('group', { name: 'Timing', exact: true });
  assert.equal(await timing.getByRole('spinbutton', { name: 'Filmstrip frame rate', exact: true }).inputValue(), '10');
  assert.equal(await timing.getByRole('spinbutton', { name: 'Filmstrip frame rate', exact: true }).getAttribute('max'), '10');
  assert.equal(await capture.getByRole('checkbox', { name: 'Visual completeness', exact: true }).isChecked(), true);
  assert.equal(await capture.getByRole('checkbox', { name: 'Runtime charts', exact: true }).isChecked(), true);
  const runCount = runSettings.getByRole('spinbutton', { name: 'Number of runs', exact: true });
  await runCount.fill('');
  assert.equal(await runCount.inputValue(), '');
  assert.equal(await setup.getByRole('button', { name: 'Run test', exact: true }).isDisabled(), true);
  await runCount.fill('2');
  await capture.getByRole('checkbox', { name: 'Enable debug logging', exact: true }).check();
  const timeout = timing.getByRole('spinbutton', { name: 'Timeout', exact: true });
  await timeout.fill('');
  assert.equal(await timeout.inputValue(), '');
  await timeout.fill('45');
  await timing.getByRole('spinbutton', { name: 'Filmstrip frame rate', exact: true }).fill('8');
  assert.equal(await runSettings.getByRole('spinbutton', { name: 'Timeout', exact: true }).count(), 0);
  assert.equal(await timing.getByRole('checkbox').count(), 0);
  assert.ok((await timing.boundingBox()).y >= (await capture.boundingBox()).y + (await capture.boundingBox()).height);
  if (process.env.CBT_DEV_SCREENSHOT_DIR) {
    await mkdir(process.env.CBT_DEV_SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => { document.activeElement?.blur(); });
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'runs-desktop.png'), fullPage: true });
  }
  assert.equal(await page.getByRole('tab', { name: 'Scripting', exact: true }).isDisabled(), false);
  await page.getByRole('tab', { name: 'Throttling', exact: true }).click();
  await page.getByRole('group', { name: 'Emulation', exact: true }).waitFor();
  const throttlingFieldsets = page.locator('.throttling-fields > fieldset');
  const throttlingPanel = page.getByRole('tabpanel', { name: 'Throttling', exact: true });
  await throttlingPanel.getByRole('spinbutton', { name: 'Width', exact: true }).fill('1280');
  await throttlingPanel.getByRole('spinbutton', { name: 'Height', exact: true }).fill('720');
  await throttlingPanel.getByRole('spinbutton', { name: 'CPU slowdown', exact: true }).fill('2.5');
  await throttlingPanel.getByRole('combobox', { name: 'Emulated device', exact: true }).fill('Desktop Chrome');
  await page.getByRole('option', { name: /^Desktop Chrome ·/ }).click();
  const viewportBounds = await throttlingFieldsets.nth(0).boundingBox();
  const emulationBounds = await throttlingFieldsets.nth(1).boundingBox();
  assert.ok(emulationBounds.y >= viewportBounds.y + viewportBounds.height, 'Advanced fieldsets stack vertically.');
  await page.getByRole('tab', { name: 'Browser', exact: true }).click();
  assert.ok(await page.getByRole('tabpanel', { name: 'Browser', exact: true })
    .evaluate(element => element.scrollHeight <= element.clientHeight + 1));
  await page.getByRole('tab', { name: 'Throttling', exact: true }).click();
  const help = page.getByRole('button', { name: 'About CPU slowdown', exact: true });
  await help.focus();
  await page.getByRole('tooltip').waitFor();
  assert.match(await page.getByRole('tooltip').textContent(), /normal CPU speed/);
  await help.press('Escape');
  await page.getByRole('tooltip').waitFor({ state: 'hidden' });
  if (process.env.CBT_DEV_SCREENSHOT_DIR) {
    await mkdir(process.env.CBT_DEV_SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'run-desktop.png'), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileViewport = await throttlingFieldsets.nth(0).boundingBox();
  const mobileEmulation = await throttlingFieldsets.nth(1).boundingBox();
  assert.ok(mobileEmulation.y >= mobileViewport.y + mobileViewport.height, 'Narrow screens stack the fieldsets.');
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  assert.ok((await timing.boundingBox()).y >= (await capture.boundingBox()).y + (await capture.boundingBox()).height);
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'runs-mobile.png'), fullPage: true });
  await page.getByRole('tab', { name: 'Throttling', exact: true }).click();
  assert.equal(await page.locator('header.marketing-header').count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'run-mobile.png') });
  assert.deepEqual(await page.locator('form').evaluateAll(forms => forms.flatMap(form => [...form.querySelectorAll('input:invalid, select:invalid, textarea:invalid')].map(field => ({ name: field.getAttribute('aria-label') || field.getAttribute('name') || field.id, message: field.validationMessage })))), []);
  const submission = page.waitForResponse(response => response.url() === `${origin}/cbt/locations/local/managed-api/runs`);
  await page.getByRole('button', { name: 'Run test', exact: true }).click();
  const submissionResponse = await submission;
  assert.equal(submissionResponse.status(), 501);
  const submitted = submissionResponse.request().postDataJSON();
  assert.equal(submitted.runCount, 2);
  assert.equal(submitted.debug, true);
  assert.equal(submitted.timeout, 45_000);
  assert.equal(submitted.frameRate, 8);
  assert.equal(submitted.width, 1280);
  assert.equal(submitted.height, 720);
  assert.equal(submitted.cpuThrottle, 2.5);
  assert.equal(submitted.device, 'Desktop Chrome');
  await page.getByText('Local development uses fixture data. Browser tests are not executed or submitted to production.', { exact: true }).waitFor();
  assert.equal((await page.goto(`${origin}/cbt/results`)).status(), 200);
  assert.equal(await page.locator('.page-heading').count(), 0);
  assert.equal(await page.locator('.telescope-history .history-controls').getByRole('heading', { name: 'Filters', exact: true }).count(), 1);
  assert.equal(await page.getByText('Your Cross Browser Test (CBT) test runs', { exact: true }).count(), 0);
  assert.equal(await page.getByText('Design preview', { exact: true }).count(), 0);
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({ width: 1280, height: 900 });
  const completed = page.getByRole('tabpanel', { name: 'Completed', exact: true });
  const layout = completed.getByRole('group', { name: 'Results layout', exact: true });
  await layout.getByRole('button', { name: 'List', exact: true }).click();
  try { await completed.getByRole('table').waitFor({ timeout: 5000 }); } catch (error) {
    assert.fail(JSON.stringify({ pageErrors: errors, content: (await completed.innerText()).slice(0, 2500), tables: await completed.getByRole('table').count(), message: error.message }));
  }
  assert.equal(await completed.getByRole('row').count(), 26);
  await layout.getByRole('button', { name: 'Grid', exact: true }).click();
  const grid = completed.getByRole('list', { name: 'Completed test results', exact: true });
  await grid.waitFor();
  assert.equal(await grid.locator(':scope > li').count(), 25);
  assert.equal(await completed.getByRole('table').count(), 0);
  await grid.getByRole('checkbox').nth(0).check();
  await grid.getByRole('checkbox').nth(1).check();
  await completed.getByRole('link', { name: 'Compare runs', exact: true }).waitFor();
  await layout.getByRole('button', { name: 'List', exact: true }).click();
  await completed.getByRole('table').waitFor();
  assert.equal(await completed.getByRole('checkbox', { checked: true }).count(), 2, 'Comparison survives layout changes.');
  await layout.getByRole('button', { name: 'Grid', exact: true }).click();
  await completed.getByRole('link', { name: 'Next', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('offset') === '25');
  assert.equal(await grid.locator(':scope > li').count(), 6);
  await page.reload({ waitUntil: 'networkidle' });
  await grid.waitFor();
  assert.equal(await layout.getByRole('button', { name: 'Grid', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await grid.locator(':scope > li').count(), 6, 'Grid keeps the same server pagination after reload.');
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'results-grid-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'results-grid-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await completed.getByRole('link', { name: 'Previous', exact: true }).click();
  await page.waitForURL(url => !url.searchParams.has('offset'));
  assert.equal(await grid.locator(':scope > li').count(), 25);
  const resultTabs = page.getByRole('tablist', { name: 'Test results', exact: true });
  assert.equal(await resultTabs.getByRole('tab', { name: 'WebPageTest runs', exact: true }).isDisabled(), false);
  await resultTabs.getByRole('tab', { name: 'Pending (31)', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('tab') === 'pending');
  const pending = page.getByRole('tabpanel', { name: 'Pending (31)', exact: true });
  await pending.getByRole('table').waitFor();
  assert.equal(await pending.getByRole('row').count(), 26);
  assert.equal(await page.getByRole('group', { name: 'Results layout', exact: true }).count(), 0);
  await resultTabs.getByRole('tab', { name: 'Completed', exact: true }).click();
  await grid.waitFor();
  assert.equal(await layout.getByRole('button', { name: 'Grid', exact: true }).getAttribute('aria-pressed'), 'true', 'Returning to Completed keeps its layout.');
  await layout.getByRole('button', { name: 'List', exact: true }).click();
  await completed.getByRole('table').waitFor();
  await resultTabs.getByRole('tab', { name: 'Pending (31)', exact: true }).click();
  await pending.getByRole('table').waitFor();
  await pending.getByRole('link', { name: 'Next', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('pending_offset') === '25');
  assert.equal(await pending.getByRole('row').count(), 7);
  assert.equal(await pending.getByRole('link', { name: 'Next', exact: true }).count(), 0);
  await resultTabs.getByRole('tab', { name: 'Failed', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('tab') === 'failed');
  const failed = page.getByRole('tabpanel', { name: 'Failed', exact: true });
  await failed.getByRole('table').waitFor();
  assert.equal(await failed.getByRole('row').count(), 26);
  assert.equal(await page.getByRole('group', { name: 'Results layout', exact: true }).count(), 0);
  await failed.getByRole('link', { name: 'Next', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('run_offset') === '25');
  assert.equal(await failed.getByRole('row').count(), 7);
  await page.getByRole('combobox', { name: 'Browser', exact: true }).click();
  for (const name of ['Chromium', 'Google Chrome', 'Google Chrome Beta', 'Chrome Canary', 'Microsoft Edge', 'Firefox', 'Safari (WebKit)'])
    assert.equal(await page.getByRole('option', { name, exact: true }).count(), 1);
  await page.getByRole('option', { name: 'All browsers', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Test', exact: true }).fill('Name-only needle');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('url') === 'Name-only needle');
  assert.equal(await failed.getByRole('table').count(), 0, 'Names must not match the URL-only filter.');
  await page.getByRole('searchbox', { name: 'Test', exact: true }).fill('target.example');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('url') === 'target.example');
  assert.equal(await failed.getByRole('row').count(), 26);
  await failed.getByRole('link', { name: 'Next', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('run_offset') === '25');
  assert.equal(await failed.getByRole('row').count(), 2);
  assert.equal(new URL(page.url()).searchParams.get('url'), 'target.example');
  await page.getByRole('button', { name: '30 Min', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('from') === '30m');
  assert.equal(new URL(page.url()).searchParams.has('run_offset'), false);
  assert.equal(new URL(page.url()).searchParams.get('url'), 'target.example');
  assert.equal(await page.getByRole('combobox', { name: 'Status', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Remove Test filter', exact: true }).click();
  await page.waitForURL(url => !url.searchParams.has('url') && url.searchParams.get('tab') === 'failed');
  await resultTabs.getByRole('tab', { name: /^Pending / }).click();
  await page.waitForURL(url => url.searchParams.get('tab') === 'pending');
  await page.getByRole('tabpanel', { name: /^Pending / }).getByRole('table').waitFor();
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'results-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'results-mobile.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal((await page.goto(`${origin}/cbt/results/${DEVELOPMENT_REPORT}?view=owner`)).status(), 200);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: 'Insights', exact: true }).click();
  const nativePanel = page.getByRole('region', { name: 'Native browser timings', exact: true });
  await nativePanel.getByText('120.0 ms', { exact: true }).first().waitFor();
  assert.match(await nativePanel.innerText(), /Input: 10.0 ms.*Processing: 70.0 ms.*Presentation: 40.0 ms/s);
  await page.getByRole('region', { name: 'Browser security checks', exact: true }).getByText('No nosniff response policy observed', { exact: true }).waitFor();
  for (const name of ['CrUX field data', 'Cloudflare BEACON benchmarks', 'Detected technologies'])
    assert.equal(await page.getByRole('region', { name, exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Download field and technology snapshots', exact: true }).count(), 0);

  await page.getByRole('tab', { name: 'Summary', exact: true }).click();
  const navigation = page.getByRole('group', { name: 'Result navigation', exact: true });
  assert.deepEqual(await navigation.locator(':scope > a, :scope > button').allTextContents(), ['Back to results list', 'Share']);
  const visibilityRequests = [];
  let rejectSharing = true;
  await page.route('**/api/cbt/tests/*/visibility', route => {
    visibilityRequests.push(route.request().postDataJSON());
    return rejectSharing ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Sharing is temporarily unavailable.' }) }) : route.continue();
  });
  await navigation.getByRole('button', { name: 'Share', exact: true }).click();
  const sharing = page.getByRole('dialog', { name: 'Share report', exact: true });
  await sharing.getByText('This will make the test public, is this good with you?', { exact: true }).waitFor();
  assert.equal(await sharing.getByRole('textbox', { name: 'Public report link', exact: true }).count(), 0);
  await sharing.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.deepEqual(visibilityRequests, []);
  await navigation.getByRole('button', { name: 'Share', exact: true }).click();
  await sharing.getByRole('button', { name: 'Make public', exact: true }).click();
  await sharing.getByText('Sharing is temporarily unavailable.', { exact: true }).waitFor();
  assert.equal(await sharing.getByRole('textbox', { name: 'Public report link', exact: true }).count(), 0);
  rejectSharing = false;
  await sharing.getByRole('button', { name: 'Make public', exact: true }).click();
  await sharing.getByRole('textbox', { name: 'Public report link', exact: true }).waitFor();
  assert.deepEqual(visibilityRequests, [{ publicResult: true, visibilityRevision: 0 }, { publicResult: true, visibilityRevision: 0 }]);
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'report-share.png') });
  await sharing.getByRole('button', { name: 'Close', exact: true }).click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await navigation.getByRole('button', { name: 'Share', exact: true }).click();
  await sharing.getByRole('textbox', { name: 'Public report link', exact: true }).waitFor();
  assert.equal(await sharing.getByRole('button', { name: 'Make public', exact: true }).count(), 0);
  assert.equal(visibilityRequests.length, 2, 'An already-public report must not request another visibility change.');
  await sharing.getByRole('button', { name: 'Close', exact: true }).click();
  const artifactRequests = [];
  page.on('request', request => { if (request.url().includes(`${DEVELOPMENT_JOURNEY}/artifacts/`)) artifactRequests.push(new URL(request.url()).pathname); });
  assert.equal((await page.goto(`${origin}/cbt/results/${DEVELOPMENT_JOURNEY}?view=owner`)).status(), 200);
  await page.waitForLoadState('networkidle');
  const journey = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'First and repeat views', exact: true }) });
  await journey.waitFor();
  const cards = journey.locator('.journey-step');
  assert.equal(await cards.count(), 2);
  assert.equal(await cards.nth(0).locator('time').getAttribute('datetime'), '2026-12-08T12:00:00.000Z');
  assert.equal(await cards.nth(1).locator('time').getAttribute('datetime'), '2026-12-08T12:00:03.000Z');
  assert.match(await cards.nth(1).locator('time').textContent(), /12:00:03/);
  for (const card of await cards.all()) assert.match(await card.textContent(), /chromium 142/);
  assert.equal(await cards.nth(0).locator('.step-url').textContent(), 'https://example.test/first');
  assert.equal(await cards.nth(1).locator('.step-url').textContent(), 'https://example.test/repeat');
  const reportTabs = page.getByRole('tablist', { name: 'Performance report', exact: true });
  const documentTop = async () => (await reportTabs.boundingBox()).y + await page.evaluate(() => scrollY);
  const initialTabsTop = await documentTop();
  const tabContent = page.locator('.report-tab-content');
  async function assertReportPageFlow(name) {
    const content = await tabContent.boundingBox();
    const footer = await page.getByRole('contentinfo').boundingBox();
    assert.ok(footer.y >= content.y + content.height - 1, `The footer must follow ${name} content.`);
    assert.equal(await tabContent.evaluate(node => node.scrollHeight <= node.clientHeight + 1), true, `${name} must not scroll inside the tab body.`);
    return content.height;
  }
  const heights = [await assertReportPageFlow('Summary')];
  const baselineRequests = artifactRequests.length;
  for (const name of ['Insights', 'All Metrics', 'Waterfall', 'Summary']) {
    await reportTabs.getByRole('tab', { name, exact: true }).click();
    await page.waitForLoadState('networkidle');
    assert.equal(await documentTop(), initialTabsTop, `The selector must stay above ${name}.`);
    heights.push(await assertReportPageFlow(name));
    await journey.getByRole('heading', { name: 'First and repeat views', exact: true }).waitFor();
  }
  assert.ok(Math.max(...heights) > Math.min(...heights) + 1, 'Report content must determine the tab height.');
  assert.equal(artifactRequests.length, baselineRequests, 'Changing tabs must reuse saved artifacts.');
  await reportTabs.getByRole('tab', { name: 'Insights', exact: true }).click();
  await page.getByText('111 observed bytes · 1/1 requests with transfer sizes.', { exact: true }).waitFor();
  let releaseRepeat;
  const repeatGate = new Promise(resolve => { releaseRepeat = resolve; });
  t.after(() => releaseRepeat());
  await page.route(`**/${DEVELOPMENT_JOURNEY}/artifacts/steps/0002/metrics.json`, async route => { await repeatGate; await route.continue(); });
  await journey.getByRole('link', { name: '2. Repeat view', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('step') === '0002');
  await page.locator('.navigation-progress .progress-track').waitFor();
  await journey.getByRole('heading', { name: 'First and repeat views', exact: true }).waitFor();
  assert.equal(await documentTop(), initialTabsTop);
  await assertReportPageFlow('Insights while changing views');
  assert.equal(await page.getByRole('heading', { name: /Loading.*artifacts/i }).count(), 0);
  releaseRepeat();
  await page.getByText('222 observed bytes · 1/1 requests with transfer sizes.', { exact: true }).waitFor();
  await page.waitForLoadState('networkidle');
  await journey.getByRole('link', { name: '1. First view', exact: true }).click();
  await page.getByText('111 observed bytes · 1/1 requests with transfer sizes.', { exact: true }).waitFor();
  await page.waitForLoadState('networkidle');
  for (const count of Object.values(artifactRequests.reduce((counts, path) => ({ ...counts, [path]: (counts[path] ?? 0) + 1 }), {})))
    assert.equal(count, 1, 'Each successfully loaded artifact must be requested once per report.');
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'report-journey-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const mobileTabsTop = await documentTop();
  for (const name of ['Summary', 'Insights']) {
    await reportTabs.getByRole('tab', { name, exact: true }).click();
    await page.waitForLoadState('networkidle');
    assert.equal(await documentTop(), mobileTabsTop);
    await assertReportPageFlow(`${name} on mobile`);
  }
  if (process.env.CBT_DEV_SCREENSHOT_DIR)
    await page.screenshot({ path: join(process.env.CBT_DEV_SCREENSHOT_DIR, 'report-journey-mobile.png'), fullPage: true });
  assert.equal((await page.goto(`${origin}/cbt/demo`)).status(), 200);
  await page.getByRole('heading', { name: 'Cross-browser testing demo', exact: true }).waitFor();
  assert.equal(await page.locator('[name="turnstile_token"], .cf-turnstile').count(), 0);
  assert.deepEqual(demoSignIns, [], 'The existing developer account should not sign in again to view the demo.');
  assert.equal((await page.goto(`${origin}/cbt/planned-features`)).status(), 200);
  const wptFeature = page.getByRole('region', { name: 'Import WPT results', exact: true });
  await wptFeature.getByText('Planned', { exact: true }).waitFor();
  const upvote = wptFeature.getByRole('button', { name: 'Upvote Import WPT results', exact: true });
  await upvote.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Upvote Import WPT results"]')?.getAttribute('aria-pressed') === 'true');
  await page.reload();
  assert.equal(await upvote.getAttribute('aria-pressed'), 'true');
  assert.equal((await page.goto(`${origin}/cbt/schedules`)).status(),200);
  await page.getByRole('heading',{name:'Recurring tests',exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  const submitRecurring = async button => { await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),button.click()]); await page.getByRole('status').filter({hasText:'Saved.'}).waitFor(); };
  const recurring=page.getByRole('region',{name:'New recurring test',exact:true});
  await recurring.getByLabel('Name',{exact:true}).fill('Owned recurring fixture');
  await recurring.getByLabel('Location',{exact:true}).selectOption('00000000-0000-4000-8000-000000000001');
  await recurring.getByText('Advanced test settings',{exact:true}).click();
  await recurring.getByLabel('Additional settings (JSON)',{exact:true}).fill('{"browserTelemetry":true}');
  assert.deepEqual(await recurring.locator('input:invalid,select:invalid,textarea:invalid').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('name'))),[]);
  await submitRecurring(recurring.getByRole('button',{name:'Create recurring test',exact:true}));
  const schedules=page.getByRole('region',{name:'Schedules',exact:true});
  await schedules.getByRole('heading',{name:'Owned recurring fixture',exact:true}).waitFor();
  await schedules.getByRole('button',{name:'Edit',exact:true}).click();
  const editor=page.getByRole('region',{name:'Edit recurring test',exact:true});
  await editor.getByText('Advanced test settings',{exact:true}).click();
  assert.equal(JSON.parse(await editor.getByLabel('Additional settings (JSON)',{exact:true}).inputValue()).browserTelemetry,true);
  assert.equal(JSON.parse(await editor.getByLabel('Additional settings (JSON)',{exact:true}).inputValue()).captureOptions,undefined);
  await submitRecurring(editor.getByRole('button',{name:'Save new version',exact:true}));
  await submitRecurring(schedules.getByRole('button',{name:'Pause',exact:true}));
  await submitRecurring(schedules.getByRole('button',{name:'Resume',exact:true}));
  await submitRecurring(schedules.getByRole('button',{name:'Run now',exact:true}));
  await submitRecurring(page.getByRole('region',{name:'Occurrences',exact:true}).getByRole('button',{name:'Cancel occurrence',exact:true}));
  const credentials=page.getByRole('region',{name:'Stored credentials and parameters',exact:true});
  await credentials.getByLabel('Credential name',{exact:true}).fill('Credential fixture');
  await credentials.getByLabel('Exact target origin',{exact:true}).fill('https://example.com');
  await credentials.getByLabel('Credentials and parameters (JSON)',{exact:true}).fill(JSON.stringify({auth:{username:'fixture',password:'owned-fixture-private-value'}}));
  await submitRecurring(credentials.getByRole('button',{name:'Create reference',exact:true}));
  assert.doesNotMatch(await page.content(),/owned-fixture-private-value/);
  await submitRecurring(credentials.getByRole('button',{name:'Revoke',exact:true}));
  await credentials.getByRole('button',{name:'Resupply',exact:true}).click();
  await credentials.getByLabel('Credentials and parameters (JSON)',{exact:true}).fill(JSON.stringify({auth:{username:'fixture',password:'resupplied-fixture-private-value'}}));
  await submitRecurring(credentials.getByRole('button',{name:'Resupply reference',exact:true}));
  assert.doesNotMatch(await page.content(),/resupplied-fixture-private-value/);
  assert.deepEqual(failedScripts, []);
  assert.deepEqual(errors, []);
});
