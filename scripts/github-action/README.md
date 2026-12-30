# CBT GitHub Action

The root `action.yml` checks out the caller's repository, installs Node.js and the
application's npm dependencies, builds and starts the application, installs the
selected browsers, and captures the URL with Telescope. Each browser produces a
private report in the organization owning the supplied backend ingest key.
The default browser is the latest stable Google Chrome, installed with
Playwright's `--force` option. Other browser binaries match the action's locked
Playwright version. Use an Ubuntu runner; the default Chrome setup requires x64.

The action builds its own Telescope tools in an isolated runner-temporary
directory using this repository's lockfile. It skips package lifecycle scripts
for those tools and installs only the requested browsers. It does not require a
separately published agent package. Application dependencies still use the
configured install command, normally `npm ci`.

## Configure GitHub

In **Settings → Secrets and variables → Actions**, add:

| Setting | GitHub storage | Purpose |
| --- | --- | --- |
| `CORRIDORA_INGEST_KEY` | Secret | Active organization backend ingest key, the same credential used with `X-CORRIDORA-KEY`. RUM-purpose and query/API keys are not accepted. |
| `CORRIDORA_ORGANIZATION_ID` | Variable | Recommended organization UUID to catch a key from the wrong organization. Ownership is always derived from the key. |
| `CBT_URL` | Variable | Optional; defaults to `http://127.0.0.1:3000`. |
| `CBT_START_COMMAND` | Variable | Optional; defaults to `npm start`. Configure the app to listen at `CBT_URL`. |
| `CBT_BUILD_COMMAND` | Variable | Optional; defaults to `npm run build --if-present`. |
| `CBT_WORKING_DIRECTORY` | Variable | Optional monorepo directory; defaults to the repository root. |
| `CBT_BROWSERS` | Variable | Optional comma-separated browsers; defaults to `chrome`. |

Create a backend ingest key in the intended Corridora organization's collection
settings. Keys are write credentials: keep them in **Secrets**, not plain GitHub
variables. GitHub organization/environment secrets can scope which repositories
and branches receive the key. The key never needs permission to read reports or
enroll a managed agent. The optional organization ID cannot redirect ownership.

Copy [`examples/github-actions/cbt.yml`](../../examples/github-actions/cbt.yml)
to `.github/workflows/cbt.yml` in the application repository. Replace `@main`
with a reviewed full commit SHA for production use. The example runs on pushes
to `main` and manual dispatch. Run secret-bearing workflows only against trusted
code; do not use `pull_request_target` to execute an untrusted pull request.
Fork pull requests do not receive these secrets automatically.

```yaml
name: Browser performance
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  cbt:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: corridora/app.cross-browser-test@main
        id: cbt
        with:
          ingest-key: ${{ secrets.CORRIDORA_INGEST_KEY }}
          organization-id: ${{ vars.CORRIDORA_ORGANIZATION_ID }}
          url: http://127.0.0.1:3000
          start-command: npm start
          browsers: chrome
```

Checkout is included and does not persist the GitHub token. Set
`working-directory` for a package inside a monorepo. To capture a deployed URL,
set `start-server: 'false'` and configure `url`; an empty `install-command` or
`build-command` skips that command. A workflow's earlier checkout is not needed.

## Inputs and results

`browsers` accepts `chrome`, `chrome-beta`, `chromium`, `edge`, `firefox`, and
`webkit` (alias `safari`). WebKit on Linux is an engine test, not physical Safari
on an iPhone. Selected browsers run sequentially. A stable Chrome installation
can change between workflows; use recorded browser versions when comparing runs.

`node-version` defaults to `24` and must be at least 24. `wait-timeout` defaults
to 120 seconds; `test-timeout` defaults to 30,000 ms; `frame-rate` defaults to
1 FPS (range 1–10). `include-playwright-report: 'true'` opts into a native trace;
it is off by default and retains CBT's existing diagnostic access restrictions.
Telescope's local HTML report is included. Application commands and captures
finish before the upload step receives the ingest credential.

Set `trace-context: 'true'` under `with` to send W3C `traceparent` and
`tracestate` headers to the tested origin in Chrome, Chrome Beta, Chromium
and Edge. Each capture gets its own trace ID so you can match the private
CBT report to spans exported by your application. This option defaults to
`'false'` and works independently of `include-playwright-report`. Run Firefox
and WebKit in a separate action step with tracing disabled.

Uploads use HTTPS `POST https://ingest.corridora.ai/v1/cbt/captures` with raw ZIP
bytes and the backend ingest key. Redirects are rejected. Temporary failures
retry the same bytes up to three times; verified retries reuse the same report.
A success requires both verified storage and publication into organization
history. Private report links and the organization results list appear in the
GitHub job summary. Reports retain the workflow-reported repository and commit
for identifying the captured build; these fields are not a source-code attestation.
Sign in to an account with access to that organization.

| Output | Value |
| --- | --- |
| `result-url` | First verified private report, including `workspace=<organization-id>`. |
| `results-url` | Organization list at `https://corridora.ai/cbt/results?workspace=<organization-id>`. |
| `reports` | JSON array of all verified browser report receipts. |
| `report-path` | Runner-local ZIPs, `captures.json`, and upload `receipts.json`. |

Failed captures are uploaded when an intact partial archive exists; the workflow
still fails. Failed uploads fail the action and leave local ZIPs for the rest of
the job. CI captures run on the GitHub runner, so their conditions differ from
Corridora's managed locations. They use organization history/retention capacity
and do not schedule or consume managed browser execution steps. Reports start
private; ingest keys do not grant read access or public sharing.

The endpoint accepts up to 32 MiB compressed, 96 MiB expanded, and 2,000 entries.
The organization's and eligible key's ingest body limit can be lower. Reduce the
capture duration/frame rate or adjust the authorized key/plan configuration when
an upload returns 413. Native source manifests and every artifact digest must
match. The server does not fetch target URLs, execute captured HTML or trust
ownership fields in an archive.

## Validation and rollout

Build the agent, then run `npm run test:github-action`. Tests exercise real local
Chromium captures, process cleanup, credential separation, selected-browser
arguments, verified receipts and upload retries. The CI workflow runs them after
building Telescope.

Before a hosted rollout, deploy web-api with `/v1/cbt/captures`, reconcile the
exact-path ingest tunnel rule, and release the corporate `/cbt/results` redirect.
No database migration is required beyond the existing ingest keys and CBT result
index/deletion schema. Do not mark a workflow successful on a raw storage upload
without the API's verified, indexed receipt.
