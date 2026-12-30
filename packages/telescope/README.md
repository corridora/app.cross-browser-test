# Corridora Cross Browser Test — Agent and CLI

`@corridora/cross-browser-test.agent` is the browser performance testing agent,
CLI, and Node.js library distributed by Corridora for Cross Browser Test (CBT).
It is based on [Telescope by Cloudflare](https://github.com/cloudflare/telescope),
which uses Playwright to run browser tests. Corridora maintains this fork and its
changes; the original Telescope packages and repository remain the work of
Cloudflare and the upstream contributors. Their attribution is preserved in
[NOTICE](NOTICE) and [LICENSE](LICENSE).

The executable remains `telescope`. The `Telescope` class, `TELESCOPE_*`
environment variables, and `x-telescope-id` header retain their existing names
for compatibility.

## What it collects

When you run the agent, it will load the page in the browser you chose and apply any special parameters you have provided. By default, it will store results for the test in a `/results` directory. Each test gets its own folder with the date prefixed, followed by a unique ID.

The agent uses `x-telescope-id` to match individual requests with HAR timings.
Repeat-view tests use native browser timing instead so the HTTP cache stays warm.

Inside the test folder, the following files are added:

- `console.json` - Console output from the page to look for warnings, JS errors, etc
- a video file showing the page load progression
- `metrics.json` - A collection of timing metrics collected from the browser during page load
- `pageload.har` - A har file of the page load
- `resources.json` - The resource timing API data for the page
- `screenshot.png` - A screenshot of the final page load
- `/filmstrip` - A collection of screenshots during the page load that could be used for a filmstrip

## W3C Trace Context

Enable **W3C Trace Context** under **Advanced settings → General → Capture**,
pass `--traceContext` to the CLI or set `traceContext: true` in the Node API.
The GitHub Action accepts `trace-context: true`. The option is off by default.

When enabled, Chromium-based browsers send [W3C Trace Context](https://www.w3.org/TR/trace-context/)
to the tested origin (same scheme, host and port). Each test gets a fresh trace ID,
shared across steps and repeat views. Each eligible request gets its own parent
ID in `traceparent`, with the sampled flag set, and `tracestate: corridora=cbt`.
The application must accept the headers and export spans to see server timings.

The agent checks each redirect separately. It skips other origins, preflight
requests, the login endpoint, requests delayed with `fulfill`, and tests that
override the target host. Supplying either trace header disables generation for
that context. Explicit test headers follow the usual browser-wide custom header
rules and may reach third parties. Firefox and WebKit support explicit headers
only because the runner cannot limit their header overrides to one redirect hop.

If the generated `traceparent` survives HAR filtering, `result.json` records
its `traceId` for private managed and CI reports. Mark `traceparent` and
`tracestate` as sensitive to omit both headers and the trace association from
retained results. Public reports exclude the association and request headers.

## Optional Playwright trace report

`--includePlaywrightReport` (or `includePlaywrightReport: true` in the Node API)
captures a native `playwright-trace.zip`; it defaults to false. Capture starts
before navigation and stops before closing the context, including available
failure diagnostics and the full scripted/repeat-view session. The ZIP is listed
in the verified result manifest and travels through normal local/managed capture
delivery. Open a downloaded trace with `npx playwright show-trace playwright-trace.zip`.
CBT results also provide the bundled Trace Viewer under Insights → Playwright report.

Trace network payloads obey `captureRequestBodies` and `captureResponseBodies`;
marked headers, excluded login values, secret parameter strings and private
context settings are filtered before retention. Screenshots and DOM snapshots
remain part of the opted-in trace. When response bodies are omitted, some
snapshot styles/images are unavailable. The raw temporary trace is deleted after
filtering. Sources are not collected. This adds runtime/storage overhead and is
an opt-in diagnostic artifact, restricted by hosted result access rules.
Managed options protocol 11 adds W3C Trace Context.
Playwright trace support was introduced in version 5.

## Capture privacy

Request and response bodies are not retained by default. Enable each direction
separately with `--captureRequestBodies` and `--captureResponseBodies` (or the
same boolean options in the Node API). Body sizes, MIME types, status and timing
measurements remain available when payloads are omitted.

Mark custom headers with `--sensitiveHeaders Authorization,X-Api-Key` or
`sensitiveHeaders: ['Authorization', 'X-Api-Key']`. The browser sends their
original values, but saved configuration, HAR files, per-step captures and ZIP
exports exclude those header records. Header names match without regard to case;
marking `Cookie` or `Set-Cookie` also removes the matching HAR cookie records.
Reusable definitions omit marked header values, so enter them again for a new run.

The browser's raw HAR is processed in its private temporary profile and removed
before retained results are generated. Filtering failures prevent HAR publication,
archiving and upload. This does not mask screenshots, videos or arbitrary page
content: use test accounts and review visible content before sharing results.

## Local workspace

Start the installed run/results UI without cloud services:

```sh
telescope local --resultsDir ./results --port 4321
```

The workspace saves definitions, jobs, captures, and delivery history in that
directory. Closing the browser leaves a job running; reopening the same directory
retains prior results. Each rerun creates a new capture. Saved definitions omit
credentials/cookies and sensitive headers; capture privacy options also apply to
retained request data. The default loopback launch opens the browser with a
one-time sign-in that expires after two minutes. The terminal prints the
workspace address without credentials.

For `--no-open`, CI, containers, or a non-loopback listener, configure a stable
`TELESCOPE_LOCAL_TOKEN` with 24–256 letters, digits, underscores, or hyphens.
Container and private deployments can use `--host 0.0.0.0` and allow intended
hostnames with `TELESCOPE_ALLOWED_HOSTS`. When a token is configured, enter it
on the workspace sign-in page. API clients can pass it in the
`X-Telescope-Token` header or as a bearer token. The browser uses a separate
session credential that expires when the local service restarts. Browser
profiles and control metadata are kept under `.telescope/` and are excluded
from exports.

The local controller can export OpenTelemetry traces when both
`TELESCOPE_CONTROLLER_OTEL_ENDPOINT` and `TELESCOPE_CONTROLLER_OTEL_KEY` are set.
Set the endpoint to the Corridora OTLP HTTP base URL over HTTPS. HTTP is accepted
on loopback for local collectors. Traces identify the service as
`corridora-telescope-controller` and include controller route classes and browser
run timings and outcomes. The export excludes capture contents, target URLs,
identifiers, and credentials from span attributes. The capture worker and browser
process do not receive the exporter settings.

CLI/API runs can use the same library with `--resultsDir`. `result.json` records
capture identity, outcome, and artifact integrity; incomplete/dry/failed captures
are distinguished from passed runs. Failed API results include `testId` and
`resultsPath` when a capture directory exists. Programmatic `signal` and
`onProgress` options support cancellation and lifecycle reporting.

## Multi-step scripts

Use a trusted local ESM `.mjs`/`.js` file with named `steps` exports:

```js
export const steps = [
  {
    name: 'Open the page',
    kind: 'navigation',
    run: async ({ page, url }) => {
      await page.goto(url);
      await page.locator('body').waitFor();
    },
  },
  {
    name: 'Inspect the page',
    kind: 'interaction',
    run: async ({ page }) => {
      await page.getByRole('heading').first().waitFor();
    },
  },
];
```

```sh
telescope https://example.com --script ./journey.mjs --html --zip
```

An optional exported `setup({ page, context, url })` runs before measurement.
Callbacks define readiness; there is no implicit initial navigation or mandatory
idle wait. Navigation steps commit one document, while interaction steps remain
in their document. `--timeout` is the default action limit and `--scriptTimeout`
caps the whole script. Scripts preserve browser state and save per-step metrics,
requests, console, screenshots, and HARs under `steps/`, indexed by `scenario.json`.
An interaction does not inherit navigation FCP/LCP/TTFB ratings. Later steps are
skipped after failure. Baseline analysis and multi-step execution are separate runs.

Only trusted code should be provisioned. Local/remote UI selection uses files in
`TELESCOPE_SCRIPTS_DIR`, pinned by ID and content hash; the UI does not accept script
source or arbitrary executable paths. With FFmpeg installed, scripted captures
attempt video alignment using a brief color calibration before unmeasured setup.
Aligned step recordings and filmstrip frames include measured timing uncertainty.
If calibration or processing fails, step media is marked unavailable; the original
full-session recording remains in the capture/archive.
Static scenario HTML opens directly from disk, and the standalone report processor
also understands scenario captures.

## Remote agents and ZIP forwarding

The local workspace's **Agents** page or the hosted web UI can enroll an outbound
agent. Save its one-time credential in a private file on the agent machine:

```sh
telescope agent --controller https://your-telescope-instance \
  --tokenFile ./agent.token --allowHosts example.com,cdn.example.com \
  --spoolDir ./agent-spool
```

The agent operator controls target/resource hostname access. Use
`--allowInsecureHttp` only for an explicitly intended development controller.
The controller owns accepted result files; the agent keeps a bounded temporary
spool until durable receipt. Results remain accessible after removing the agent.
Progress, cancellation, explicit retries, and delivery status are available in
the controller UI. See the [Docker deployment guide](docker/README.md) and the
[web application guide](../web/README.md) for deployment configuration.

Optional `UPLOAD_FORWARD_URL` configuration forwards accepted original ZIP
uploads/imports through a separate durable outbox. Forwarding preserves local
results and has its own retries, review/retention policy, and administrative UI.
New local or remote runs are not automatically exported and forwarded. Forwarding
is disabled unless configured; see the web application guide for settings.

## Parameters

A full list of parameters can be printed to the terminal by running `telescope --help`. Running `telescope` (or `npx @corridora/cross-browser-test.agent`) with no arguments also prints the help message.

The URL to test can be provided either as a positional argument or via the `-u`/`--url` option:

```
telescope https://example.com
telescope -u https://example.com
```

If the URL is provided without a scheme, one is prepended automatically:

```
telescope example.com         # tests https://example.com
telescope localhost:3000      # tests http://localhost:3000  (localhost defaults to http)
telescope 127.0.0.1:8080      # tests http://127.0.0.1:8080  (loopback defaults to http)
telescope app.localhost       # tests http://app.localhost
```

Localhost-equivalent hosts (`localhost`, `*.localhost`, and the `127.0.0.0/8` loopback range) default to `http://` since local dev servers rarely have TLS configured. All other scheme-less hosts default to `https://`. An explicit scheme always wins (`telescope https://localhost:3000` stays https).

Only `http://` and `https://` URLs are supported. Other schemes (`file://`, `ftp://`, `about:blank`, `data:...`, `mailto:...`, etc.) are rejected with an error.

Here's what's currently supported:

```
Arguments:
  url                           URL to run tests against. Can also be provided via -u/--url.

Options:
  -u, --url <url>               URL to run tests against
  -v, --version                 Output the package version number
  -b, --browser <browser_name>  Browser to run tests with. Defaults to chrome, or to the device default browser engine if --device is provided. (choices: "chrome", "chrome-beta", "chromium", "canary", "edge", "safari", "firefox")
  -h, --headers <object>        Any custom headers to apply to requests
  -c, --cookies <object>        Any custom cookies to apply
  -f, --flags <string>          A comma separated list of Chromium flags to launch Chrome with. See: https://peter.sh/experiments/chromium-command-line-switches/
  --blockDomains <domains...>   A comma separated list of domains to block
  --block <substrings...>       A comma-delimited list of urls to block (based on a substring match)
  --delay <object>              An object mapping request regexes to response delays. Example: '{".css$": 2000, ".js$": 5000}'
  --delayUsing <string>         Method to use to delay responses (choices: "continue", "fulfill", default: "continue")
  --firefoxPrefs <object>       Any Firefox User Preferences to apply (Firefox only). Example: '{"network.trr.mode": 2}'
  --cpuThrottle <number>        CPU throttling factor
  --connectionType <string>     Network connection type. By default, no throttling is applied. (choices: "cable", "dsl", "4g", "3g", "3gfast", "3gslow", "2g", "fios", default: false)
  --width <int>                 Viewport width, in pixels. If both width and device are provided, the width value will override device emulation viewport width.
  --height <int>                Viewport height, in pixels. If both height and device are provided, the height value will override device emulation viewport height.
  --frameRate <int>             Filmstrip frame rate, in frames per second (default: 1)
  --disableJS                   Disable JavaScript (default: false)
  --debug                       Output debug lines (default: false)
  --auth <object>               Basic HTTP authentication (Expects: {"username": "", "password": ""}) (default: false)
  --timeout <int>               Maximum time (in milliseconds) to wait for test to complete (default: 30000)
  --html                        Generate HTML report (default: false)
  --openHtml                    Open HTML report in browser (requires --html) (default: false)
  --list                        Generate list of results in HTML (default: false)
  --overrideHost <object>       Override the hostname of a URI with another host (Expects: {"example.com": "example.org"})
  --zip                         Zip the results of the test into the results directory. (default: false)
  --lighthouse                 Run a separate desktop Lighthouse audit
  --uploadUrl <string>          Upload zipped results to URL. Must be a valid URL if provided. (default: null)
  --dry                         Dry run (do not run test, just save config and cleanup) (default: false)
  --userAgent <string>          Set the browser User Agent
  --agentExtra <string>         Append to the browser User Agent. Takes precedence over --userAgent
  --device <string>             Device to use for device emulation (viewport size, DPR, touch events). Also sets the default browser engine unless overridden with -b. Devices are based on the Playwright device list (see
                                https://github.com/microsoft/playwright/blob/main/packages/playwright-core/src/server/deviceDescriptorsSource.json)
  --help                        display help for command
```

### Browser Support

The CBT agent uses Playwright to control and manage individual browser engines:

```
telescope -u https://www.example.com -b firefox
```

And supports the following browsers:

- [Chromium](https://www.chromium.org/Home/) - `chromium`
  - [Chrome](https://www.google.com/chrome/) - `chrome`
  - [Chrome Beta](https://www.google.com/chrome/beta/) - `chrome-beta`
  - [Chrome Canary](https://www.google.com/chrome/canary/) - `canary`
  - [Edge](https://www.microsoft.com/en-us/edge/) - `edge`
- [Safari](https://www.apple.com/safari/)/[Webkit](https://webkit.org/) - `safari`
- [Firefox](https://www.firefox.com/) - `firefox`

### Custom Timeout

You can set a custom timeout by passing the desired timeout in milliseconds using the `--timeout` parameter. Defaults to 30000, or 30 seconds.

```
telescope -u https://www.example.com -b chrome --timeout 50000
```

### HTML Report Generation

**Browser Support**
✅ Edge
✅ Chrome
✅ Safari
✅ Firefox

You can generate an HTML report of your test results by passing the `--html` parameter. To automatically open the report in your default browser after generation, add the `--openHtml` flag.

#### Generate HTML report

```
telescope -u https://example.com -b chrome --html
```

#### Generate and automatically open HTML report

```
telescope -u https://example.com -b chrome --html --openHtml
```

### Setting Custom Cookies

**Browser support**
✅ Edge
✅ Chrome
🚫 Safari
✅ Firefox

You can define custom cookies to be passed along to request when running your test using the `-c` or `--cookies` parameter.

Cookies must have a name and value passed. Optionally, you can also pass in either a URL or a domain and path. If none are passed, the script will default to using the test page url.

#### Set a custom cookie for all requests

```
telescope -u https://www.example.com -b chrome -c '{"name": "foo", "value": "bar"}'
```

#### Set multiple cookies for all requests

```
telescope -u https://www.example.com -b chrome -c '[{"name": "foo", "value": "bar"}, {"name": "foo2", "value": "bar2"}]'
```

#### Set a custom cookie for only a particular path

```
telescope -u https://www.example.com -b chrome -c '{"name": "foo", "value": "bar", "domain":"www.example.com", "path":"/optim"}'
```

### Disabling JavaScript

**Browser Support**
✅ Edge
✅ Chrome
✅ Safari
✅ Firefox

You can run tests with JavaScript disabled to see the impact on performance by passing the `--disableJS` parameter like so:

```
telescope -u https://playwright.dev/ -b firefox --disableJS
```

### Basic HTTP Authentication

**Browser Support**
✅ Edge
✅ Chrome
✅ Safari
✅ Firefox

To test sites [protected with HTTP authentication](https://developer.mozilla.org/en-US/docs/Web/HTTP/Authentication), you can pass the `--auth` parameter. It expects an object with a `username` and `password` like so:

```
telescope -u https://newsletter.www.example.com/admin -b safari --auth '{"username": "username", "password": "password"}'
```

### Host overrides

**Browser Support**
✅ Edge
✅ Chrome
✅ Safari
✅ Firefox (see note below)

To override hostnames during a test run, use the `--overrideHost` option with an object mapping between the host and how it should resolve to.

For example, you can cause requests to `cdn.example.com` to route to local web server running on port 8080 via:

```
telescope -u https://www.example.com -b firefox \
  --overrideHost '{"cdn.example.com": "127.0.0.1:8080"}'
```

Note: Firefox uses an HSTS preload list, which automatically upgrades requests prior to Playwright can intercept it. To work around this, you can disable the HSTS preload list with `--firefoxPrefs`:

```
telescope -u https://www.example.com -b firefox \
  --overrideHost '{"cdn.example.com": "127.0.0.1:8080"}' \
  --firefoxPrefs '{"network.stricttransportsecurity.preloadlist": false}'
```

## Docker

Build and run from the repository root. The image uses the root lockfile and
builds only the CBT agent workspace:

```bash
# Build
docker compose -f packages/telescope/docker-compose.yml build telescope

# Run a test
docker compose -f packages/telescope/docker-compose.yml run --rm telescope \
  https://example.com -b chrome

# Results are saved to packages/telescope/results/ on the host.
```

You can also build the CLI image directly:

```bash
docker build --platform linux/amd64 -f packages/telescope/Dockerfile -t telescope .
mkdir -p results
docker run --rm --init --shm-size=1g \
  --security-opt seccomp=packages/telescope/docker/seccomp_profile.json \
  --mount type=bind,src="${PWD}/results",dst=/app/results \
  telescope https://example.com -b firefox
```

The image targets **Linux AMD64** and installs the browser revisions associated
with the lockfile's Playwright version: Chromium, Chrome, Chrome Beta, Edge,
Firefox, and WebKit. The `safari` option selects Playwright WebKit; the image does
not contain native macOS Safari or Chrome Canary. ARM hosts need AMD64 emulation;
emulated performance measurements should not be compared with native runs as if
the execution environments were identical.

Compose runs as the image's non-root `node` user (UID/GID 1000), enables process
reaping, and provides 1 GB of shared memory. Ensure a bind-mounted results
directory is writable by that user. The included seccomp profile permits the
user namespaces used by Chromium's sandbox, following the
[Playwright Docker guidance](https://playwright.dev/docs/docker). Ordinary runs
need neither host networking nor `NET_ADMIN`, unconfined seccomp, or a Docker
socket mount. Image builds and runtime checks must be run explicitly.

### Network Throttling Limitation

Network throttling (`--connectionType`) requires native Linux traffic shaping,
the host's `ifb` kernel module, and `NET_ADMIN`. Enable it explicitly through the
separate `throttling` profile after loading the module on the Docker host:

```bash
# Run on the native Linux Docker host, not inside the container.
sudo modprobe ifb

docker compose -f packages/telescope/docker-compose.yml --profile throttling \
  run --rm telescope-throttled https://example.com -b chrome --connectionType 3g
```

The throttled service runs as root, adds only the requested network capability,
and mounts host kernel modules read-only. Its browser sandbox behavior differs
from the default non-root service. Check results-directory ownership after a
root-run capture before switching back to the normal service. No `SYS_MODULE`
capability is granted; the module must already be loaded on the host.

The current throttling implementation does **not support Docker Desktop** on
macOS or Windows. Use the ordinary service without `--connectionType` there.
See [docker/README.md](docker/README.md) for runtime configuration and the sandbox
profile's upstream source.

## Installation

### Quick start

```bash
npm install -g @corridora/cross-browser-test.agent
telescope https://example.com
```

The `postinstall` script runs `npx playwright install` to download Playwright's
Chromium, Firefox, and WebKit browsers. Branded browser channels have separate
installation requirements, described below.

After `npm install -g`, the `telescope` command is on your PATH and can be invoked directly without `npx`. Verify with `which telescope` (Unix) or `where telescope` (Windows).

If you see `command not found: telescope`, your global npm `bin` directory isn't on PATH. Add it with:

```bash
export PATH="$(npm config get prefix)/bin:$PATH"
```

### From source

From the repo root:

```bash
npm ci --ignore-scripts --workspace packages/telescope --workspace packages/waterfall --include-workspace-root
npm run build -w packages/telescope
npx playwright install
npm link                          # registers the `telescope` command globally
```

After installing from the root, you can also build and link from
`packages/telescope/` directly:

```bash
cd packages/telescope
npm run build
npm link
```

### Browsers

### Playwright browser engines

The CBT agent's `postinstall` script runs `npx playwright install` to install
Playwright's Chromium, Firefox, and WebKit browsers. Branded browser channels
such as Chrome and Edge have separate installation requirements.

If you skipped the postinstall (e.g. `npm install --ignore-scripts`), run it manually:

```bash
npx playwright install
```

### Microsoft Edge and Chrome-beta

To install Microsoft Edge or Chrome Beta playwright requires root privileges and will not automatically install them, all you have to do that is to run `npx playwright install msedge chrome-beta` from the command line (and provide root password).

### Chrome Canary

Chrome Canary must be manually installed, please download and install from: https://www.google.com/chrome/canary/

### ffmpeg

The CBT agent uses `ffmpeg` to process video and generate filmstrip images. You will need to have it installed on your machine.

For MacOS you can use `homebrew` to install it:

```
brew install ffmpeg
```

## Programmatic Usage

You can run telescope from within a Node.js script:

```javascript
import { launchTest } from '@corridora/cross-browser-test.agent';

const result = await launchTest({
  url: 'https://example.com',
  browser: 'chrome',
  width: 1920,
  height: 1080,
  timeout: 60000,
});

if (result.success) {
  console.log(`Test completed: ${result.testId}`);
  console.log(`Results saved to: ${result.resultsPath}`);
} else {
  console.error(`Test failed: ${result.error}`);
}
```

All CLI options are supported as object properties. See Parameters section for available options.

## Contributing To This Project

Commands below can be run from `packages/telescope/` directly, or from the repo root using workspace shortcuts (see root `README.md`).

### Running Automated Tests

To run automated code tests in this project, you can use the following command:

```
npm run test
```

#### Using Specific Browsers

You can run tests with [specific browsers](#browser-support) by setting the `BROWSERS` environment variable. For example, to run tests with Chrome and Firefox, you can run:

```
BROWSERS=chrome,firefox npm run test
```

The same browser can be listed more than once; each occurrence will run as a separate test pass. This can be useful for debugging side effects of running multiple tests on the same browser or just long tests.

Note: `BROWSERS` environment variable is ignored when [running in CI](#our-ci-pipeline).

#### Running Tests In Headless Mode

You can run tests in headless mode by setting the `HEADLESS` environment variable to `true`. For example:

```
HEADLESS=true npm run test
```

#### Our CI Pipeline

Our CI pipeline is set up to run tests on every push to the repository so you can see results in your pull request.

At this point, to limit the length of the tests and (to simplify compatibility with GitHub Actions) it runs tests in headless mode on `firefox` only.

If you want to run the same configuration locally, you can run `CI=true npm test`. You can override the default headless CI mode by setting the `HEADLESS` environment variable to `false`. However, you can't override the set of browsers that the CI configuration runs (it will always run `firefox` only).

### Optional Lighthouse audit

Pass `--lighthouse` or `lighthouse: true` in `LaunchOptions` to audit the starting
URL after the native capture closes. This runs pinned Lighthouse in a fresh
Chromium profile with the desktop preset and simulated throttling. Audits use
Playwright's matching Chromium headless shell; `npx playwright install chromium`
installs it with Chromium. A runner without the headless-shell executable does
not advertise Lighthouse support. The audit does not replay scripts, repeat views, or
page authentication. Request-modifying settings and custom device profiles are
not supported for this initial audit mode.

Lighthouse controls its separate Chromium process through a pipe, including on
managed hosts that block loopback TCP. Its two-minute deadline covers browser
startup and the audit; an unavailable audit preserves the native capture.

The capture retains `lighthouse.json` and includes it in its manifest and ZIP.
An audit failure writes an unavailable status and preserves the native capture.
Cancellation stops the audit with the test. Managed Corridora submissions charge
one extra unit per configuration and display the total before submission. Upload
through Corridora's normal publication flow to see normalized scores and findings
in the shared Insights panel. Carbon estimates are calculated centrally from
verified capture transfer sizes after publication.

### Managed CBT settings and custom measurements

Managed controller health exposes `optionsVersion: 11`, the installed package
version and a public Playwright device catalog. The managed dispatcher carries
validated settings in private JSON; credentials, parameters and custom source
are excluded from ordinary status and debug logs. Uploads for managed CBT stay
fixed to Corridora.

Declarative script fields accept `%URL%`, `%HOST%`, `%ORIGIN%` and `%TEST_ID%`.
`agentExtra` separately accepts `%TESTID%`, `%RUN%`, `%CACHED%` and `%VERSION%`.
Typed string/number/boolean parameters bind as values; `%%` escapes a percent.
Substitution never adds commands or evaluates Node code.

Library/controller `customMetrics` definitions use an ID, name, positive
revision, declared number/boolean/string/JSON type, optional unit, `step`/`view`
scope and `user-timing`, `page-value` or `javascript` collection. JavaScript is a
browser function body that returns a value; typed inputs are available as
`parameters.name`. Native evidence is frozen first. Collection allows at most
20 definitions, 8 KiB UTF-8 source, 16 KiB output and two seconds per definition.
Private `custom-metrics.json` artifacts include value/status, definition hash and
run/view/step provenance. Undefined, null, errors and deadlines remain explicit.
WPT request/body/accessibility/cookie/DNS objects are not supplied. The private
artifact declares `page-context-v1` capability status/source/reason for each;
unsupported objects are never replaced with empty or inferred data. Bare WPT
object identifiers cannot fall back to similarly named page globals.

Collector `browser-custom-metrics-v2` keeps artifact version 1 and adds parent
monotonic duration/cleanup/restoration evidence. Cancellation interrupts active
work; deadlines stop subsequent definitions and close the tested page to prevent
late callbacks. Main-frame document changes, page closure and crashes retain
explicit failures. The parent revalidates returned JSON and its redacted size/type;
secret numeric/boolean scalar outputs become unavailable when masking would alter
the declared type. Timeout cleanup has its own bounded grace period beyond the
two-second definition deadline. Custom code remains active work, never passive
native timing or a subtracted overhead estimate.

After building, run `node scripts/benchmarkCustomMetrics.mjs` from this package for
three local alternating off/on pairs. This fixture records collection wall time,
including user code and isolation restoration; it does not establish fleet
perturbation or calibrated mobile performance.

Managed Chromium connection profiles use per-target browser emulation without
changing host interfaces. Native CLI `--connectionType` retains its existing
host-shaping behavior. Custom collection temporarily disables network access and
restores the managed profile afterward without disabling the warm HTTP cache.
See the [managed CBT guide](https://corridora.ai/docs/cbt/run-configuration) for
browser UI configuration and authenticated Corridora publication.

## Lighthouse step scope

Use `lighthouse: true` with `lighthouseMode: 'first-step'` (default) to audit the
first page of an execution, or `'per-step'` to audit every committed navigation,
including repeat views and soft or hard navigation during scripted actions.
The CLI accepts `--lighthouse --lighthouseMode per-step`. Audits run separately
after the timed capture and require unauthenticated pages without request
modifications. Per-step reports are retained as `steps/<id>/lighthouse.json`,
with all navigation reports retained when one action navigates more than once.
Scenario steps record their committed destinations for managed step deductions.


### Visual progress and runtime diagnostics

Opt into `visualMetrics: true` and `browserTelemetry: true` through the library,
controller or managed contract. The CLI accepts `--visualMetrics` and
`--browserTelemetry`; both default to false outside fresh managed UI defaults.
They produce bounded, manifest-verified `visual-progress.json` and
`browser-telemetry.json`, with actual sample timestamps, coverage and unavailable
states. Journey steps retain their own measured media origins and visual artifacts.

Visual processing requires FFmpeg and at least three retained frames. Method
`rgb-difference-v1` compares 32 × 32 RGB samples with the final recorded image,
ignores channel differences up to 8, retains greatest observed progress and
integrates the remaining fraction using preceding samples over actual intervals.
Indistinguishable start/end images cannot establish progress. A significant
reverse change (over 5% of initial image distance, with the noise floor retained)
withholds completion even if the last frames settle. Only a final three-sample
image stable across at least 100 ms permits observed
99% completion and RGB Speed Index. This definition differs from WPT/Lighthouse
and must retain its own label. Ambiguous or unsettled images remain unavailable
or partial; processing never manufactures frames or measurement resolution.
The decoder requires the retained filenames to be a contiguous sequence and
rejects missing/reordered frames instead of attaching different images to their
timestamps. Temporal gaps keep their actual timestamps and maximum cadence.
This 32 × 32 viewport-relative method cannot see motion between samples, changes
outside the captured crop, or future changes after recording ends; matching
viewports/crops and explicit sampling uncertainty are required when comparing.

Runtime collection uses 250 ms Chromium CDP task counters and encoded received
HTTP-data events, plus supported main-document long-task observations installed
before navigation. CPU is page-main-thread CPU, task busy time is wall-clock
activity, and neither is whole-browser/host utilization. Firefox/WebKit CDP
counters remain unsupported. Samples include clock uncertainty, null/reset gaps
and bounded omitted counts; no page source, task names or request metadata are
needed in these diagnostic artifacts. Collection is optional and adds overhead.

Collector `browser-runtime-v2` adds browser/agent/Playwright provenance independent
of the page user agent, launch settings, page-reported hardware hints, Chromium
heap/DOM/listener gauges and script/layout/style counter deltas. Document and
counter-reset segments, setup/step/custom-metric markers and sample-query batch
overhead remain explicit. Raw user-agent/platform and runner OS/architecture/Node
identity are private evidence; safe report projections omit them. Container and
physical resource equivalence are not inferred. Static private exports render a
bounded table. Firefox/WebKit native counters remain unsupported.

V2 sidecars are capped at 1 MiB, 2,048 samples, 4,096 long tasks, 64 segments and
256 boundaries. Failed queries, missed ticks, record truncation and unknown
document clocks produce gaps/partial coverage. Gauges are snapshots; timing
categories may overlap. Query wall time is not subtracted or described as measured
page perturbation. Readers preserve v1 captures; deploy compatible readers before
new producers. The existing boolean opt-in and managed option protocol stay unchanged.

After building, run the local three-pair qualification fixture with
`node packages/telescope/scripts/benchmarkBrowserTelemetry.mjs` from the repository
root. It compares a fixed local page with collection off/on and prints all trial
timings, versions and query overhead. It is not a production performance guarantee.

Managed device catalogs additionally expose four frozen `CBT ... v1` software
layouts. Emulated captures retain a safe `emulation.json` condition snapshot.
Android 6×/2× slowdown choices are uncalibrated and host-relative. iPhone choices
use WebKit layout-only without CPU/network conditioning. Connection profiles
`conservative-mobile` (9/3 Mbps, 100 ms RTT) and `faster` (20/5 Mbps, 40 ms RTT)
are distinct from the unchanged legacy profiles. Device descriptors do not
reproduce physical phone hardware or establish calibrated performance.

### Native browser timings and passive security review

Both options are off by default. Enable `browserTimings: {}` / CLI
`--browserTimings '{}'` for supported passive main-document timing observations,
and `securityChecks: true` / `--securityChecks` for passive policy/cookie/mixed-
content/CSP review. Managed dispatch requires options version 11. The GitHub Action
accepts independent `browser-timings: 'true'` and `security-checks: 'true'` inputs.

Native observers span ordinary captures and journeys, retaining original document
clocks, activation/navigation/element identities, support/drop outcomes and bounded
attribution. `browser-timings.json` is capped at 2,000 entries, 64 documents and
1 MiB. Individual passive feature switches and a 16–104 ms Event Timing threshold
(in multiples of 8) are available in the structured option. The default remains main-document/passive. Version 2 adds explicit opt-ins:
`detailedAttribution`, `childFrames`, `workers`, `container`, `selfProfiling`,
`annotations: [{selector: '.hero', kind: 'element'}]` (also `container`), and
`videoSelectors: ['video.preview']`. No browser flag or response-policy rewrite
is performed. Existing annotations are preserved and owned additions removed.
Selected workers install late and retain independent clocks without page scores.
Profiles are limited to the first three seconds and sanitized bounded samples;
video callbacks observe existing playback without starting it.

V2 readers retain v1 compatibility and recompute summaries from validated evidence.
Native SPA histories match interaction IDs, including initial paint-before-URL
snapshots. Per-activation count/visibility checkpoints qualify restored input;
old FCP/blocking is never carried into a BFCache/prerender activation. Native binding
replies abandoned during freezing do not stall a restored collector. Detailed
sources/task containers/rectangles and origin-only script/resource links retain
opaque IDs and field provenance, without source code or raw container identities.

After building, run `node packages/telescope/scripts/benchmarkBrowserTimings.mjs`
from the root for the local three-pair off/on qualification. These trials and
observer/flush accounting do not establish fleet overhead or justify default-on.

Observed lab INP groups native interaction IDs and selects the descending rank
`floor(interactionCount / 50)`; unknown count makes the retained-interaction result
provisional. Missing input/visibility or incomplete capture withholds scores.
Setup/custom-metric boundaries remain annotated. Windowed blocking merges task
segments beyond 50 ms between FCP and capture end/first hidden, and remains
separate from Lighthouse's TTI TBT. Generic indexed INP/TBT are not populated with
a different definition; the static processor no longer fabricates TBT zero.

`security-audit.json` contains at most 256 fixed findings within 128 KiB, including
aggregate cookie attributes and separate enforced/report-only CSP counts. It
retains no cookie identities/values, raw policies, target URLs or source text.
Analysis adds no scan requests or attack payloads. Findings are review guidance,
not proof of exploitability or a full security assessment. Cookie evidence covers
accepted cookies applicable to the final URL. Other capture artifacts keep their
existing privacy rules.

Both hosts show these datasets in private Insights; ordinary/journey static
reports and the standalone processor use the same validated definitions.
Known malformed sidecars are rejected before import/storage; bounded unknown
positive versions remain opaque in authorized exports with an unsupported-view
message. These observation artifacts are excluded from public report URLs.

## Declarative form journeys

`scriptSteps` now accepts `fill`/`select` with a CSS `selector` and string `value`,
`check` with `selector` and boolean `checked`, `assert-visible` with `selector`,
and `assert-text` with `selector` and exact rendered-text `value`, alongside
navigate/click/wait. Empty fill values clear a field. Each step uses the existing
bounded measured runner; failure skips later steps and preserves partial reports.
Repeat view replays all actions in the same browser context. Use replayable test
accounts and pages. These are literal structured actions, not uploaded JavaScript.

Use `%parameter%` for confidential field values and mark that typed parameter
`secret: true`. Secret parameters are omitted from captured configuration and
presets, filtered from known textual diagnostic/network copies, and kept only in
transient local execution. Supply them again for a fresh run. Literal action
values are saved; screenshots/video and page transformations require review.
Binary response payloads are omitted when secret parameters are present.
Hosted forms and agents negotiate contract version 11 (form actions were introduced in version 8).


### Passive security v2

`securityChecks: true` / `--securityChecks` retains passive defaults, off unless
selected. Structured options (CLI `--securityChecks '{"sri":true}'`) additionally
select exact `allowedThirdPartyOrigins` (at most 32; an empty list allows no third
party), `sri`, `serviceWorkers`, exact `storageKeyNames` (at most 32) and known
`suppressRules`. No wildcard origins or arbitrary code are accepted. DOM inventory
is post-measurement and final-document only; cookies are accepted final-URL only.
Metadata/name counts never read storage values or retain raw policy/key/origin
strings. Sensitive CSP/cookie headers disable corresponding derived evidence.

Version 2 retains rule revision/fingerprints, module availability, redirect/failure
coverage, bounded parse counts and overhead. V1 remains readable; known malformed
v2 fails import, and future v3+ stays opaque/private. Compatible readers must
precede new producers. These checks add no scan/provider requests, start no workers
and do not prove effective policy enforcement or application security.

From the app.cbt root after building:
`node packages/telescope/scripts/compareSecurityAudits.mjs BEFORE.json AFTER.json`
compares stable rule categories only with matching definitions/options and complete
coverage. Missing evidence is labelled unavailable; a category not observed again
is not a proven fix. Suppressions retain raw findings and are never deleted.
`node packages/telescope/scripts/benchmarkBrowserSecurity.mjs` runs three local
pairs; optional `CBT_SECURITY_BENCH_OPTIONS` selects modules. Accounting and these
local trials are not fleet overhead guarantees or a default-on decision.

The package root exports `readBrowserSecurityAudit`, `compareBrowserSecurityAudits`
and the security option/audit/finding/comparison types for library consumers.

### Observed view policy for saved statistics

Managed journeys now retain optional `cache: cold|warm` on their serialized
measured steps, indicating the first/repeat view policy. This does not assert that
every resource request missed or hit the cache. Readers retain this additive field;
the current managed options protocol is 11. The API combines it with verified HAR browser
identity and observed viewport/CPU/network metadata for strict saved-run cohorts.
Old captures without that evidence remain unknown rather than being inferred.

### Probe-owned one-shot capture

`cbt-capture --probe-sdk /absolute/local/sdk.mjs` executes one capture-protocol-1
assignment read from the installed probe SDK. The programmatic `./capture` export
provides `captureOnce`, `captureAgentOptions` and `captureDeviceProfiles` for a
probe bridge. It requires options contract 11 and pins headless capture output
inside the probe workspace. It does not schedule, claim central leases, upload to
a central service, generate/open HTML, or manage retention. The local SDK accepts
only the probe's inherited FD3 handoff and returns a durable bound receipt.

The probe owns optional audits after timed capture, orchestration, egress,
cancellation, spool and delivery. Ordinary Telescope CLI/library use remains
available independently. Capture protocol support is inspected at installation;
a package version alone does not certify a qualified managed runtime.
