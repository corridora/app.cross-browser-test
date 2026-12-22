export const TELESCOPE_MAX_RUN_COUNT = 10;
export const TELESCOPE_MAX_SCRIPT_STEPS = 10;
export const TELESCOPE_MAX_STEP_VALUE_LENGTH = 512;
export const TELESCOPE_MAX_VIEWPORT_DIMENSION = 8192;
export const TELESCOPE_MAX_CPU_THROTTLE = 100;

const CPU_THROTTLE_BROWSERS: ReadonlySet<string> = new Set([
  "chromium",
  "chrome",
  "chrome-beta",
  "canary",
  "edge",
]);

export interface TelescopeCaptureSettings {
  width?: number;
  height?: number;
  cpuThrottle?: number;
}

export function supportsTelescopeCpuThrottle(browser: unknown): boolean {
  return typeof browser === "string" && CPU_THROTTLE_BROWSERS.has(browser);
}

function viewportDimension(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= TELESCOPE_MAX_VIEWPORT_DIMENSION
  );
}

export function parseTelescopeCaptureSettings(
  input: Record<string, unknown>,
  browser: unknown,
): TelescopeCaptureSettings | null {
  const { width, height, cpuThrottle } = input;
  const settings: TelescopeCaptureSettings = {};
  if (width !== undefined || height !== undefined) {
    if (width !== undefined && !viewportDimension(width)) return null;
    if (height !== undefined && !viewportDimension(height)) return null;
    if (width !== undefined) settings.width = width;
    if (height !== undefined) settings.height = height;
  }
  if (cpuThrottle !== undefined) {
    if (
      typeof cpuThrottle !== "number" ||
      !Number.isFinite(cpuThrottle) ||
      cpuThrottle < 1 ||
      cpuThrottle > TELESCOPE_MAX_CPU_THROTTLE
    )
      return null;
    if (cpuThrottle > 1) {
      if (browser !== undefined && !supportsTelescopeCpuThrottle(browser)) return null;
      settings.cpuThrottle = cpuThrottle;
    }
  }
  return settings;
}

export type TelescopeScriptStep =
  | { type: "navigate"; url: string }
  | { type: "click" | "wait" | "assert-visible"; selector: string }
  | { type: "fill" | "select" | "assert-text"; selector: string; value: string }
  | { type: "check"; selector: string; checked: boolean };

export interface TelescopeViewOptions {
  captureOptions?: { loginRequest?: unknown; lighthouseMode?: "first-step" | "per-step" };
  lighthouseMode?: "first-step" | "per-step";
  loginRequest?: unknown;
  lighthouse?: boolean;
  runCount?: number;
  repeatView?: boolean;
  scriptSteps?: readonly TelescopeScriptStep[];
}

/** The plan reserves the complete configured work before it queues any runs. */
export function telescopeRunCharge(options: TelescopeViewOptions) {
  const tests = options.runCount ?? 1;
  const repeatViews = options.repeatView ? tests : 0;
  const navigationsPerView =
    options.scriptSteps?.filter((step) => step.type === "navigate").length ?? 0;
  const navigations = (tests + repeatViews) * navigationsPerView;
  const authentications = options.loginRequest || options.captureOptions?.loginRequest ? tests : 0;
  const mode = options.lighthouseMode ?? options.captureOptions?.lighthouseMode ?? "first-step";
  const audits = options.lighthouse
    ? mode === "per-step"
      ? tests + repeatViews + navigations
      : tests
    : 0;
  return {
    tests,
    repeatViews,
    navigations,
    ...(authentications ? { authentications } : {}),
    ...(audits ? { audits } : {}),
    total: tests + repeatViews + navigations + audits + authentications,
  };
}

function stepText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= TELESCOPE_MAX_STEP_VALUE_LENGTH &&
    // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted text.
    !/[\u0000-\u001f\u007f]/u.test(value) &&
    value.trim().length > 0
  );
}

