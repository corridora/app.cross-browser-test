import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectConsentRum, rumInstallConfig } from '../src/lib/shared/consent-rum.ts';

const settings = {
  RUM_SCRIPT_URL: 'https://rum.example.test/corridora-rum.js?ckid=public-browser-key',
  RUM_APP_NAME: 'CBT',
  PUBLIC_INGEST_URL: 'https://ingest.example.test',
  RUM_TRACE_PROPAGATION_ORIGINS: 'https://api.example.test',
  OTEL_SERVER_KEY: 'private-server-key',
};

test('browser RUM config includes the public key and excludes server credentials', () => {
  const config = rumInstallConfig(settings);
  assert.deepEqual(config, {
    scriptUrl: settings.RUM_SCRIPT_URL,
    endpoint: settings.PUBLIC_INGEST_URL,
    serviceName: 'CBT',
    tracePropagationOrigins: ['https://api.example.test'],
  });
  assert.equal(JSON.stringify(config).includes(settings.OTEL_SERVER_KEY), false);
  assert.equal(rumInstallConfig({ ...settings, OTEL_CLIENT_TRACING_ENABLED: '0' }), null);
  assert.equal(rumInstallConfig({ ...settings, RUM_SCRIPT_URL: 'javascript:alert(1)' }), null);
  assert.equal(rumInstallConfig({ ...settings, RUM_SCRIPT_URL: '' }), null);
});

test('configured RUM loads once into the head after consent and honors withdrawal', t => {
  let snapshot = { state: 'pending', revision: 0 };
  let subscriber;
  const consent = {
    getSnapshot: () => snapshot,
    subscribe(callback) { subscriber = callback; callback(snapshot); return () => {}; },
  };
  const choose = state => {
    snapshot = { state, revision: snapshot.revision + 1 };
    subscriber(snapshot);
  };
  const scripts = [];
  const document = Object.assign(new EventTarget(), {
    createElement: () => Object.assign(new EventTarget(), { dataset: {} }),
    head: { append: script => scripts.push(script) },
  });
  const host = { document };
  const disconnect = connectConsentRum(rumInstallConfig(settings), { window: host, document, consent });
  t.after(disconnect);
  assert.equal(scripts.length, 0);
  choose('granted');
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, settings.RUM_SCRIPT_URL);
  assert.equal(scripts[0].async, true);
  assert.equal(scripts[0].dataset.consent, 'pending');
  assert.equal(scripts[0].dataset.endpoint, undefined);

  const initializations = [], choices = [];
  host.CorridoraRum = {
    consentVersion: 2,
    init: config => initializations.push(config),
    async setConsent(state, guard) { choices.push({ state, guard }); },
  };
  scripts[0].dispatchEvent(new Event('load'));
  assert.equal(initializations.length, 1);
  assert.equal(initializations[0].serviceName, 'CBT');
  assert.equal(initializations[0].ingestKey, 'public-browser-key');
  const grant = choices.at(-1);
  assert.equal(grant.state, 'granted');
  assert.equal(grant.guard.isCurrent(), true);
  choose('denied');
  assert.equal(choices.at(-1).state, 'denied');
  assert.equal(grant.guard.isCurrent(), false);
  choose('granted');
  assert.equal(scripts.length, 1);
  assert.equal(initializations.length, 1);
});
