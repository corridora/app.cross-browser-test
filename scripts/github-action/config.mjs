import path from "node:path";

export const INGEST_URL = "https://ingest.corridora.ai/v1/cbt/captures";
export const BROWSERS = {
  chrome: { browser: "chrome", install: "chrome" },
  "chrome-beta": { browser: "chrome-beta", install: "chrome-beta" },
  chromium: { browser: "chromium", install: "chromium" },
  edge: { browser: "edge", install: "msedge" },
  firefox: { browser: "firefox", install: "firefox" },
  webkit: { browser: "safari", install: "webkit" },
  safari: { browser: "safari", install: "webkit" },
};
export function browsers(value = "chrome") {
  const selected = [
    ...new Set(
      value
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((name) => {
          if (!Object.hasOwn(BROWSERS, name))
            throw new Error(`Unsupported browser: ${name}`);
          return BROWSERS[name].browser;
        }),
    ),
  ];
  if (!selected.length) throw new Error("Select at least one browser.");
  return selected;
}
export function browserInstallArguments(selected) {
  return [
    "install",
    "--with-deps",
    "--force",
    ...selected.map((name) => BROWSERS[name].install),
  ];
}
function integer(value, fallback, min, max, label) {
  const number = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error(`Invalid ${label}.`);
  return number;
}
function boolean(value, fallback, label) {
  if (value === undefined || value === "") return fallback;
  if (value !== "true" && value !== "false")
    throw new Error(`${label} must be true or false.`);
  return value === "true";
}
export function settings(env = process.env) {
  const workspace = path.resolve(env.GITHUB_WORKSPACE ?? process.cwd());
  const directory = path.resolve(workspace, env.CBT_WORKING_DIRECTORY ?? ".");
  if (
    directory !== workspace &&
    !directory.startsWith(`${workspace}${path.sep}`)
  )
    throw new Error(
      "Working directory must be inside the checked-out repository.",
    );
  const url = new URL(env.CBT_URL ?? "http://127.0.0.1:3000");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Use an HTTP(S) test URL without credentials.");
  const selected = browsers(env.CBT_BROWSERS);
  const traceContext = boolean(env.CBT_TRACE_CONTEXT, false, "trace-context");
  if (
    traceContext &&
    selected.some((browser) => browser === "firefox" || browser === "safari")
  )
    throw new Error("W3C Trace Context requires a Chromium-based browser.");
  return {
    workspace,
    directory,
    url: url.href,
    browsers: selected,
    install: env.CBT_INSTALL_COMMAND ?? "npm ci",
    build: env.CBT_BUILD_COMMAND ?? "npm run build --if-present",
    start: env.CBT_START_COMMAND ?? "npm start",
    startServer: boolean(env.CBT_START_SERVER, true, "start-server"),
    waitTimeout:
      integer(env.CBT_WAIT_TIMEOUT, 120, 1, 600, "wait-timeout") * 1000,
    timeout: integer(
      env.CBT_TEST_TIMEOUT,
      30_000,
      1000,
      120_000,
      "test-timeout",
    ),
    frameRate: integer(env.CBT_FRAME_RATE, 1, 1, 10, "frame-rate"),
    traceContext,
    browserTimings: boolean(env.CBT_BROWSER_TIMINGS, false, "browser-timings"),
    securityChecks: boolean(env.CBT_SECURITY_CHECKS, false, "security-checks"),
    includePlaywrightReport: boolean(
      env.CBT_INCLUDE_PLAYWRIGHT_REPORT,
      false,
      "include-playwright-report",
    ),
  };
}
export function endpoint(value = INGEST_URL, allowLoopback = false) {
  const url = new URL(value);
  if (
    (url.protocol !== "https:" &&
      !(
        allowLoopback &&
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      )) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw new Error(
      "The ingest endpoint must use HTTPS without credentials, a query or a fragment.",
    );
  return url.href;
}
export const escapeCommand = (value) =>
  String(value)
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
