# @corridora/cross-browser-test.agent

## 1.4.0

### Minor Changes

- ab83d2d: Capture bounded browser/runtime provenance, heap and DOM gauges, rendering counters,
  document segments, lifecycle snapshots and collection overhead. Preserve legacy
  telemetry readers, safe public projections and private static exports. Consume the
  shared runtime diagnostics candidate for aligned reports.
- bb8433e: Add opt-in W3C Trace Context for Chromium-based tests, including the CLI, GitHub Action and managed options protocol 11. Send trace headers only to the tested origin and link the trace ID to private results.
- 07c3052: Add contract v6 optional visual-progress and runtime collectors, bounded manifest artifacts, explicit software device snapshots and versioned mobile layouts. Start fresh managed forms with conservative Android/network settings and plan-aware filmstrip cadence, and show measured visual percentages and scoped runtime charts in reports. Integrate synchronized media controls from design-system 1.1.0-rc.2; preserve legacy omitted API/CLI defaults and explicit device-fidelity limits.
- 5e112c5: Add endpoint authentication before browser tests, optional first-step capture, header and cookie exclusions, transient credentials, and one run unit per login request. Advertise managed options contract version 3.
- b9fc412: Add a capture-only probe entry point with a bounded local handoff and no central execution credentials.
- 3d1807b: Add managed protocol 9 native timing v2 with matched SPA paint histories, qualified activation windows, bounded attribution and explicitly selected frame/worker/annotation/container/profile/video modules. Retain v1 readers, private transport and default-off capture. Add filtered paginated Insights with clock-qualified navigation to the waterfall/media cursor and reproducible lifecycle/overhead qualification.
- 5e762c3: Add contract v7 optional native main-document timing collectors and passive browser security review. Preserve document/activation evidence, qualify lab interaction and blocking summaries, validate private sidecars across local/managed/CI delivery, and expose observations in private Insights and static reports. Add off-by-default GitHub Action inputs and retain compatible omitted-option behavior.
- bf5d8a8: Add managed protocol 10 and private passive-security artifact v2 with bounded policy-list parsing, explicit third-party/SRI/service-worker/storage-name modules, stable rule fingerprints and retained suppressions. Preserve boolean defaults, v1 readers and public exclusion; add offline compatible-snapshot comparison and post-measurement overhead/lifecycle qualification. No active scanning, storage values or provider requests are enabled.
- 9705ce2: Add an off-by-default Include Playwright report capture option, native full-session
  trace delivery and a bundled Playwright Trace Viewer section at the end of Insights.
  Preserve body/credential exclusions and existing diagnostic artifact access rules;
  coordinate the managed option protocol version 5 rollout with the central API.
- 9cfa447: Add declarative fill, select, checkbox, visible and exact-text assertion actions with bounded measured execution, partial failure reports and synchronized guided/text editors. Gate hosted scripting on option contract version 8 and protect marked secret parameters in transient execution, capture filtering and reusable definitions.
- 7be26c4: Count managed usage in test steps, including repeat views and scripted soft and hard navigations. Add first-step or per-step Lighthouse auditing and matching deductions for repetitions and bulk URLs. Requires coordinated managed protocol version 4 deployment.

### Patch Changes

- 7a16683: Interrupt in-flight custom metrics on cancellation, quarantine timed-out code,
  preserve explicit document/crash outcomes and private secret redaction, and record
  bounded evaluation/capability evidence. Validate scalar type/status claims in
  report readers without executing saved or imported definitions.
- 55a62a7: Run Lighthouse with the installed Chromium headless shell so pages produce paint timing. Enable audits on capable runners, display their additional run charge, and explain unsupported test settings before submission.
- 1a43ae4: Reject ambiguous loopback addresses and noncanonical paths before launching a managed capture.
- 2cab233: Align the HAR page start and load milestones with the trimmed video for calibrated single-page tests. Sample page and journey filmstrips at or before each timestamp so frames never show later content.
- 5e955f0: Reject ambiguous identical visual endpoints, suppress completion for significant reverse changes, and reject missing/reordered filmstrip sequences before decoding. Preserve the RGB-difference-v1 definition and recorded timestamps.
- 233998b: Retain explicit first/repeat cache observations and add private bounded Lighthouse evidence with scoped report integration.

## 1.3.0

### Minor Changes

- 4092eb9: Make request and response body capture opt-in and omit explicitly sensitive headers from saved configuration, HAR artifacts, and capture archives while preserving them for browser execution.

## 1.2.2

### Patch Changes

- cd08561: License Corridora CBT changes and all CBT packages under Apache-2.0 to match
  upstream Telescope. Update package metadata and bundled license files while
  preserving upstream attribution and third-party license notices.
- 32dd205: Add Corridora repository, homepage, and issue metadata for npm releases. Fix
  agent lint checks while preserving capture cleanup and workspace lock errors.
- 32dd205: Expose a Node-safe Waterfall renderer, build npm tarballs automatically, and
  correct Corridora package names and CLI help. Update Cross Browser Test package
  documentation while preserving attribution to Telescope by Cloudflare.
- bc7a778: Allow the separate Lighthouse Chromium process to start when running as root,
  matching the existing capture browser policy. Keep sandboxing enabled for
  non-root users.

This fork retains the release history of upstream
[Telescope by Cloudflare](https://github.com/cloudflare/telescope). Entries below
that link to the Cloudflare repository describe upstream releases and authors.

## 1.2.1

### Patch Changes

- [#336](https://github.com/cloudflare/telescope/pull/336) [`db626bf`](https://github.com/cloudflare/telescope/commit/db626bf5eb3f5e349cb088b529e626c07a41c038) Thanks [@sufian-cf](https://github.com/sufian-cf)! - Bump adm-zip to ^0.6.0 to fix CVE-2026-39244, where a crafted archive declaring
  a huge uncompressed size could force an unbounded Buffer.alloc and exhaust
  memory.

  Also bumps ejs to ^6.0.1 and eslint to ^10.7.0 to clear a transitive
  brace-expansion advisory.

## 1.2.0

### Minor Changes

- [#310](https://github.com/cloudflare/telescope/pull/310) [`9e7f91e`](https://github.com/cloudflare/telescope/commit/9e7f91eb313a20748066daa2ce4aa2bf425e3e72) Thanks [@ozcoder](https://github.com/ozcoder)! - Fetch priority support, added chromium to browser options.

## 1.1.1

### Patch Changes

- [#291](https://github.com/cloudflare/telescope/pull/291) [`815eb9e`](https://github.com/cloudflare/telescope/commit/815eb9e13779dc86ba075d1b6395a308982ff07e) Improvements to CLI parameters

## 1.1.0

### Minor Changes

- [#255](https://github.com/cloudflare/telescope/pull/255) [`80866c1`](https://github.com/cloudflare/telescope/commit/80866c117cff3bd285bf282fbb41dbe3a6d1240f) Initial public release of upstream @cloudflare/telescope.
  - Cross-browser performance testing CLI built on Playwright
  - Programmatic API via `Telescope` class and `launchTest()`
  - HAR, Web Vitals, screenshots, filmstrip, and video collection
  - HTML report generation via the `processors/` entry point
