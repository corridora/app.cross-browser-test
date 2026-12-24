import { defineConfig } from 'vitest/config';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const hostDiagnostics = fileURLToPath(
  new URL('../web/src/lib/host/telescope-diagnostics.ts', import.meta.url),
);

export default defineConfig({
  // The pure host reader is tested directly without requiring a generated web build.
  oxc: { exclude: [/node_modules/, hostDiagnostics] },
  plugins: [
    {
      name: 'standalone-host-diagnostics',
      enforce: 'pre',
      transform(code, id) {
        if (id !== hostDiagnostics) return;
        return { code: stripTypeScriptTypes(code), map: null };
      },
    },
  ],
  test: {
    testTimeout: 10_000,
    maxWorkers: 1,
    coverage: {
      provider: 'v8',
    },
    include: ['__tests__/**/*.test.ts'],
  },
});
