import { mkdtemp, realpath, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { captureAgentOptions, captureOnce } from '../src/captureAgent.js';
import type {
  CaptureAgentInput,
  CaptureAgentHandoff,
  LaunchOptions,
} from '../src/types.js';

function input(workDir: string): CaptureAgentInput {
  return {
    protocolVersion: 1,
    workDir,
    maxCaptureBytes: 1024,
    run: {
      id: randomUUID(),
      optionsVersion: 11,
      url: 'https://example.com/',
      browser: 'chromium',
      timeout: 1000,
    },
    handoff: {
      uploadUrl: 'http://127.0.0.1:43219/',
      token: 'a'.repeat(43),
      fd: 3,
    },
  };
}
describe('capture-only probe entry', () => {
  it('pins execution/output and rejects remote handoff or service overrides before launching', () => {
    const request = input('/work');
    expect(captureAgentOptions(request)).toMatchObject({
      headless: true,
      uploadUrl: null,
      html: false,
      zip: false,
      baseline: false,
      lighthouse: false,
      resultsDir: '/work/captures',
      managedContext: { testId: request.run.id, run: 1 },
    });
    // The supervisor supplies an origin without a trailing slash.
    expect(() =>
      captureAgentOptions({
        ...request,
        handoff: { ...request.handoff, uploadUrl: 'http://127.0.0.1:43219' },
      }),
    ).not.toThrow();
    for (const url of [
      'https://example.com/',
      'http://localhost:43219/',
      'http://127.1:43219/',
      'http://2130706433:43219/',
      'http://127.0.0.1/',
      'http://127.0.0.1:0/',
      'http://127.0.0.1:043219/',
      'http://127.0.0.1:43219/other/..',
      'http://127.0.0.1:43219/other',
      'http://127.0.0.1:43219/?redirect=1',
      'http://127.0.0.1:43219/#',
      'http://user@127.0.0.1:43219/',
    ])
      expect(() =>
        captureAgentOptions({
          ...request,
          handoff: { ...request.handoff, uploadUrl: url },
        }),
      ).toThrow();
    for (const invalid of [
      { fd: 4 },
      { token: 'short' },
      { token: ['a'.repeat(43)] },
    ])
      expect(() =>
        captureAgentOptions({
          ...request,
          handoff: {
            ...request.handoff,
            ...invalid,
          } as CaptureAgentInput['handoff'],
        }),
      ).toThrow();
    for (const key of [
      'uploadUrl',
      'resultsDir',
      'html',
      'headless',
      'script',
      'allowedHosts',
      'extensionSetting',
    ])
      expect(() =>
        captureAgentOptions({
          ...request,
          run: { ...request.run, captureOptions: { [key]: 'forbidden' } },
        }),
      ).toThrow();
    expect(() =>
      captureAgentOptions({
        ...request,
        run: {
          ...request.run,
          leaseToken: randomUUID(),
        } as CaptureAgentInput['run'],
      }),
    ).toThrow();
    expect(
      captureAgentOptions({
        ...request,
        run: {
          ...request.run,
          captureOptions: {
            device: 'CBT Android lower v1',
            flags: ['--lang=en'],
            traceContext: true,
          },
        },
      }),
    ).toMatchObject({
      device: { viewport: { width: 360, height: 780 } },
      args: ['--lang=en'],
      traceContext: true,
    });
  });
  it('executes once, hands off partial output, and retains it when acceptance is lost', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'cbt-capture-entry-')),
    );
    try {
      const request = input(root),
        captureId = `2026_12_27_12_00_00_${randomUUID()}`;
      let launches = 0,
        observed: LaunchOptions | undefined;
      const execute = async (options: LaunchOptions) => {
        launches++;
        observed = options;
        await writeFile(
          join(options.resultsDir!, 'evidence.json'),
          'owned fixture',
        );
        return {
          success: false as const,
          error: 'fixture failure',
          testId: captureId,
          resultsPath: options.resultsDir,
        };
      };
      const lost: CaptureAgentHandoff = async () => {
        throw new Error('lost receipt');
      };
      await expect(captureOnce(request, lost, execute)).rejects.toThrow(
        'lost receipt',
      );
      expect(launches).toBe(1);
      expect(observed?.signal).toBeInstanceOf(AbortSignal);
      expect(await readFile(join(root, 'captures/evidence.json'), 'utf8')).toBe(
        'owned fixture',
      );
      const accepted: CaptureAgentHandoff = async (given, path, id, state) => {
        expect(given.run.id).toBe(request.run.id);
        expect(path).toBe(join(root, 'captures'));
        expect(state).toBe('failed');
        return {
          accepted: true,
          runId: given.run.id,
          captureId: id,
          manifestSha256: 'a'.repeat(64),
          bytesStored: 13,
        };
      };
      expect(await captureOnce(request, accepted, execute)).toMatchObject({
        type: 'complete',
        state: 'failed',
        captured: true,
      });
      expect(await readFile(join(root, 'captures/evidence.json'), 'utf8')).toBe(
        'owned fixture',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
