import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const requirePlaywright = createRequire(import.meta.resolve('playwright'));

/** Resolve the installed headless browser with Playwright's platform and revision mapping. */
export function lighthouseExecutablePath(): string | null {
  try {
    // The registry is part of the pinned Playwright bundle. Use its mapping so
    // custom browser caches, platform names and revision overrides stay aligned
    // with the browser installed by `playwright install chromium`.
    const bundle = requirePlaywright('playwright-core/lib/coreBundle') as {
      registry?: {
        registry?: {
          findExecutable?: (
            name: string,
          ) => { executablePath: () => string | undefined } | undefined;
        };
      };
    };
    const executable = bundle.registry?.registry
      ?.findExecutable?.('chromium-headless-shell')
      ?.executablePath();
    return executable && existsSync(executable) ? executable : null;
  } catch {
    return null;
  }
}