function navigationUrl(value: string): boolean {
  if (/[\s\\]/u.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  if (/^%(?:URL|ORIGIN|[A-Za-z][A-Za-z0-9_]*)%(?:[/?#]|$)/.test(value)) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Restrict hosted journeys to explicit actions that can be counted before admission. */
export function parseTelescopeScriptSteps(
  value: unknown,
  normalizeNavigation?: (url: string) => string | null,
): TelescopeScriptStep[] | null {
  if (!Array.isArray(value) || value.length > TELESCOPE_MAX_SCRIPT_STEPS) return null;
  const steps: TelescopeScriptStep[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).some(key => !["type", "url", "selector", "value", "checked"].includes(key)))
      return null;
    const { type, url, selector, value: argument, checked } = item as Record<string, unknown>;
    const keys = Object.keys(item).length;
    if (type === "navigate") {
      if (keys !== 2 || !stepText(url) || !navigationUrl(url)) return null;
      const destination = normalizeNavigation ? normalizeNavigation(url) : url;
      if (!stepText(destination) || !navigationUrl(destination)) return null;
      steps.push({ type, url: destination });
    } else if (type === "click" || type === "wait" || type === "assert-visible") {
      if (keys !== 2 || !stepText(selector) || selector.includes(">>")) return null;
      steps.push({ type, selector: selector.trim() });
    } else if (type === "fill" || type === "select" || type === "assert-text") {
      if (keys !== 3 || !stepText(selector) || selector.includes(">>") || typeof argument !== "string" || argument.length > TELESCOPE_MAX_STEP_VALUE_LENGTH || [...argument].some(character => character < " " || character === "\x7f")) return null;
      steps.push({ type, selector: selector.trim(), value: argument });
    } else if (type === "check") {
      if (keys !== 3 || !stepText(selector) || selector.includes(">>") || typeof checked !== "boolean") return null;
      steps.push({ type, selector: selector.trim(), checked });
    } else {
      return null;
    }
  }
  return steps;
}

export function formatTelescopeScriptText(
  steps: readonly { type: TelescopeScriptStep["type"]; value: string; argument?: string }[],
): string {
  return steps.map(({ type, value, argument = "" }) =>
    ["fill", "select", "assert-text", "check"].includes(type)
      ? `${type} ${JSON.stringify([value.trim(), type === "check" ? argument === "true" : argument])}`
      : `${type} ${value.trim()}`.trimEnd()).join("\n");
}

/** Compile the textarea's line commands to the same steps used by the guided editor. */
export function parseTelescopeScriptText(
  text: string,
): { steps: TelescopeScriptStep[]; error?: never } | { steps: null; error: string } {
  const steps: TelescopeScriptStep[] = [];
  for (const [index, rawLine] of text.split(/\r\n?|\n/u).entries()) {
    const line = rawLine.trim();
    if (!line) continue;
    if (steps.length >= TELESCOPE_MAX_SCRIPT_STEPS) {
      return { steps: null, error: `Use up to ${TELESCOPE_MAX_SCRIPT_STEPS} scripted steps.` };
    }
    const match = /^(navigate|click|wait|fill|select|check|assert-visible|assert-text)(?:[ \t]+(.+))?$/u.exec(line);
    const lineNumber = index + 1;
    if (!match)
      return { steps: null, error: `Line ${lineNumber} must start with navigate, click, or wait, or a supported form/assertion action.` };
    const [, type, value = ""] = match;
    if (!["fill", "select", "check", "assert-text"].includes(type) && value.length > TELESCOPE_MAX_STEP_VALUE_LENGTH) {
      return {
        steps: null,
        error: `Use up to ${TELESCOPE_MAX_STEP_VALUE_LENGTH} characters for the value on line ${lineNumber}.`,
      };
    }
    let input: unknown = type === "navigate" ? { type, url: value } : { type, selector: value };
    if (["fill", "select", "check", "assert-text"].includes(type)) {
      try {
        const args: unknown = JSON.parse(value);
        if (!Array.isArray(args) || args.length !== 2) throw new Error();
        input = { type, selector: args[0], ...(type === "check" ? { checked: args[1] } : { value: args[1] }) };
      } catch {
        return { steps: null, error: `Use ${type} ["CSS selector", ${type === "check" ? 'true or false' : '"value"'}] on line ${lineNumber}.` };
      }
    }
    const parsed = parseTelescopeScriptSteps([input]);
    if (!parsed) {
      return {
        steps: null,
        error:
          type === "navigate"
            ? `Enter an HTTP(S) URL or a path starting with a single slash on line ${lineNumber}.`
            : `Enter a valid CSS selector on line ${lineNumber}; action values allow up to 512 characters.`,
      };
    }
    steps.push(parsed[0]);
  }
  return { steps };
}

/** Additional committed navigations beyond the explicit navigation reserved for an action. */
export function telescopeObservedNavigationCharge(
  kind: "navigation" | "interaction",
  navigationCount: number,
  lighthousePerStep = false,
): number {
  if (!Number.isSafeInteger(navigationCount) || navigationCount < 0 || navigationCount > 100)
    throw new Error("Invalid observed navigation count");
  return (
    Math.max(0, navigationCount - (kind === "navigation" ? 1 : 0)) * (lighthousePerStep ? 2 : 1)
  );
}
