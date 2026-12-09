import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTelescopeCaptureDraft, parseTelescopeCaptureDraft } from '../src/lib/host/telescope-capture-controls.ts';

const row = (key, value = '', sensitive = false) => ({ key, value, sensitive, valueMode: 'replace' });

test('request header rows produce the existing header map without editor metadata', () => {
  const draft = createTelescopeCaptureDraft();
  assert.equal(parseTelescopeCaptureDraft(draft).options.headers, undefined);
  draft.headers = [row(' Accept-Language ', 'en-US'), row('Authorization', 'Bearer fixture', true), row('X-Empty')];
  const { options, error } = parseTelescopeCaptureDraft(draft);
  assert.equal(error, '');
  assert.deepEqual(options.headers, { 'Accept-Language': 'en-US', Authorization: 'Bearer fixture', 'X-Empty': '' });
  assert.equal(draft.headers[1].sensitive, true);
  draft.headers = [];
  assert.equal(parseTelescopeCaptureDraft(draft).options.headers, undefined);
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
