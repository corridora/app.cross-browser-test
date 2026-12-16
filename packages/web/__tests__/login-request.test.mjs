import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTelescopeCaptureDraft, parseTelescopeCaptureDraft } from '../src/lib/host/telescope-capture-controls.ts';
import { telescopeRunCharge } from '../src/lib/shared/telescope-run-options.ts';

test('login defaults and submission count authentication even without capture', () => {
  const draft = createTelescopeCaptureDraft();
  assert.equal(draft.captureLogin, true);
  assert.equal(draft.loginMethod, 'POST');
  assert.equal(parseTelescopeCaptureDraft(draft).options.loginRequest, undefined);
  Object.assign(draft, { authEnabled: true, loginEndpoint: 'https://example.com/login', username: 'tester', password: 'private-password' });
  const { options, error } = parseTelescopeCaptureDraft(draft);
  assert.equal(error, '');
  assert.equal(options.loginRequest.endpoint, draft.loginEndpoint);
  assert.equal(options.auth, undefined);
  assert.equal(telescopeRunCharge({ runCount: 3, repeatView: true, loginRequest: options.loginRequest }).total, 9);
  draft.captureLogin = false;
  assert.equal(telescopeRunCharge({ runCount: 3, loginRequest: parseTelescopeCaptureDraft(draft).options.loginRequest }).authentications, 3);
});
