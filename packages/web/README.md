# Corridora Cross Browser Test — Web UI

This package is the SvelteKit web application distributed by Corridora for
Cross Browser Test (CBT). It combines Corridora's components, account integration,
and page compositions with browser-testing and report functionality derived from
[Telescope by Cloudflare](https://github.com/cloudflare/telescope). The original
Telescope packages and repository are the work of Cloudflare and the upstream
contributors. Corridora maintains this fork and its changes; upstream attribution
is preserved in [NOTICE](NOTICE) and [LICENSE](LICENSE).

The UI uses Corridora's typography, theme tokens, forms, tables, metric cards,
and the shared HAR waterfall. Source paths and APIs that retain the Telescope
name identify the existing integration contracts.

Start development from `packages/web` with `npm run dev`, or from the repository
root with `npm run dev -w packages/web`. Open `http://127.0.0.1:5173/cbt`.
The dev host serves the same central CBT landing, location selector, and results
components as the live site from the sibling `app.corridora/src/web/dash` checkout.
It mounts this package's current managed Run Test form at
`/cbt/locations/local/run`, with normal Vite hot reload. `/cbt/run` redirects there.

Install dependencies in both applications first:

```sh
npm ci --ignore-scripts
npm ci --prefix ../app.corridora/src/web/dash
npm run dev -w packages/web
```

Set `CBT_DASHBOARD_PATH` to the dashboard directory if the checkout is elsewhere.
`npm run dev -- --port 5180` selects another local port; `--open` opens the site.
Starting it again reports the existing CBT server without launching duplicate
apps. If a different app owns the port, the command reports that conflict before
startup and gives the command for choosing another port.
Node and OpenSSL are required. Both Vite servers and the fixture API listen only
on loopback. The API uses a temporary local certificate trusted only by the dev
processes. The dev host supplies a local developer identity, empty saved history,
and sample quota. Set `CBT_DEV_HISTORY_FIXTURES=true` to populate all three Test
Results tabs with local sample rows for filter and pagination review, plus a
private report at `/cbt/results/2026_12_08_12_00_00_00000000-0000-4000-8000-000000000901?view=owner`
for reviewing the Share confirmation. Visibility changes stay in fixture memory. The report ending in `000000000902`
provides first/repeat views for reviewing retained headers, cached artifacts,
per-page Insights, journey details, and stable tab layouts. Submissions show an explicit fixture message; no browser tests
are executed or submitted to production. WPT uploads are unavailable in this
fixture preview. The central WebPageTest runs tab exposes authenticated JSON/ZIP
imports; the fixture API deliberately does not publish uploads. Its file picker
retains per-capture outcomes and explicit retries in the selected organization.
Stopping the command stops its child
servers and removes the temporary certificate.

`npm run dev:standalone` retains the isolated app and legacy design preview for
controller/auth integration work. Its `/preview/cbt/result` route renders one
synthetic report without a browser runner. Use production configuration with
this standalone command when working against a local controller.
Run `npm run test:dev:routes -w packages/web` to check the combined development
host in Chrome, including page navigation, assets, field help, and fixture isolation.

Build and run the production app:

```sh
npm run build:web
npm start -w packages/web
```

The production output is written to `packages/web/build/` by SvelteKit's Node adapter. Use the
server URL printed by `npm start` to open `/cbt` or `/preview`.

## Server-local deployment

A hosted deployment can point this UI at a shared account API and link to
managed runner locations. A local deployment pairs the UI with the CBT agent
controller on the same host. Pick one deployment mode and provide the required
settings at runtime.

To opt this UI into real tests, set these server-only environment values at runtime:

```sh
TELESCOPE_LOCAL_CONTROLLER_URL=http://127.0.0.1:4321
TELESCOPE_LOCAL_TOKEN=<the-controller-administrator-token>
TELESCOPE_LOCAL_BROWSER=chromium
```

The controller URL must be a loopback HTTP(S) origin. The stable token must match
the controller's protected `TELESCOPE_LOCAL_TOKEN` and is never sent to the
browser. `TELESCOPE_LOCAL_BROWSER` selects the browser installed by deployment;
the UI offers that browser. Keep `CORRIDORA_API_URL` pointed at the existing
Corridora account API. Server-local controller runs require a session validated there. Managed hosted
locations additionally support anonymous browser tests as described below.

With this configuration, `/cbt/run` queues a real browser on this server,
run pages poll its durable status and allow cancellation, and saved captures
open in the full report UI. The target URL and all its assets are reached from
the server. Empty or missing results remain empty; sample records are not used
in this mode. Captures stay in the controller's persistent result directory.
Automatic capture uploads, ZIP forwarding, and remote agent enrollment are
unavailable in this UI. Explicit signup history sync applies only to prior
browser-local runs and does not forward this controller's captures.
Run the controller with `UPLOAD_FORWARD_ENABLED=false` and no forwarding URL;
local jobs force `uploadUrl` to `null`. The UI proxy cannot submit upload or
forwarding operations or override output settings.

Without both controller settings, the existing design preview remains available.
The sample behavior described below applies only to that preview.

Check the local API boundary and real capture mapping with:

```sh
node --test __tests__/local-*.test.mjs
npm run build
```

## Corridora accounts

Hosted managed locations support anonymous browser tests with **5 test steps per
UTC day and 25 per UTC calendar month**, checked against both a persistent signed
`cbt_anonymous` cookie and the network address (IPv6 grouped by `/64`). Limits
are shared across all locations. Clearing cookies does not reset network usage;
changing networks does not reset browser usage. Shared networks share an allowance.
Anonymous tests require a fresh Turnstile challenge with action `cbt_run`.
Set `CORRIDORA_TURNSTILE_SITE_KEY` on each managed UI and the matching
`TURNSTILE_SECRET_KEY` on the central API; the widget must allow the dashboard
hostname and any direct location hostnames. Missing configuration fails closed.
The mounted gateway replaces client-address headers using its trusted adapter
address. The central API trusts those values only after authenticating the relay.
Direct API submissions, bulk testing, public sharing, operator-only locations,
and account history still require Corridora authorization. Anonymous reports are
private browser capabilities: retain the cookie and the progress/report URL to
reopen them. Signing in does not silently import anonymous results.

Create and verify a Corridora account for account-owned hosted CBT tests. The browser uses
the `corridora_session` cookie. Managed API clients use an authorized Corridora
API key. History and private reports require Corridora authorization for the
owning workspace. The central site serves public reports by URL without sign-in
for tests that opt into sharing. The shared demo account serves read-only illustrative
results. Personal and Free organization workspaces receive Pro CBT step limits
through March 31, 2027, New York time. Normal Free limits apply at 12:00 a.m.
ET on April 1, 2027. Active paid organizations keep their own limits.
[Run and results guide](https://corridora.ai/docs/cbt)

Managed run setup displays daily and monthly test steps remaining for the selected
workspace. Balances come from the read-only `/web/api/v1/cbt/quota` endpoint and
refresh every 30 seconds and on focus. An unavailable balance stays unknown;
the scheduler always enforces the current plan allowance when accepting work.

**Quick settings** is a collapsible panel above Advanced settings, closed
initially. A new compatible managed form selects the versioned lower-powered
Android software layout with 6× host-relative CPU, a distinct conservative
9 Mbps down / 3 Mbps up / 100 ms RTT connection and `min(10, plan allowance)` FPS.
Anonymous tests allow 1 FPS, Free/Personal 4, Pro 10, Business 20 and Enterprise
its configured allowance up to 60 (missing configuration falls back to 4).
Server admission enforces cadence before reserving test steps and rejects an
estimated inventory above 1,800 frames; temporary step offers do not change FPS.

Four quick selects cover lower-powered and flagship Android/iPhone layouts.
Android 6×/2× multipliers are explicitly uncalibrated; selecting an Android keeps
the chosen connection. iPhone choices use actual WebKit layout-only mode and
clear unsupported CPU/network controls. No physical A24/iPhone performance is
claimed. Faster/unthrottled connections, desktop layout and browser reset remain
independent choices; manual changes show Custom. Saved tests and omitted API/CLI
options retain compatible defaults. A visible summary survives panel collapse.

New managed forms on contract v6 enable Visual completeness and Runtime charts;
bodies, Playwright report and debug logging stay off. Both report hosts consume
bounded, authorized visual/runtime/emulation artifacts. Filmstrip percentages
and separately labeled RGB Speed Index require measured frames and a stable
recorded final image. CPU is page-main-thread CPU, bandwidth is encoded target
HTTP data, and counter/long-task support is browser-dependent. Unknown alignment
and missing/reset samples are explicit. Generic indexed Speed Index remains null
rather than mixing this RGB method with WPT/Lighthouse definitions.

Runtime collector `browser-runtime-v2` adds Chromium heap/DOM/rendering series,
observed engine/version, requested launch settings, document segments and runner
boundaries. Marker and sample timestamps remain distinct. Both report hosts use
the bounded v1/v2 projection; raw runner/user-agent/platform strings are excluded.
Firefox/WebKit expose available identity/page hints, with native counters unavailable.
The shared viewer requires design-system `1.1.0-rc.5`; publish the reviewed candidate
before clean registry installation. See the agent README for sources and bounds.

The shared design-system controls put Lighthouse, repeat view, and public sharing
in an **Extra** fieldset below the URL, with their descriptions available through
question-mark tooltips. Setup notes use Tooltips beside their field, fieldset, or panel labels; validation errors and live status remain visible. Advanced settings offer **General**, **Throttling**,
**Requests**, **Authentication**, and **Browser** tabs. **Scripting** is enabled
on compatible locations for system administrators; **Bulk testing** is available
only to system administrators and disables scripting while selected. Both tabs
show an administrator-required hint for other users. The central API enforces
the same restriction, including saved-script retries, executable JavaScript metrics,
bulk retries and scheduled execution. It accepts 1–100 URLs
with one configuration, private HTTP authentication and a strictly-below-allowance
quote. `/cbt/managed-api/bulk` relays the compact 256 KiB request and private
per-URL progress/cancel/retry operations. Recent lists are workspace/location
scoped. The separate `/batches` relay retains its 20-run atomic contract.
Lighthouse is enabled when the location's controller explicitly reports its
installed Chromium audit capability. Choose first-step audits or audits per navigation step. Every audit uses one
additional test step, per repetition and URL, and publishes
scores and findings in Insights. Authentication, custom device profiles, custom
browser flags, and request modifications cannot be combined with this audit mode;
the form explains incompatible settings before submission. Locations without the
capability keep the option disabled with an availability explanation.
Throttling groups CPU slowdown, Emulated device, and Browser Network profile in an **Emulation** fieldset. The
charge panel totals repetitions, repeat views, and Lighthouse audits before
submission. It sits below the setup options with **Run test** in its header.
Advanced settings use a
collapsible subpanel; the active tab expands to fit its content and pushes the
following page content down.

Set `CORRIDORA_API_URL` to the shared Corridora API origin (defaults to
`http://127.0.0.1:3001`). Hosted run locations send sign-in to the configured
dashboard's `/login`, which defaults to `https://app.corridora.ai/login`. The
dashboard returns the browser to the selected location with a short-lived,
single-use sign-in code. The location stores its own host-only session cookie.
`CORRIDORA_DASHBOARD_URL` also supplies the account menu destinations. Profile
opens the central `/cbt/profile` page inside the CBT product layout. The
private standalone workspace uses the local `/cbt/login` adapter for the
same Corridora account service.

### Legacy private standalone account adapters

Registration at `/cbt/signup` reuses Corridora's organization registration
form and `auth/preview-signup` API. Set `CORRIDORA_TURNSTILE_SITE_KEY` to the public
widget key configured for the shared signup service and allow the Cross Browser Test (CBT) host
in that widget. Corridora's existing signup policy, secret key, SMTP delivery,
and invite activation remain authoritative. Registration sends the existing setup
email; the user chooses a password through the shared invitation form and logs in
to return to Cross Browser Test (CBT). Registration is shown as unavailable if its public widget
key is missing.

Account links retain a safe `redirect` inside `/cbt`. A short-lived, HTTP-only
return cookie also retains that destination while following emailed account links.
The app adapts Corridora's root `/accept-invite`, `/verify`, `/reset-password`,
`/forgot-password`, and `/login` links into the Cross Browser Test (CBT) account pages.

For emailed setup and recovery to return to this UI, Corridora's mail service
`PUBLIC_DASH_URL` (or `WEB_DASH_ORIGIN`) must point to the origin serving these
account adapters. When using a shared gateway, route those root account paths to
this app along with `/cbt` and its assets. If the email origin serves the
main dashboard instead, these local adapters cannot intercept the email link;
the shared gateway must provide that routing. Use the same hostname consistently
(for example, `127.0.0.1` rather than switching to `localhost`) to share cookies.

## Browser RUM

Configure the standalone app and managed Run Test UI with these public runtime settings:

```ini
RUM_SCRIPT_URL=https://rum.corridora.ai/corridora-rum.js?ckid=YOUR_PUBLIC_RUM_KEY
RUM_APP_NAME=CBT
PUBLIC_INGEST_URL=https://ingest.corridora.ai
RUM_TRACE_PROPAGATION_ORIGINS=https://api.corridora.ai
```

The layout validates and exposes only browser RUM configuration. After a current
analytics grant, the consent adapter inserts one asynchronous script into
`document.head`, initializes it in `pending`, then forwards the guarded grant.
Withdrawal and expiry stop collection. Account forms and `?otel=0` disable RUM.
A browser RUM key can be shared by multiple services in the same Corridora
workspace. `RUM_APP_NAME` sets the emitted `service.name` used to group each app;
keep the server ingest key separate. Missing or invalid settings disable RUM.

For a script written directly in an HTML `<head>`, use `defer` to avoid blocking
parsing. This app inserts its script dynamically after consent, where `defer`
does not control execution; the adapter uses `async` instead.

After building, run `npm run test:rum:routes -w packages/web` to check configuration,
head placement, consent, and opt-out behavior in Chromium using synthetic telemetry.

## Design system

CBT owns its page compositions in `(app)/`. SvelteKit route adapters in
`src/routes/` supply route data and render them. The app imports components,
styles, and fonts from the installed `@corridora/design-system` library. Panel and
subpanel headers inherit the shared `--panel-header-bg` token, which uses `var(--info-bg)`.

The Planned features navigation link opens the central `/cbt/planned-features`
page. Signed-in users can request features and upvote/downvote entries there;
the central API stores one vote per user and feature. Combined local development
uses isolated, in-memory feature and vote fixtures.

The Run Test workspace selector is hidden when Personal is the only choice.
Active organization memberships add workspace choices and make the selector visible.

The CBT home lede owns its composition in `(app)/product/marketing/CbtProduct.svelte`.
Corporate and the dashboard consume that source through `$cbt-marketing`, rather
than maintaining separate compositions. CBT also owns `CbtFeatures.svelte`,
`CbtPlans.svelte`, comparison data, and public plan metadata in that directory.
Corporate imports those components for its CBT routes. Edit product details in
CBT first; corporate supplies only its routing and host links. The waterfall image is imported from
`(app)/product/marketing/request-waterfall.png` and bundled by each host. It shows the
shared waterfall renderer populated with an actual Chromium 149 page load of
`https://app.corridora.ai/cbt` captured December 8, 2026. The image shows the first
requests from that 55-request capture; it is not a performance benchmark.

## Local preview pages and sample behavior

- `/cbt`: home and recent captures.
- `/cbt/run`: test setup and recent runs.
- `/cbt/agents`: agent capabilities and sample enrollment controls.
- `/cbt/results`: searchable results with list/grid layouts.
- `/cbt/results/sample-storefront-chrome`: sample performance report with
  Summary, All Metrics, Waterfall, Filmstrip & Video, Resources, Bottlenecks,
  Console, and Configuration tabs.
- `/cbt/upload`: ZIP selection and an explicit sample import preview.
- `/cbt/forwarding`: delivery states, controls, and attempt history.
- `/cbt/runs/sample-run-queued`: explicit sample capture progression.

The interface uses illustrative results and local interactions. It does not
connect to a Cross Browser Test (CBT) controller, execute real performance tests, enroll real
agents, read selected ZIP contents, or transmit uploaded files. Downloads contain
sample artifacts. The report components also accept the original captured artifact formats; recordings and filmstrips render when those artifacts are supplied.

Report tabs and result filters use URL state. The list/grid preference is saved
in browser storage; the current sample records reset on reload or with **Reset
Cross Browser Test (CBT) data**. Example empty and unavailable states use `_state=empty` and
`_state=error` on Cross Browser Test (CBT) subpages.

Run Test and location selection show a shared, centered, italic header:
**Registered users have Pro access throughout the beta, and test steps within the Pro
plan limits are free.** Test setup follows the header on Run Test.

Test step breakdown shows the calculated total steps in its header and is the
last subpanel inside Test setup and starts collapsed; invalid
charge settings expand it to show the error. Run test spans the width of the Extra
fieldset directly beneath it. Extra spans Test setup, with its checkboxes arranged
inline and wrapping as needed on narrow screens. Label help icons appear as superscripts.

Advanced settings uses the shared collapsible SubPanel component, starts
collapsed, and opens the appropriate tab when form validation finds an invalid
field. Expanded tab content stays in normal page flow at its natural height.

The General tab groups request/response body capture under Capture, Number of
runs and Enable debug logging under General, and Timeout and Filmstrip frame
rate under Timing. `TelescopeCaptureControls` renders these fields and the
Throttling fields, with bindings back to the managed form's state for validation,
step charging, and submission. Installed device profiles come from the location.

Request headers use the shared `DestinationHeaders` row editor with add/remove
controls and optional sensitive-value masking. Header rows remain in memory and
are converted to the existing header map only when validating a run.

The Authentication tab submits a form-encoded request to a login endpoint before each test.
Username/password field names and values align in one row on wide screens and
stack on smaller screens. Field-name descriptions appear as label tooltips.
Configure the username and password field names and values, endpoint, and HTTP method
(default POST). Capture as step 1 defaults on; disabling capture still charges one step
for each login request. Credentials remain in component memory and transient execution
settings and are omitted from reusable configuration and retained results. Additional
header and cookie exclusions use removable lists without autocomplete; Authentication
and Authorization headers are excluded automatically. Login cookies carry into the test.

The Requests tab groups headers under Request Headers, cookies and host overrides under Request, blocked domains and URL
substrings under Blocking, and response delays and their delivery method under
Delays. Request and response body capture are configured in General.

All Advanced settings fieldsets stack vertically, including General/Timing,
Viewport/Emulation, and Request/Blocks/Delays. Tab contents grow the page rather
than using an internal vertical scrollbar.

Results lists start with a Filters panel and omit the separate page heading.
The central Completed tab retains List/Grid views with a saved browser preference;
Failed and Pending remain lists. Both Completed layouts use the same 25-row page.
CBT page compositions omit duplicate page-heading banners. Test progress links each
completed child run with **View result** and provides **All results** for the current workspace.

## W3C Trace Context

Select **Advanced settings → General → Capture → W3C Trace Context** to
correlate a browser test with application traces. The local run form also
offers this checkbox. It starts unchecked and requires a Chromium-based browser.
Switching to Firefox or Safari clears the setting.

Enabling it sends `traceContext: true` with the test. The agent generates
`traceparent` and `tracestate` for requests to the tested origin, checks each
redirect and preserves existing trace headers. One trace ID covers both views
of a repeat-view test. A private report can link to the matching application
trace when the application records spans and the viewer has telemetry access.
This option works independently of the Playwright report.

## Optional Playwright report

Advanced settings → General → Capture includes **Include Playwright report**,
off by default, with the tooltip **Off by default. Capture the default Playwright report**.
It records a native Playwright trace of the existing browser session rather than
running the page a second time. One `playwright-trace.zip` covers the full test,
including scripted steps, repeat views and available failure diagnostics.

The final section in Insights is **Playwright report**. When the authorized
manifest includes the trace, it offers an inline viewer, a separate viewer tab,
and a download. Viewer assets are bundled from matching Playwright Core 1.61.1,
including its license and third-party notices; no trace is sent to external
hosting. The viewer iframe is created on request and removed when Insights is
inactive. A missing artifact stays unavailable. Traces follow the existing
system-administrator restriction for complete diagnostic artifacts and are not
included in public reports or ordinary account/anonymous artifact responses.

The trace keeps actions, screenshots and DOM snapshots. Request and response
payloads follow the separate capture-body switches, so omitted response bodies
can leave snapshot resources unavailable. Configured sensitive header and login
values are filtered before the ZIP is retained. Tracing adds capture overhead.
Deploy the version 5 agent/controller, central API and both web hosts together;
older capability versions cannot silently ignore this option. After building,
run `node --test __tests__/playwright-trace-http.integration.mjs` for the native
viewer and capture-control integration check.

## Result report components

The report implementation lives in `(app)/product/telescope`. Each host
provides its own shell, authenticated result data, history destination, and
optional trace link.

The eight report tabs mirror the diagnostic components from Telescope by Cloudflare while using
Corridora styles. `(app)/product/telescope/report` contains the shared artifact contract,
loader, timing diagram, resource inspection, distributions, console, media player,
and configuration view. The HAR waterfall remains the shared design-system
component, including request filters, connection phases, milestones, columns, and
request/header details.

The Waterfall tab adds a collapsed **Video and filmstrip** panel above the
requests. Expanding it pins a video/selected-frame preview on the left and a
horizontal filmstrip on the right within the waterfall's scroll area. Playback,
frame selection and the time slider move a shared red waterfall marker. Collapsing
pauses playback. Step recordings use their existing trimmed time origin and
display alignment uncertainty; unknown HAR alignment leaves the marker hidden.
This composition requires the design-system package containing `HarMediaWaterfall`;
release that package before deploying the updated report consumer.
After building, run `node --test __tests__/waterfall-media-http.integration.mjs`
from this package to check page/journey/missing-artifact report integration.

The report includes the two-track Navigation Timing diagram with selectable
legends and timestamp highlighting; server timing, user marks and measures; paint,
LCP candidates and layout-shift attribution; resource type/status/domain/protocol
filters and timing details; largest/longest/blocking requests and four
distributions; combined console severity filters; and scoped/full-session media
and downloads. Captured configuration hides credential fields, shows header and
argument counts, and redacts sensitive command arguments before display or copy.

The public `/preview/cbt/result` example offers Page load, Scripted journey,
and Missing artifacts variants. Journey step selection uses `?step=` and retains
the selected tab. Interaction steps show interval diagnostics rather than document
Core Web Vital ratings. Filmstrip artwork in the sample is clearly illustrative;
no video is manufactured when a recording is unavailable. Tab controls also
accept the `all-metrics`, `filmstrip-video`, and `config` query aliases from Telescope by Cloudflare.

A result can provide `artifacts: ReportArtifacts` with original `metrics.json`,
`resources.json`, `console.json`, `config.json`, HAR, and media URLs. `scenario`
and the `steps` map select one step's own capture. Alternatively, an
`artifactSource` supplies `baseUrl`, the trusted manifest's `files` list, and
optional `zipUrl`/`ratingUrl`. The browser loader requests only allowlisted files
under that base, derives root filmstrip times from the captured frame rate, and
uses explicit step media timestamps/alignment for journeys. The metadata/artifact
service must supply this manifest and authorize its own artifact endpoints; this
change does not create a result-storage backend or change Corridora's account
checks. Missing or unreadable artifacts remain unavailable rather than being
replaced with generated measurements.

When `ratingEnabled` is set, only an explicit safe rating permits report content.
Pending and unsafe results are gated during server rendering as well as in the
browser. A configured rating endpoint is polled with a bounded timeout. The
central API checks workspace access for account reports and current visibility
for public report and artifact reads.

### Legacy standalone browser history

The private standalone preview keeps illustrative captures and their inline
diagnostics in local storage. Once signed in on that standalone origin, account
results appear first and browser-only records follow. Locally saved reports are
labelled **Browser only**.

When previous runs exist, signup requires a **Yes, sync** or **No, keep them in
this browser** choice. The choice snapshots the selected run IDs and signup
email. A Yes is armed only after the matching emailed invitation is accepted;
the upload runs after login verifies the same account. A No keeps the records
locally.
The client rechecks persisted consent and the authenticated account for each
request, retains post-consent/new-tab runs, and clears only IDs acknowledged by a
verified import. Failures keep unsynced data and expose a retry action.

`/cbt/library-api` forwards fixed authenticated library paths, including
explicit history import, to Corridora's owner-scoped Cross Browser Test (CBT) API. Imports use
inline diagnostics only; external artifact URLs, browser-asserted ownership,
private host/runtime/configuration and trace assertions are excluded. Uploads
use the private R2 store under `<test_id>/<file>` after Corridora verifies the
user. The server verifies idempotent writes before the browser removes local
copies. The server-local controller requires login and retains its captures on
the execution host.

The generated Cross Browser Test (CBT) UI environment sets `BODY_SIZE_LIMIT=4M`, matching the
bounded history import request size. Custom adapter-node deployments should use
that value too. `npm run test:history:routes` checks the built app with an isolated
account/library fixture and Playwright, including persistence, Keep, matching
signup, account mismatch, partial failures and retry. No live service is used.

## Privacy and telemetry

Browser analytics uses the shared Freebin-style consent form. Privacy preferences
and revocation are available from Profile; managed locations link to the central
Profile, which links back to each location's preferences. Choices stay on
this origin and expire after 180 days. Client
navigation timings require the same current grant at observation and dispatch;
withdrawal aborts pending relay requests. A late grant never backfills the
document's earlier navigation. The relay also requires the explicit analytics
consent header. Server request telemetry and requested result/history operations
use their existing configuration and authorization.

An installed RUM controller must support `consentVersion >= 2`; the shared adapter
passes a live choice guard and expiry deadline to enforce validity at export.

## Shared managed configuration

The managed form composes design-system `TelescopeCaptureControls`,
`TelescopeAdvancedSettings`, script editor, CPU and quota controls. Requests and
Browser tabs supplement runs, throttling, scripting and bulk. Device profiles
come from bounded loopback health metadata; no controller token
or host details reach the browser. Private settings stay in component memory,
then the authenticated central queue, without browser-local persistence.

[Configuration reference](https://corridora.ai/docs/cbt/run-configuration)

## Run-location deployment archive

Build a location-specific bundle from the repository root. Supply the same
mount path to the gateway and runtime. Use operator-provided controller
settings and the gateway credential at runtime.

```sh
TELESCOPE_LOCAL_UI_BASE=/cbt/locations/example \
  npm run pack:run-location -w packages/web -- /absolute/path/ui.tar.gz
```

The archive contains the built UI, a production dependency manifest and lockfile,
and `Dockerfile.run-location` at its root. Build the container from the unpacked
archive with the pinned dependencies available in the registry. Pass the
location gateway credential at runtime through deployment configuration.

Before publication, Docker BuildKit can seed its npm cache with the two local
candidate archives. Their contents must match the integrity recorded in the
release lockfile. Run this from the unpacked release directory.

```sh
docker build -f Dockerfile.run-location -t cbt-run-location:local \
  --secret id=cbt-design-system,src=/absolute/path/corridora-design-system-0.1.1-rc.0.tgz \
  --secret id=cbt-waterfall,src=/absolute/path/corridora-waterfall-0.1.3.tgz .
```

## Step accounting

The configured deduction counts first views, repeat views, explicit scripted
navigations, authentication requests, and Lighthouse audits. Lighthouse defaults
to `first-step` per repetition and URL; `per-step` includes every navigation in
both views. Clicks and waits add steps only when they navigate, including soft
navigation. Additional observed navigations settle once on verified publication.
Bulk quotes multiply the configured charge by the URL count, but reserve no
units at intake. The API durable backlog admits/charges each URL separately in
24 acceptance-anchored hourly buckets, below ordinary queue priority. See
[bulk usage](../../../public-docs/docs/cbt/bulk-testing.md). Deploy the bulk SQL
migration and API before these UI controls. Managed locations need options
version 11 for W3C Trace Context.

## Native observations in private Insights

General → Capture adds **Native browser timings** and **Browser security checks**,
both off by default and gated on the current managed options version. The first submits
`browserTimings: {}`, the second `securityChecks: true`; saved/API/CLI structured
configuration retains independently selected passive timing options.

Private Insights loads bounded `browser-timings.json` / `security-audit.json`
through the existing authorized artifact path. Native rows preserve document and
activation clocks, selected-step overlaps, support/drop states and qualified lab
summaries. Cookie/policy review uses fixed guidance and value-free counts. Existing
Playwright report remains at the bottom. The new files are excluded from public
reports; unsupported schemas preserve the base report and authorized exports.

Observed lab INP/windowed blocking are separate from field INP and Lighthouse TTI
TBT. Generic indexed fields remain unavailable. The UI never treats missing input,
unsupported APIs or dropped coverage as a measured zero or security success.

## Scripted form journeys

A version 8 location enables Scripting with synchronized guided/text editors for
navigate/click/wait, fill/select/check and visible/exact-text assertions. Two-field
text commands use JSON pairs, for example `fill ["#email", "%email%"]`. Older
locations keep the tab unavailable. Secret parameters are masked in the editor
and execution values must be supplied again for new runs; literal field values
remain part of the saved journey. See the public scripted-journey guide for
capture privacy, bounded failures, repeat-view replay and navigation accounting.

## Field data and technology snapshots

The Insights panel can display configured central CrUX, Cloudflare BEACON and
passive technology snapshots. Dates, scope, revisions, metric counts and missing
coverage stay separate from native lab data. The panel and validator are shared
with Corridora. Download field and technology snapshots exports the authorized
view, including attribution; public views exclude technology versions/evidence.
No provider key enters this package and report opening queues no provider/browser
work. Central server configuration and migration are required; a standalone local
capture without those snapshots displays availability guidance.


Media follow-up adds measured navigation milestone jumps (including real zero),
64-button bounded filmstrips with full-range keyboard/touch scrolling, explicit
recording-ended behavior and recording replacement cleanup. Interval steps and
unknown media origins have no navigation jumps. Both hosts consume design-system
`1.1.0-rc.5`; publish the reviewed candidate or supply its verified tarball before
clean installation. No registry publication or deployed fleet acceptance is
established by local builds. Representative-run statistics remain separate.

Run `node --test __tests__/waterfall-media-http.integration.mjs` after building.
`node --test __tests__/media-playback-browser.integration.mjs` additionally requires
Chrome and FFmpeg; it serves only a disposable fixture, generates a silent test
pattern recording, and measures native/shared drift, heap retention, 20 capture
replacements and 2,400-frame/1,000-request interaction. Set `CBT_MEDIA_PERF_OUTPUT`
to retain its JSON measurements outside the repository.


## Native timing v2 navigation

Private Insights supports context/type filters, 50-row pagination through the
bounded dataset, local-clock selection, provenance details and retained opaque
resource links. Compatible media and bracketed clocks enable a one-time seek to
the red waterfall cursor. Unknown clocks remain local; changing tab/step clears
the request. Design-system rc.5 supports this seed with independent local controls.
The source candidate must be published or its reviewed tarball supplied before a
clean install; updating the lockfile is not publication.

`/preview/cbt/result?example=native&tab=insights` is explicitly illustrative;
`example=native-unmapped` exercises unknown clocks. After building, run
`node --test packages/web/__tests__/native-timing-report-http.integration.mjs`
from the root. Set `CBT_TIMING_REPORT_HOST=dashboard` to test the built sibling
Corridora host with the same assertions. These fixtures use local mock sessions,
not real results or live rollout evidence.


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
v2 fails import, and future v3+ stays opaque/private. Protocol 10 readers must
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

The explicitly illustrative security sample is
`/preview/cbt/result?example=security&tab=insights`. After both hosts are built,
run `node --test packages/web/__tests__/browser-security-report-http.integration.mjs`
from app.cbt; `CBT_TIMING_REPORT_HOST=dashboard` checks the sibling Corridora host.
These local mock sessions do not establish deployed authorization acceptance.


## Imported WebPageTest media

Both report hosts read strict `imported-media.json` and `imported-trace.json`
conversion-revision-2 projections. Supplied variable frame times and WPT percentages
are retained without assuming FPS or CBT RGB-difference equivalence. Filename-only
clocks remain unaligned; imported rendered MP4 plays independently in Filmstrip &
Video, never as an unknown-offset synchronized recording. A bounded private trace
table displays recognized complete events on a recorded main-frame navigation
clock; it does not create native performance metrics or application trace IDs.
These projections and imported media stay outside public artifact links.

`node --test __tests__/wpt-media-browser.integration.mjs` exercises the actual
report components in Chrome with owned synthetic, silent MP4 media (requires
local ffmpeg). The regular suite tests source-clock/percentage projections.

## Detailed audit and page Insights

The report retains validated indexed per-step summaries through account-library
and privacy projection. Insights selects only the requested step; it does not
substitute a different page when that step has no evidence. An authorized account
library report can explicitly load the API's bounded Lighthouse rule/node projection.
The shared evidence viewer renders captured strings as text and separates automated,
manual, unavailable and truncated outcomes. Raw audit files remain restricted.

This report uses design-system **1.1.0-rc.6**, pinned to the reviewed local archive's
exact registry URL/integrity. Publish those bytes before a clean registry install.
The central results UI provides metadata-only saved-cohort statistics and freshly
reauthorized exports; this package's results links continue routing to that host.


### Managed probe capabilities

A managed location reads its private central relay's `/cbt/location-capabilities`
projection for software device profiles, options version and audit readiness.
It no longer depends on a general-purpose controller health endpoint. Standalone
local development retains its local controller. The central database catalog owns
location visibility and metadata; relay environment settings supply transport only.
