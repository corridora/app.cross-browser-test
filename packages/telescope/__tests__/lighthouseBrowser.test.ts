import { afterEach, expect, it, vi } from 'vitest';

const available = vi.hoisted(() => vi.fn());
vi.mock('node:fs', () => ({ existsSync: available }));

import { lighthouseExecutablePath } from '../src/lighthouseBrowser.js';

afterEach(() => vi.resetAllMocks());

it('resolves the matching Playwright headless shell rather than full Chrome', () => {
  available.mockReturnValue(true);
  const executable = lighthouseExecutablePath();
  expect(executable).toMatch(
    /(?:chrome-headless-shell|headless_shell)(?:\.exe)?$/,
  );
  expect(available).toHaveBeenCalledWith(executable);
});

it('does not advertise audits when only full Chromium is installed', () => {
  available.mockImplementation(
    (filename: string) => !/headless[_-]shell/.test(filename),
  );
  expect(lighthouseExecutablePath()).toBeNull();
});
