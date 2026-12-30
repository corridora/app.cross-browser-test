import { mkdir, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { emulatedDevices as devices } from './emulatedDevices.js';
import { launchTest } from './index.js';
import {
  parseTelescopeCaptureOptions,
  TELESCOPE_CAPTURE_OPTION_KEYS,
  TELESCOPE_OPTIONS_VERSION,
} from './managedOptions.js';
import { DeclarativeScriptStepsSchema } from './managedScenario.js';
import type {
  CaptureAgentHandoff,
  CaptureAgentInput,
  LaunchOptions,
  TestResult,
} from './types.js';

export const CAPTURE_PROTOCOL_VERSION = 1;
/** Public software layouts supported by this installed capture runtime. */
export function captureDeviceProfiles() {
  return Object.entries(devices).map(([name, device]) => ({
    name,
    browser:
      device.defaultBrowserType === 'webkit'
        ? 'safari'
        : device.defaultBrowserType === 'firefox'
          ? 'firefox'
          : 'chrome',
    width: device.viewport.width,
    height: device.viewport.height,
    isMobile: device.isMobile,
  }));
}
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function requireInput(condition: unknown): asserts condition {
  if (!condition) throw new Error('invalid_capture_input');
}

/** Translate a single probe assignment without accepting output, service or policy overrides. */
export function captureAgentOptions(input: CaptureAgentInput): LaunchOptions {
  requireInput(
    input?.protocolVersion === CAPTURE_PROTOCOL_VERSION &&
      isAbsolute(input.workDir) &&
      input.workDir !== '/',
  );
  const run = input.run;
  requireInput(
    run &&
      typeof run.id === 'string' &&
      uuid.test(run.id) &&
      run.optionsVersion === TELESCOPE_OPTIONS_VERSION,
  );
  requireInput(
    (run.repeatView === undefined || typeof run.repeatView === 'boolean') &&
      (run.lighthouse === undefined || typeof run.lighthouse === 'boolean'),
  );
  requireInput(
    run.runNumber === undefined ||
      (Number.isInteger(run.runNumber) &&
        run.runNumber >= 1 &&
        run.runNumber <= 20),
  );
  requireInput(
    [
      'chromium',
      'chrome',
      'chrome-beta',
      'canary',
      'edge',
      'firefox',
      'safari',
    ].includes(run.browser),
  );
  requireInput(['http:', 'https:'].includes(new URL(run.url).protocol));
  requireInput(
    (run.width === undefined && run.height === undefined) ||
      (Number.isInteger(run.width) &&
        run.width! > 0 &&
        run.width! <= 8192 &&
        Number.isInteger(run.height) &&
        run.height! > 0 &&
        run.height! <= 8192),
  );
  requireInput(
    run.cpuThrottle === undefined ||
      (Number.isFinite(run.cpuThrottle) &&
        run.cpuThrottle >= 1 &&
        run.cpuThrottle <= 100 &&
        !['firefox', 'safari'].includes(run.browser)),
  );
  requireInput(
    !('leaseToken' in run) &&
      !('owner' in run) &&
      Number.isInteger(run.timeout) &&
      run.timeout >= 1000 &&
      run.timeout <= 600000,
  );
  requireInput(
    Number.isSafeInteger(input.maxCaptureBytes) &&
      input.maxCaptureBytes > 0 &&
      input.maxCaptureBytes <= 536870912,
  );
  const { uploadUrl, token, fd } = input.handoff;
  const url = new URL(uploadUrl);
  // URL parsing alone normalizes alternate IPv4 spellings and dot segments.
  requireInput(
    url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      Number(url.port) > 0 &&
      (uploadUrl === url.origin || uploadUrl === `${url.origin}/`),
  );
  requireInput(
    fd === 3 && typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token),
  );
  const raw = run.captureOptions ?? {};
  requireInput(
    Object.keys(raw).every(key =>
      (TELESCOPE_CAPTURE_OPTION_KEYS as readonly string[]).includes(key),
    ),
  );
  const settings = parseTelescopeCaptureOptions(raw, run.browser, run.url);
  const { flags, device: deviceName, cookies, ...capture } = settings;
  const device = deviceName ? devices[deviceName] : undefined;
  requireInput(!deviceName || device);
  const steps = run.scriptSteps
    ? DeclarativeScriptStepsSchema.parse(run.scriptSteps)
    : undefined;
  return {
    ...capture,
    ...(cookies ? { cookies: cookies as LaunchOptions['cookies'] } : {}),
    url: run.url,
    browser: run.browser,
    timeout: run.timeout,
    ...(steps ? { scriptSteps: steps } : {}),
    ...(run.repeatView ? { repeatView: true } : {}),
    ...(run.width !== undefined ? { width: run.width } : {}),
    ...(run.height !== undefined ? { height: run.height } : {}),
    ...(run.cpuThrottle !== undefined ? { cpuThrottle: run.cpuThrottle } : {}),
    ...(flags ? { args: flags } : {}),
    ...(device ? { device, deviceName } : {}),
    // The probe invokes optional audits after the timed capture has closed.
    lighthouse: false,
    headless: true,
    managedContext: { testId: run.id, run: run.runNumber ?? 1 },
    resultsDir: join(input.workDir, 'captures'),
    uploadUrl: null,
    html: false,
    openHtml: false,
    list: false,
    zip: false,
    baseline: false,
  };
}

/** Execute once and retain output until the probe acknowledges durable local ownership. */
export async function captureOnce(
  input: CaptureAgentInput,
  handoff: CaptureAgentHandoff,
  execute: (options: LaunchOptions) => Promise<TestResult> = launchTest,
) {
  const options = captureAgentOptions(input);
  const work = await realpath(input.workDir);
  requireInput(work === input.workDir);
  await mkdir(options.resultsDir!, { recursive: true });
  requireInput(
    (await realpath(options.resultsDir!)) === join(work, 'captures'),
  );
  const controller = new AbortController();
  const cancel = () => controller.abort(new Error('probe_cancelled'));
  process.once('SIGTERM', cancel);
  process.once('SIGINT', cancel);
  try {
    const result = await execute({
      ...options,
      signal: controller.signal,
      onProgress: progress =>
        process.stdout.write(
          `${JSON.stringify({ type: 'progress', phase: progress.phase })}\n`,
        ),
    });
    const state = controller.signal.aborted
      ? 'cancelled'
      : result.success
        ? 'passed'
        : 'failed';
    let captured = false;
    if (result.testId && result.resultsPath) {
      const path = await realpath(result.resultsPath);
      requireInput(path.startsWith(`${work}/`) && path !== work);
      const receipt = await handoff(
        input,
        path,
        result.testId,
        state,
        controller.signal,
      );
      requireInput(
        receipt.accepted === true &&
          receipt.runId === input.run.id &&
          receipt.captureId === result.testId &&
          /^[a-f0-9]{64}$/.test(receipt.manifestSha256) &&
          Number.isSafeInteger(receipt.bytesStored) &&
          receipt.bytesStored >= 0 &&
          receipt.bytesStored <= input.maxCaptureBytes,
      );
      captured = true;
    } else requireInput(!result.success);
    return {
      type: 'complete' as const,
      state: controller.signal.aborted ? 'cancelled' : state,
      captured,
    };
  } finally {
    process.removeListener('SIGTERM', cancel);
    process.removeListener('SIGINT', cancel);
  }
}
