import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTelescopeCaptureDraft, parseTelescopeCaptureDraft } from '../src/lib/host/telescope-capture-controls.ts';

const row = (key, value = '', sensitive = false) => ({ key, value, sensitive, valueMode: 'replace' });

test('request header rows retain execution values and identify sensitive headers', () => {
  const draft = createTelescopeCaptureDraft();
  assert.equal(parseTelescopeCaptureDraft(draft).options.headers, undefined);
  draft.headers = [row(' Accept-Language ', 'en-US'), row('Authorization', 'Bearer fixture', true), row('X-Empty')];
  const { options, error } = parseTelescopeCaptureDraft(draft);
  assert.equal(error, '');
  assert.deepEqual(options.headers, { 'Accept-Language': 'en-US', Authorization: 'Bearer fixture', 'X-Empty': '' });
  assert.deepEqual(options.sensitiveHeaders, ['authorization']);
  assert.equal(draft.headers[1].sensitive, true);
  draft.headers = [];
  assert.equal(parseTelescopeCaptureDraft(draft).options.headers, undefined);
  assert.equal(parseTelescopeCaptureDraft(draft).options.sensitiveHeaders, undefined);
});

test('request and response bodies are disabled by default and can be enabled independently', () => {
  const draft = createTelescopeCaptureDraft();
  assert.equal(draft.captureRequestBodies, false);
  assert.equal(draft.captureResponseBodies, false);
  assert.equal(Boolean(parseTelescopeCaptureDraft(draft).options.captureRequestBodies), false);
  assert.equal(Boolean(parseTelescopeCaptureDraft(draft).options.captureResponseBodies), false);
  draft.captureRequestBodies = true;
  assert.equal(parseTelescopeCaptureDraft(draft).options.captureRequestBodies, true);
  assert.equal(Boolean(parseTelescopeCaptureDraft(draft).options.captureResponseBodies), false);
  draft.captureRequestBodies = false;
  draft.captureResponseBodies = true;
  assert.equal(Boolean(parseTelescopeCaptureDraft(draft).options.captureRequestBodies), false);
  assert.equal(parseTelescopeCaptureDraft(draft).options.captureResponseBodies, true);
});

test('changing a sensitive header back to ordinary clears its capture exclusion', () => {
  const draft = createTelescopeCaptureDraft();
  draft.headers = [row('X-Private', 'fixture', true)];
  assert.deepEqual(parseTelescopeCaptureDraft(draft).options.sensitiveHeaders, ['x-private']);
  draft.headers[0].sensitive = false;
  assert.equal(parseTelescopeCaptureDraft(draft).options.sensitiveHeaders, undefined);
  assert.deepEqual(parseTelescopeCaptureDraft(draft).options.headers, { 'X-Private': 'fixture' });
});

test('request header rows retain validation before map conversion can discard duplicates', () => {
  for (const headers of [
    [row('Accept'), row('Accept')],
    [row('Accept'), row(' accept ')],
  ]) {
    const draft = { ...createTelescopeCaptureDraft(), headers };
    assert.match(parseTelescopeCaptureDraft(draft).error, /unique/);
  }
  for (const headers of [
    [row('')],
    [row('Host', 'example.test')],
    [row('X-Test', 'x'.repeat(8193))],
    Array.from({ length: 51 }, (_, index) => row(`X-Test-${index}`)),
    [{ ...row('Authorization'), valueMode: 'keep' }],
  ]) {
    const result = parseTelescopeCaptureDraft({ ...createTelescopeCaptureDraft(), headers });
    assert.equal(result.options, null);
    assert.ok(result.error);
  }
});
