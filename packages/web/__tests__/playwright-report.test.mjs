import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTelescopeCaptureDraft, parseTelescopeCaptureDraft } from '../src/lib/host/telescope-capture-controls.ts';
import { parseTelescopeCaptureOptions as parseShared } from '../src/lib/shared/telescope-capture-options.ts';
import { projectTelescopeArtifacts, isRestrictedTelescopeArtifact } from '../src/lib/host/telescope-result-access.ts';
import { loadReportArtifacts } from '../(app)/product/telescope/report/data.ts';

test('the report setting is off by default and survives form/shared parsing', () => {
  const draft = createTelescopeCaptureDraft();
  assert.equal(draft.includePlaywrightReport, false);
  assert.equal(parseTelescopeCaptureDraft(draft).options.includePlaywrightReport, undefined);
  draft.includePlaywrightReport = true;
  assert.equal(parseTelescopeCaptureDraft(draft).options.includePlaywrightReport, true);
  assert.equal(parseShared({ includePlaywrightReport: true }).includePlaywrightReport, true);
  assert.throws(() => parseShared({ includePlaywrightReport: 'true' }));
});

test('trace references come from the authorized manifest and remain restricted', async () => {
  const filename = 'playwright-trace.zip';
  assert.equal(isRestrictedTelescopeArtifact(filename), true);
  const artifacts = { playwrightTrace: '/capture/playwright-trace.zip', files: [filename] };
  assert.equal(projectTelescopeArtifacts(artifacts).playwrightTrace, undefined);
  assert.equal(projectTelescopeArtifacts(artifacts, true).playwrightTrace, artifacts.playwrightTrace);
  const result = { id: 'trace-test', name: 'Trace test', url: 'https://example.com', capturedAt: '2026-12-21T12:00:00Z', browser: 'Chromium', metrics: {}, advanced: {}, artifactSource: { baseUrl: '/capture', files: [filename] } };
  const signal = new AbortController().signal;
  assert.equal((await loadReportArtifacts(result, null, signal, true)).playwrightTrace, artifacts.playwrightTrace);
  assert.equal((await loadReportArtifacts(result, null, signal, false)).playwrightTrace, undefined);
  assert.equal((await loadReportArtifacts({ ...result, artifactSource: { baseUrl: '/capture', files: [] } }, null, signal, true)).playwrightTrace, undefined);
});
