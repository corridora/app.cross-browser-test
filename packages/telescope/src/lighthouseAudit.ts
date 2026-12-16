import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'puppeteer-core';
import { startAgentBrowserProxy } from './agentBrowserProxy.js';
import { lighthouseExecutablePath } from './lighthouseBrowser.js';
import type { LaunchOptions, ScenarioManifest } from './types.js';

/** Run a separate desktop audit without changing the timed capture's context. */
export async function runLighthouseAudit(
  options: LaunchOptions,
  directory: string,
): Promise<void> {
  const destination = path.join(directory, 'lighthouse.json');
  let chrome: Awaited<ReturnType<typeof launch>> | undefined;
  let proxy: Awaited<ReturnType<typeof startAgentBrowserProxy>> | undefined;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  // Include browser startup in the audit deadline. A blocked control connection
  // must never prevent the native capture from reaching its terminal manifest.
  const stopped = new Promise<never>((_, reject) => {
    controller.signal.addEventListener(
      'abort',
      () => reject(new Error('Audit stopped')),
      { once: true },
    );
  });
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    options.signal?.throwIfAborted();
    const audit = async () => {
      const chromePath = lighthouseExecutablePath();
      if (!chromePath) throw new Error('Chromium headless shell unavailable');
      if (options.allowedHosts)
        proxy = await startAgentBrowserProxy(options.allowedHosts);
      controller.signal.throwIfAborted();
      chrome = await launch({
        executablePath: chromePath,
        // Use Playwright's headless distribution. Full Chrome's
        // headless mode can load documents without producing paint frames.
        headless: 'shell',
        // Managed hosts block loopback TCP. Pass an existing pipe-backed page to
        // Lighthouse so it never creates a WebSocket/debugging-port connection.
        pipe: true,
        signal: controller.signal,
        timeout: 10_000,
        protocolTimeout: 10_000,
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        defaultViewport: null,
        ignoreDefaultArgs: ['--enable-automation'],
        args: [
          // Match the capture browser's root-user policy. Chromium cannot start
          // with its sandbox enabled as root in the Playwright CI container.
          ...(process.getuid?.() === 0
            ? ['--no-sandbox', '--disable-setuid-sandbox']
            : []),
          '--disable-dev-shm-usage',
          '--no-first-run',
          '--disable-quic',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
          ...(proxy
            ? [
                `--proxy-server=${proxy.server}`,
                '--proxy-bypass-list=<-loopback>',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
              ]
            : []),
        ],
      });
      const page = await chrome.newPage();
      return lighthouse(
        options.url,
        {
          logLevel: 'silent',
          output: 'json',
          onlyCategories: [
            'performance',
            'accessibility',
            'best-practices',
            'seo',
          ],
          formFactor: 'desktop',
          throttlingMethod: 'simulate',
          screenEmulation: {
            mobile: false,
            width: options.width ?? 1365,
            height: options.height ?? 768,
            deviceScaleFactor: 1,
            disabled: false,
          },
          maxWaitForLoad: Math.min(options.timeout ?? 30_000, 60_000),
        },
        desktopConfig,
        page,
      );
    };
    const result = await Promise.race([stopped, audit()]);
    if (!result || result.lhr.runtimeError)
      throw new Error('Audit unavailable');
    await writeFile(
      destination,
      JSON.stringify({
        schemaVersion: 1,
        status: 'completed',
        scope: 'starting-page',
        browser: 'chromium',
        preset: 'desktop',
        throttling: 'simulate',
        report: result.lhr,
      }),
      { mode: 0o600 },
    );
  } catch {
    // Keep the native capture and avoid serializing target details from thrown errors.
    await writeFile(
      destination,
      JSON.stringify({
        schemaVersion: 1,
        status: options.signal?.aborted ? 'cancelled' : 'unavailable',
        scope: 'starting-page',
      }),
      { mode: 0o600 },
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
    try {
      if (chrome) {
        const browser = chrome;
        let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            browser.close(),
            new Promise<void>(resolve => {
              cleanupTimer = setTimeout(() => {
                browser.process()?.kill('SIGKILL');
                resolve();
              }, 5_000);
            }),
          ]);
        } finally {
          if (cleanupTimer) clearTimeout(cleanupTimer);
        }
      }
    } catch {
      /* The process may already have exited. */
    }
    try {
      await proxy?.close();
    } catch {
      /* Preserve capture diagnostics. */
    }
  }
}

/** Audits the selected navigation steps after the timed browser capture finishes. */
export async function runConfiguredLighthouseAudits(
  options: LaunchOptions,
  directory: string,
): Promise<void> {
  let scenario: ScenarioManifest | undefined;
  try {
    scenario = JSON.parse(
      await readFile(path.join(directory, 'scenario.json'), 'utf8'),
    );
  } catch {
    /* A plain page load has one step. */
  }
  if (options.lighthouseMode !== 'per-step' || !scenario) {
    await runLighthouseAudit(options, directory);
    const first = scenario?.steps.find(step => step.kind === 'navigation');
    if (first)
      await writeFile(
        path.join(directory, first.artifactBase, 'lighthouse.json'),
        await readFile(path.join(directory, 'lighthouse.json')),
        { mode: 0o600 },
      );
  } else {
    let first = true;
    for (const step of scenario.steps) {
      const reports: unknown[] = [];
      const destinations = options.scriptSteps?.length
        ? (step.navigationUrls ?? [])
        : (step.navigationUrls ?? []).slice(0, 1);
      for (const url of destinations) {
        options.signal?.throwIfAborted();
        const target = path.join(directory, step.artifactBase);
        await runLighthouseAudit({ ...options, url }, target);
        reports.push(
          JSON.parse(
            await readFile(path.join(target, 'lighthouse.json'), 'utf8'),
          ),
        );
      }
      if (reports.length) {
        const report = {
          ...(reports[0] as Record<string, unknown>),
          navigationReports: reports,
        };
        await writeFile(
          path.join(directory, step.artifactBase, 'lighthouse.json'),
          JSON.stringify(report),
          { mode: 0o600 },
        );
        if (first) {
          await writeFile(
            path.join(directory, 'lighthouse.json'),
            JSON.stringify(report),
            { mode: 0o600 },
          );
          first = false;
        }
      }
    }
  }
  if (scenario) {
    for (const step of scenario.steps) {
      try {
        const bytes = await readFile(
          path.join(directory, step.artifactBase, 'lighthouse.json'),
        );
        step.artifacts ??= {};
        step.artifacts['lighthouse.json'] = {
          size: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      } catch {
        /* Non-navigating steps have no audit. */
      }
    }
    await writeFile(
      path.join(directory, 'scenario.json'),
      JSON.stringify(scenario),
      { mode: 0o600 },
    );
  }
}
