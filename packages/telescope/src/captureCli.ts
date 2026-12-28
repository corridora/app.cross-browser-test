#!/usr/bin/env node
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { captureOnce } from './captureAgent.js';
import type { CaptureAgentHandoff, CaptureAgentInput } from './types.js';

// The local SDK path is fixed by the installed probe profile, never by job input.
try {
  const [flag, file, ...extra] = process.argv.slice(2);
  if (flag !== '--probe-sdk' || !file || !isAbsolute(file) || extra.length)
    throw new Error('probe_sdk_required');
  const sdk = (await import(pathToFileURL(file).href)) as {
    readRunnerInput(): Promise<CaptureAgentInput>;
    handoffDirectory: CaptureAgentHandoff;
  };
  const result = await captureOnce(
    await sdk.readRunnerInput(),
    sdk.handoffDirectory,
  );
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = result.state === 'passed' ? 0 : 1;
} catch {
  process.stderr.write('capture_failed\n');
  process.exitCode = 1;
}
