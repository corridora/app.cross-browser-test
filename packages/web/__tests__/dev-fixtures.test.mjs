import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { developmentApi, DEVELOPMENT_SESSION, DEVELOPMENT_USER } from '../scripts/dev-fixtures.mjs';

test('development API authenticates only its fixture identity and never executes submissions', async t => {
  const api = createServer(developmentApi);
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => { api.closeAllConnections(); api.close(); });
  const origin = `http://127.0.0.1:${api.address().port}`;
  assert.equal((await fetch(`${origin}/web/api/v1/auth/me`)).status, 401);
  assert.equal((await fetch(`${origin}/web/api/v1/auth/me`, { headers: { cookie: 'corridora_session=some-other-session' } })).status, 401);
  const session = await fetch(`${origin}/web/api/v1/auth/me`, { headers: { cookie: `corridora_session=${DEVELOPMENT_SESSION}` } }).then(response => response.json());
  assert.equal(session.user.id, DEVELOPMENT_USER);
  assert.equal(session.demo_mode, false);
  for (const operation of ['runs', 'batches']) {
    const response = await fetch(`${origin}/web/api/v1/cbt/${operation}`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/' }) });
    assert.equal(response.status, 501);
    assert.match((await response.json()).error, /not executed or submitted to production/);
  }
  assert.equal((await fetch(`${origin}/web/api/v1/auth/login`, { method: 'POST' })).status, 404);
  const health = await fetch(`${origin}/health`).then(response => response.json());
  const previousFixtures = process.env.CBT_DEV_HISTORY_FIXTURES;
  process.env.CBT_DEV_HISTORY_FIXTURES = 'true';
  t.after(() => { if (previousFixtures === undefined) delete process.env.CBT_DEV_HISTORY_FIXTURES; else process.env.CBT_DEV_HISTORY_FIXTURES = previousFixtures; });
  const wpt = await fetch(`${origin}/web/api/v1/cbt/tests?source=webpagetest`).then(response => response.json());
  assert.equal(wpt.total, 0);
  const native = await fetch(`${origin}/web/api/v1/cbt/tests?source=cbt`).then(response => response.json());
  assert.equal(native.total, 31);
  assert.ok(native.runs.every(run => !Object.hasOwn(run, 'runNumber')));
  assert.equal((await fetch(`${origin}/web/api/v1/cbt/imports/webpagetest`, { method: 'POST', body: '{}' })).status, 501);
  assert.ok(health.devices.some(device => device.name === 'Desktop Chrome' && device.browser === 'chrome'));
});
