import { createHash, randomUUID } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { performance as runnerClock } from 'node:perf_hooks';
import path from 'node:path';
import type { CDPSession, Frame, Page } from 'playwright';
import { redactSensitiveHeaderValues } from './capturePrivacy.js';
import { applyManagedNetwork } from './managedNetwork.js';
import type {
  CustomMetricCapabilities,
  CustomMetricResult,
  LaunchOptions,
  TelescopeCustomMetric,
} from './types.js';

const DEADLINE = 2000;
const MAX_OUTPUT = 16_384;
const CLEANUP_DEADLINE = 1000;

/** The current collector has no authorized captured-data adapters for WPT objects. */
export function customMetricCapabilities(): CustomMetricCapabilities {
  const unavailable = () => ({
    status: 'unsupported' as const,
    source: null,
    reason: 'not-collected' as const,
  });
  return {
    profile: 'page-context-v1',
    dataObjects: {
      requests: unavailable(),
      bodies: unavailable(),
      accessibility: unavailable(),
      cookies: unavailable(),
      dns: unavailable(),
    },
  };
}

async function within<T>(
  operation: Promise<T>,
  limit = CLEANUP_DEADLINE,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Collector operation timed out')),
          limit,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function cleanupWithin(operation: Promise<unknown>): Promise<boolean> {
  try {
    await within(operation);
    return true;
  } catch {
    return false;
  }
}

/** Recheck browser-produced JSON and its redacted representation in the parent process. */
function retainedOutcome(
  outcome: unknown,
  definition: TelescopeCustomMetric,
  options: LaunchOptions,
): Partial<CustomMetricResult> {
  if (!outcome || typeof outcome !== 'object')
    return { status: 'error', reason: 'invalid-evaluation-result' };
  const result = outcome as Record<string, unknown>;
  if (result.status === 'null') return { status: 'null', value: null };
  if (result.status !== 'success') {
    const reasons = [
      'undefined-value',
      'invalid-property-path',
      'non-finite-value',
      'type-mismatch',
      'invalid-json-value',
      'output-limit',
      'evaluation-failed',
    ];
    return ['error', 'unavailable'].includes(String(result.status)) &&
      reasons.includes(String(result.reason))
      ? {
          status: result.status as 'error' | 'unavailable',
          reason: String(result.reason),
        }
      : { status: 'error', reason: 'invalid-evaluation-result' };
  }
  if (
    typeof result.json !== 'string' ||
    Buffer.byteLength(result.json) > MAX_OUTPUT
  )
    return { status: 'error', reason: 'output-limit' };
  try {
    const value: unknown = JSON.parse(result.json);
    if (value === null) return { status: 'null', value: null };
    if (definition.type !== 'json' && typeof value !== definition.type)
      return { status: 'error', reason: 'type-mismatch' };
    // JSON.parse accepts overflowing numeric literals; JSON serialization must not silently coerce them to null.
    JSON.stringify(value, (_key, item: unknown) => {
      if (typeof item === 'number' && !Number.isFinite(item))
        throw new Error('non-finite');
      return item;
    });
    const secrets = Object.values(options.parameters ?? {}).filter(
      parameter => parameter.secret && parameter.type !== 'string',
    );
    const maskTypedSecrets = (item: unknown): unknown => {
      if (secrets.some(parameter => parameter.value === item))
        return '[redacted]';
      if (Array.isArray(item)) return item.map(maskTypedSecrets);
      if (item && typeof item === 'object')
        return Object.fromEntries(
          Object.entries(item).map(([key, nested]) => [
            key,
            maskTypedSecrets(nested),
          ]),
        );
      return item;
    };
    const redacted = redactSensitiveHeaderValues(
      maskTypedSecrets(value),
      options,
    );
    if (Buffer.byteLength(JSON.stringify(redacted)) > MAX_OUTPUT)
      return { status: 'error', reason: 'output-limit' };
    // Redaction may turn a secret scalar into a mask, so it must still satisfy the declared type.
    if (definition.type !== 'json' && typeof redacted !== definition.type)
      return { status: 'unavailable', reason: 'redacted-value' };
    return { status: 'success', value: redacted };
  } catch {
    return { status: 'error', reason: 'invalid-json-value' };
  }
}

/** Collects bounded browser-only values after native evidence has been frozen. */
export async function collectCustomMetrics(
  page: Page,
  options: LaunchOptions,
  directory: string,
  scope: 'step' | 'view',
  step?: string,
  viewEnd = false,
): Promise<void> {
  const definitions =
    options.customMetrics?.filter(
      metric => metric.scope === scope || (viewEnd && metric.scope === 'view'),
    ) ?? [];
  if (!definitions.length) return;
  const results: CustomMetricResult[] = definitions.map(definition => ({
    id: definition.id,
    name: definition.name,
    revision: definition.revision,
    type: definition.type,
    unit: definition.unit,
    scope: definition.scope,
    step,
    kind: definition.kind,
    sourceHash: customMetricFingerprint(definition),
    status: 'unavailable',
    reason: 'not-collected',
  }));
  const started = runnerClock.now();
  const startedAt = new Date().toISOString();
  const run = options.managedContext?.run ?? 1;
  const view =
    options.repeatView && Number(step) > 1 + (options.scriptSteps?.length ?? 0)
      ? 'repeat'
      : 'first';
  const file = path.join(directory, 'custom-metrics.json');
  let restoration: 'not-needed' | 'pending' | 'restored' | 'failed' =
    'not-needed';
  let cleanupStatus: 'complete' | 'partial' = 'complete';
  const persist = (): void => {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(
        temporary,
        JSON.stringify({
          version: 1,
          collector: 'browser-custom-metrics-v2',
          source: 'cbt',
          scope,
          step,
          run,
          view,
          startedAt,
          phase: 'after-native-capture',
          // Preserve the legacy capability flags for existing artifact consumers.
          dataObjects: {
            requests: false,
            bodies: false,
            accessibility: false,
            cookies: false,
            dns: false,
          },
          capabilities: customMetricCapabilities(),
          overhead: {
            source: 'runner-monotonic-wall-clock',
            durationMs: runnerClock.now() - started,
            definitionLimitMs: DEADLINE,
            outputLimitBytes: MAX_OUTPUT,
            perturbation: 'not-subtracted',
            restoration,
            cleanupStatus,
          },
          results,
        }),
        { flag: 'wx', mode: 0o600 },
      );
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  };
  let halted: Partial<CustomMetricResult> | undefined;
  const interruptedState = (): Partial<CustomMetricResult> | undefined =>
    halted;
  let interrupt: ((outcome: Partial<CustomMetricResult>) => void) | undefined;
  const halt = (outcome: Partial<CustomMetricResult>) => {
    halted ??= outcome;
    interrupt?.(halted);
  };
  const onAbort = () =>
    halt({ status: 'cancelled', reason: 'capture-cancelled' });
  const onClose = () => halt({ status: 'unavailable', reason: 'page-closed' });
  const onCrash = () => halt({ status: 'unavailable', reason: 'page-crashed' });
  const onNavigation = (frame: Frame) => {
    if (frame === page.mainFrame())
      halt({ status: 'error', reason: 'document-changed' });
  };
  options.signal?.addEventListener('abort', onAbort, { once: true });
  page.on('close', onClose);
  page.on('crash', onCrash);
  page.on('framenavigated', onNavigation);
  let offline = false;
  try {
    persist();
    if (options.signal?.aborted) onAbort();
    if (page.isClosed()) onClose();
    if (!halted) {
      // Preserve a warm HTTP cache and keep the existing managed egress policy.
      // A failed offline transition must never allow user definitions to run online.
      try {
        restoration = 'pending';
        await within(page.context().setOffline(true));
        offline = true;
      } catch {
        halt({ status: 'unavailable', reason: 'offline-unavailable' });
      }
    }
    for (const [index, definition] of definitions.entries()) {
      const entry = results[index];
      if (halted) {
        Object.assign(entry, {
          ...halted,
          status: halted.status === 'cancelled' ? 'cancelled' : 'unavailable',
        });
        persist();
        continue;
      }
      entry.status = 'running';
      delete entry.reason;
      persist();
      const definitionStarted = runnerClock.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let session: CDPSession | undefined;
      let pendingSession: Promise<void> | undefined;
      let finished = false;
      try {
        const interruption = new Promise<Partial<CustomMetricResult>>(
          resolve => {
            interrupt = resolve;
          },
        );
        timer = setTimeout(
          () => halt({ status: 'timeout', reason: 'deadline-exceeded' }),
          DEADLINE,
        );
        const evaluationWork = (async () => {
          pendingSession = page
            .context()
            .newCDPSession(page)
            .then(value => {
              if (finished) {
                void value.detach().catch(() => undefined);
                return;
              }
              session = value;
            })
            .catch(() => undefined);
          // Attaching the diagnostic session is covered by the same parent deadline.
          await pendingSession;
          if (halted) return halted;
          const data = {
            definition,
            parameters: Object.fromEntries(
              Object.entries(options.parameters ?? {}).map(([key, param]) => [
                key,
                param.value,
              ]),
            ),
            maximum: MAX_OUTPUT,
          };
          const evaluation = page.evaluate(
            async ({ definition: metric, parameters, maximum }) => {
              let value: unknown;
              const original = console.log;
              try {
                if (metric.kind === 'user-timing') {
                  const timing = performance
                    .getEntriesByName(metric.source)
                    .at(-1);
                  value = timing
                    ? timing.entryType === 'measure'
                      ? timing.duration
                      : timing.startTime
                    : undefined;
                } else if (metric.kind === 'page-value') {
                  if (
                    !/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(
                      metric.source,
                    )
                  )
                    return { status: 'error', reason: 'invalid-property-path' };
                  let current: unknown = window;
                  for (const key of metric.source.split('.')) {
                    if (['__proto__', 'prototype', 'constructor'].includes(key))
                      return {
                        status: 'error',
                        reason: 'invalid-property-path',
                      };
                    current =
                      current &&
                      (typeof current === 'object' ||
                        typeof current === 'function')
                        ? (current as Record<string, unknown>)[key]
                        : undefined;
                  }
                  value = current;
                } else {
                  // Function compilation happens exclusively in the tested page, never in Node.
                  console.log = () => undefined;
                  const evaluate = new Function(
                    'parameters',
                    '$WPT_REQUESTS',
                    '$WPT_BODIES',
                    '$WPT_ACCESSIBILITY_TREE',
                    '$WPT_COOKIES',
                    '$WPT_DNS',
                    '"use strict";\n' + metric.source,
                  ) as (parameters: Record<string, unknown>) => unknown;
                  value = await evaluate(parameters);
                }
                if (value === undefined)
                  return { status: 'unavailable', reason: 'undefined-value' };
                if (value === null) return { status: 'null', value: null };
                if (typeof value === 'number' && !Number.isFinite(value))
                  return { status: 'error', reason: 'non-finite-value' };
                if (metric.type !== 'json' && typeof value !== metric.type)
                  return { status: 'error', reason: 'type-mismatch' };
                let json: string | undefined;
                try {
                  json = JSON.stringify(value, (_key, item: unknown) => {
                    if (typeof item === 'number' && !Number.isFinite(item))
                      throw new Error('non-finite');
                    return item;
                  });
                } catch {
                  return { status: 'error', reason: 'invalid-json-value' };
                }
                if (
                  json === undefined ||
                  new TextEncoder().encode(json).length > maximum
                )
                  return { status: 'error', reason: 'output-limit' };
                return { status: 'success', json };
              } catch {
                return { status: 'error', reason: 'evaluation-failed' };
              } finally {
                console.log = original;
              }
            },
            data,
          );

          return retainedOutcome(await evaluation, definition, options);
        })();
        const outcome = await Promise.race([evaluationWork, interruption]);
        Object.assign(entry, halted ?? outcome);
      } catch (error) {
        if (/crash/i.test(String(error))) onCrash();
        else if (
          page.isClosed() ||
          /Target page, context or browser has been closed|Target closed|Page has been closed/i.test(
            String(error),
          )
        )
          onClose();
        if (
          /Execution context was destroyed|Cannot find context|most likely because of a navigation/i.test(
            String(error),
          )
        )
          halt({ status: 'error', reason: 'document-changed' });
        Object.assign(
          entry,
          halted ?? { status: 'error', reason: 'page-unavailable' },
        );
      } finally {
        finished = true;
        interrupt = undefined;
        if (timer) clearTimeout(timer);
        const interrupted = interruptedState();
        if (
          interrupted &&
          (['timeout', 'cancelled'].includes(String(interrupted.status)) ||
            interrupted.reason === 'page-crashed')
        ) {
          // Termination alone cannot dispose an unresolved promise or delayed callbacks.
          // Close the page as well so timed-out code cannot resume in a later metric/step.
          if (session && interrupted.reason !== 'page-crashed')
            await cleanupWithin(session.send('Runtime.terminateExecution'));
          const closed = await cleanupWithin(
            page.close({ runBeforeUnload: false }),
          );
          if (!closed && !(await cleanupWithin(page.context().close())))
            cleanupStatus = 'partial';
        }
        if (session && !(await cleanupWithin(session.detach())))
          cleanupStatus = 'partial';
        entry.durationMs = Math.max(0, runnerClock.now() - definitionStarted);
        persist();
      }
    }
  } finally {
    interrupt = undefined;
    options.signal?.removeEventListener('abort', onAbort);
    page.off('close', onClose);
    page.off('crash', onCrash);
    page.off('framenavigated', onNavigation);
    if (offline || restoration === 'pending') {
      try {
        await within(page.context().setOffline(false));
        if (!page.isClosed()) await within(applyManagedNetwork(page, options));
        restoration = 'restored';
      } catch {
        restoration = 'failed';
      }
    }
    persist();
  }
  if (restoration === 'failed' && !page.isClosed())
    throw new Error('Custom metric network restoration failed');
}

/** A definition fingerprint can be compared without publishing executable source. */
export function customMetricFingerprint(metric: TelescopeCustomMetric): string {
  return createHash('sha256').update(JSON.stringify(metric)).digest('hex');
}
