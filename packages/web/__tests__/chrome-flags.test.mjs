import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addTelescopeChromeFlag, createTelescopeCaptureDraft, parseTelescopeCaptureDraft,
  removeTelescopeChromeFlag, telescopeChromeFlagOptions, telescopeChromeFlags,
} from '../src/lib/host/telescope-capture-controls.ts';

test('selected Chrome flags deduplicate, remove individually, and submit as the existing array', () => {
  const draft = createTelescopeCaptureDraft();
  assert.deepEqual(telescopeChromeFlags(draft.flags), []);
  draft.flags = addTelescopeChromeFlag(draft.flags, '--hide-scrollbars');
  draft.flags = addTelescopeChromeFlag(draft.flags, '--disable-extensions');
  draft.flags = addTelescopeChromeFlag(draft.flags, '--hide-scrollbars');
  assert.deepEqual(parseTelescopeCaptureDraft(draft, 'chrome').options.flags, ['--hide-scrollbars', '--disable-extensions']);
  assert.equal(telescopeChromeFlagOptions('', draft.flags).find(option => option.value === '--hide-scrollbars').disabled, true);
  draft.flags = removeTelescopeChromeFlag(draft.flags, '--hide-scrollbars');
  assert.deepEqual(parseTelescopeCaptureDraft(draft, 'chrome').options.flags, ['--disable-extensions']);
  draft.flags = removeTelescopeChromeFlag(draft.flags, '--disable-extensions');
  assert.equal(parseTelescopeCaptureDraft(draft, 'chrome').options.flags, undefined);
});

test('language and color profile selections replace only their own prior values', () => {
  let flags = '--hide-scrollbars, --lang=en-US\n--force-color-profile=srgb';
  flags = addTelescopeChromeFlag(flags, '--lang=es-MX');
  flags = addTelescopeChromeFlag(flags, '--force-color-profile=display-p3');
  assert.deepEqual(telescopeChromeFlags(flags), ['--hide-scrollbars', '--lang=es-MX', '--force-color-profile=display-p3']);
  const draft = { ...createTelescopeCaptureDraft(), flags };
  assert.deepEqual(parseTelescopeCaptureDraft(draft, 'chrome').options.flags, telescopeChromeFlags(flags));
});

test('language suggestions preserve all bounded managed values without accepting arbitrary flags', () => {
  for (const language of ['es-MX', 'zh-Hant-TW', 'en_US', 'custom.1', 'x'.repeat(100)]) {
    const flag = `--lang=${language}`;
    assert.equal(telescopeChromeFlagOptions(flag, '').some(option => option.value === flag), true);
    assert.deepEqual(telescopeChromeFlags(addTelescopeChromeFlag('', flag)), [flag]);
    assert.equal(parseTelescopeCaptureDraft({ ...createTelescopeCaptureDraft(), flags: flag }, 'chrome').error, '');
  }
  for (const flag of ['--no-sandbox', '--proxy-server=example.com', '--lang=', '--lang=en US', '--lang=en\n--no-sandbox', `--lang=${'x'.repeat(101)}`, '--force-color-profile=custom']) {
    assert.equal(addTelescopeChromeFlag('--hide-scrollbars', flag), '--hide-scrollbars');
    assert.equal(telescopeChromeFlagOptions(flag, '').some(option => option.value === flag), false);
  }
});
