import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readBrowserTelemetry } from '../src/runtimeTelemetryProjection.js';
import { renderObservationReport } from '../src/observationReport.js';
const raw = JSON.parse(
  readFileSync(
    new URL('../tests/browser-telemetry-v2.json', import.meta.url),
    'utf8',
  ),
);
it('preserves v1 compatibility and rejects unknown versions while projecting safe v2 scalar evidence', () => {
  const projected = readBrowserTelemetry(raw);
  expect(projected?.samples[0].heapUsedBytes).toBe(2000000);
  expect(projected?.samples[0].cpuPercent).toBe(0);
  expect(JSON.stringify(projected)).not.toMatch(/private-|secret\.invalid/);
  expect(readBrowserTelemetry(projected)).toEqual(projected);
  const legacy = readBrowserTelemetry({
    ...raw,
    schemaVersion: 1,
    collector: 'cdp-performance-v1',
  });
  expect(legacy?.schemaVersion).toBe(1);
  expect(legacy?.provenance).toBeUndefined();
  expect(legacy?.samples[0].heapUsedBytes).toBeUndefined();
  expect(readBrowserTelemetry({ ...raw, schemaVersion: 99 })).toBeNull();
});
it('renders private static runtime exports as inert bounded tables without raw host or page identity', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'cbt-runtime-export-'));
  try {
    writeFileSync(
      path.join(directory, 'browser-telemetry.json'),
      JSON.stringify(raw),
    );
    const html = renderObservationReport(directory);
    expect(html).toContain('Browser runtime diagnostics');
    expect(html).toContain('1.91');
    expect(html).toContain('step-start 0001');
    expect(html).not.toMatch(/private-|secret\.invalid/);
    writeFileSync(
      path.join(directory, 'browser-telemetry.json'),
      JSON.stringify({
        ...raw,
        provenance: {
          ...raw.provenance,
          browserVersion: '<script>alert(1)</script>',
        },
      }),
    );
    expect(renderObservationReport(directory)).toContain(
      'Unsupported or unavailable runtime schema',
    );
    expect(renderObservationReport(directory)).not.toContain('<script>');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
