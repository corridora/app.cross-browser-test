import { z } from 'zod';
import type { CDPSession, Page } from 'playwright';

import { submitLoginRequest } from './loginRequest.js';
import { DEFAULT_OPTIONS } from './defaultOptions.js';
import { expandTelescopeVariables } from './managedOptions.js';
import { getPackageVersion } from './packageVersion.js';

import type {
  DeclarativeScriptStep,
  LaunchOptions,
  ScriptStep,
  TestScript,
} from './types.js';

const text = z
  .string()
  .min(1)
  .max(512)
  .refine(
    value =>
      Boolean(value.trim()) &&
      [...value].every(character => character > '\x1f' && character !== '\x7f'),
  );
const selector = text.refine(
  value => !value.includes('>>'),
  'Each interaction requires a single CSS selector',
);
const url = text.refine(value => {
  if (
    /^%(?:URL|ORIGIN|[A-Za-z][A-Za-z0-9_]*)%(?:[/?#]|$)/.test(value) ||
    (value.startsWith('/') && !value.startsWith('//'))
  )
    return true;
  try {
    const parsed = new URL(value);
    return (
      ['http:', 'https:'].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}, 'Script navigation requires an HTTP or HTTPS URL without credentials');

export const DeclarativeScriptStepsSchema: z.ZodType<DeclarativeScriptStep[]> =
  z
    .array(
      z.discriminatedUnion('type', [
        z.strictObject({ type: z.literal('navigate'), url }),
        z.strictObject({ type: z.literal('click'), selector }),
        z.strictObject({ type: z.literal('wait'), selector }),
        z.strictObject({ type: z.literal('assert-visible'), selector }),
        ...(['fill', 'select', 'assert-text'] as const).map(type =>
          z.strictObject({
            type: z.literal(type),
            selector,
            value: z
              .string()
              .max(512)
              .refine(value =>
                [...value].every(
                  character => character >= ' ' && character !== '\x7f',
                ),
              ),
          }),
        ),
        z.strictObject({
          type: z.literal('check'),
          selector,
          checked: z.boolean(),
        }),
      ]),
    )
    .max(10);

/** Determines whether a job needs the measured scenario execution path. */
export function hasManagedScenario(
  options: Pick<LaunchOptions, 'repeatView' | 'scriptSteps' | 'loginRequest'>,
): boolean {
  return Boolean(
    options.repeatView ||
    options.scriptSteps?.length ||
    options.loginRequest?.capture,
  );
}

/** Bounds the action budget for all views, including step snapshots. */
export function managedScenarioTimeout(
  options: Pick<
    LaunchOptions,
    'timeout' | 'scriptTimeout' | 'repeatView' | 'scriptSteps' | 'loginRequest'
  >,
): number {
  const timeout = options.timeout ?? DEFAULT_OPTIONS.timeout;
  const views = options.repeatView ? 2 : 1;
  const steps =
    (options.loginRequest?.capture ? 1 : 0) +
    views * (1 + (options.scriptSteps?.length ?? 0));
  return Math.min(
    600_000,
    options.scriptTimeout ?? Infinity,
    steps * (timeout + 5_000) + (options.repeatView ? timeout : 0),
  );
}

/** Compiles validated browser actions into the existing measured script runner. */
export function managedScenario(options: LaunchOptions): TestScript {
  const actions = DeclarativeScriptStepsSchema.parse(options.scriptSteps ?? []);
  const context = {
    url: options.url,
    testId: options.managedContext?.testId ?? 'local',
    run: options.managedContext?.run ?? 1,
    cached: false,
    version: getPackageVersion(),
  };
  const expand = (value: string): string => {
    const expanded = expandTelescopeVariables(
      value,
      options.parameters,
      context,
    );
    if (
      expanded.length > 4096 ||
      [...expanded].some(character => character < ' ' || character === '\x7f')
    )
      throw new Error('Expanded script value exceeds its limits');
    return expanded;
  };
  const userAgentSessions = new WeakMap<Page, CDPSession>();
  const steps: ScriptStep[] = [
    {
      name: 'Open website',
      kind: 'navigation',
      run: async ({ page, url: target }) => {
        await page.goto(target, { waitUntil: 'networkidle' });
      },
    },
  ];
  for (const [index, action] of actions.entries()) {
    const stepNumber = index + 1;
    if (action.type === 'navigate') {
      steps.push({
        name: `Navigate (${stepNumber})`,
        kind: 'navigation',
        run: async ({ page }) => {
          const destination = new URL(expand(action.url), options.url);
          if (
            !['https:', 'http:'].includes(destination.protocol) ||
            destination.username ||
            destination.password
          )
            throw new Error('Invalid expanded navigation URL');
          await page.goto(destination.href, { waitUntil: 'networkidle' });
        },
      });
      continue;
    }
    steps.push({
      name: `${{ click: 'Click', wait: 'Wait', fill: 'Fill', select: 'Select', check: 'Set checkbox', 'assert-visible': 'Assert visible', 'assert-text': 'Assert text' }[action.type]} (${stepNumber})`,
      kind: 'interaction',
      run: async ({ page }) => {
        const value = expand(action.selector);
        if (value.includes('>>'))
          throw new Error(
            'Expanded interaction requires a single CSS selector',
          );
        const locator = page.locator(`css=${value}`);
        if (action.type === 'click') await locator.click();
        else if (action.type === 'fill')
          await locator.fill(expand(action.value));
        else if (action.type === 'select')
          await locator.selectOption({ value: expand(action.value) });
        else if (action.type === 'check')
          await locator.setChecked(action.checked);
        else if (action.type === 'assert-text') {
          const expected = expand(action.value);
          const deadline =
            performance.now() + (options.timeout ?? DEFAULT_OPTIONS.timeout);
          while (true) {
            try {
              await locator.waitFor({
                state: 'visible',
                timeout: Math.max(1, deadline - performance.now()),
              });
              if (
                (await locator.innerText({
                  timeout: Math.max(1, deadline - performance.now()),
                })) === expected
              )
                break;
            } catch {
              /* Retry until the bounded assertion deadline; do not retain expected or actual text. */
            }
            if (performance.now() >= deadline)
              throw new Error(`Text assertion failed at step ${stepNumber}`);
            await page.waitForTimeout(50);
          }
        } else await locator.waitFor({ state: 'visible' });
      },
    });
  }
  return {
    name: options.repeatView ? 'First and repeat views' : 'Scripted journey',
    steps: [
      ...(options.loginRequest?.capture
        ? [
            {
              name: 'Authentication',
              kind: 'navigation' as const,
              run: async ({ page }: { page: Page }) => {
                await submitLoginRequest(page, options.loginRequest!, true);
              },
            },
          ]
        : []),
      ...(options.repeatView
        ? ['First view', 'Repeat view'].flatMap(view =>
            steps.map((step, index) => ({
              ...step,
              cache: view === "Repeat view" ? "warm" as const : "cold" as const,
              name: `${view} · ${step.name}`,
              run: async (input: Parameters<ScriptStep['run']>[0]) => {
                if (index === 0 && options.agentExtra) {
                  const first = expandTelescopeVariables(
                    options.agentExtra.trim(),
                    undefined,
                    context,
                    true,
                  );
                  const suffix = expandTelescopeVariables(
                    options.agentExtra.trim(),
                    undefined,
                    { ...context, cached: view === 'Repeat view' },
                    true,
                  );
                  const current = await input.page.evaluate(
                    () => navigator.userAgent,
                  );
                  const base = current.endsWith(` ${first}`)
                    ? current.slice(0, -first.length - 1)
                    : current;
                  const userAgent = `${base} ${suffix}`;
                  await input.page.context().setExtraHTTPHeaders({
                    ...options.headers,
                    'User-Agent': userAgent,
                  });
                  try {
                    let session = userAgentSessions.get(input.page);
                    if (!session) {
                      session = await input.page
                        .context()
                        .newCDPSession(input.page);
                      userAgentSessions.set(input.page, session);
                    }
                    // Chromium's context UA override takes precedence over extra headers.
                    // Keep this target session alive until context closure so both the
                    // request header and navigator report the correct view.
                    await session.send('Emulation.setUserAgentOverride', {
                      userAgent,
                    });
                  } catch {
                    /* Other engines apply the context request header. */
                  }
                }
                await step.run(input);
              },
            })),
          )
        : steps.map(step=>({...step,cache:"cold" as const}))),
    ],
  };
}
