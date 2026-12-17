# @corridora/crossbrowsertest.web

## 0.1.0

### Minor Changes

- 91bec9e: Allow anonymous managed browser tests with shared browser and network quotas, Turnstile verification, and private browser-owned report links.
- 5e112c5: Add endpoint authentication before browser tests, optional first-step capture, header and cookie exclusions, transient credentials, and one run unit per login request. Advertise managed options contract version 3.
- 7be26c4: Count managed usage in test steps, including repeat views and scripted soft and hard navigations. Add first-step or per-step Lighthouse auditing and matching deductions for repetitions and bulk URLs. Requires coordinated managed protocol version 4 deployment.

### Patch Changes

- 8ffde31: Group the capture controls with run settings, limit captures to three runs, disable the unfinished bulk authentication origin field, and refresh the marketing screenshot.
- ee17f43: Show compact timestamp, URL, browser and execution location information on every non-Summary report tab.
- 7ce9686: Pass public RUM configuration to the consent adapter so the configured browser agent loads asynchronously into the document head after analytics consent.
- 55a62a7: Run Lighthouse with the installed Chromium headless shell so pages produce paint timing. Enable audits on capable runners, display their additional run charge, and explain unsupported test settings before submission.
- 3d1aecf: Discover managed runner capabilities through its public loopback health endpoint without requiring controller credentials in the UI.
- 1697fb6: List Import WPT results as a planned feature in the local CBT preview.
- c44d90a: Remove the INP column from the saved results table.
- c1906cc: Use the shared responsive status pills so metric labels stay visible when space is tight.
- 9ee9a44: Show Test information and Screenshot as separate panels on the report Summary tab.
- b0bbf2f: Keep native development history fixtures out of the WebPageTest runs tab and report that local preview uploads are unavailable.

## 0.0.6

### Patch Changes

- f56867e: Link the shared corporate Privacy Policy from the footer and analytics preferences, clarifying that paid and preview data reuse needs a separate opt-in.

## 0.0.5

### Patch Changes

- c33a445: Let the active Advanced settings tab grow naturally and push the rest of the page down.
- a8bb54a: Fix the extracted General and Throttling controls: bind run and capture settings to the managed form, preserve installed device profiles, and keep body-capture controls in General.
- 3c213ed: Link run locations to the central Planned features page for feature requests and voting.

## 0.0.4

### Patch Changes

- 224a336: Add a repeating BETA background to test screens and identify CBT as beta in the product lede.
- ff0caf5: Use the shared CheckboxField tooltip hints and update the design-system package for superscript help and StatusBadge progress support.
- b4c69b9: Show a shared, centered, italic header on Run Test and location selection pages explaining that registered users have Pro access throughout the beta and runs within the Pro plan limits are free.
- 2499b62: Show the Lighthouse availability tooltip when hovering its checkbox or label.

## 0.0.3

### Patch Changes

- 97fc541: Use the shared collapsible subpanel for Run Test advanced settings.
- 97fc541: Use the dashboard blue wash token for CBT panel header backgrounds.
- df4c99d: Order Browser settings with Disable JavaScript first, followed by User Agent override, appended User Agent, Chrome flags, and Firefox preferences.
- 02cf65c: Keep the CBT product composition and waterfall asset in CBT, consumed directly by corporate and the dashboard.
- 7a193e6: Select supported Chrome flags from a searchable combobox and manage the configuration with removable pills. Language and color profile choices replace their previous values.
- 57e02fc: Move Run charges into a collapsed final Test setup subpanel and place the full-width Run test action directly under Extra.
- df0c047: Disable the Scripting and Bulk testing tabs and explain their availability with Coming soon tooltips.
- 9bf18a0: Cover Completed-only List/Grid switching, saved layout preference, comparison selection, pagination, and responsive grid cards in the local browser checks.
- 0b04f6b: Use the shared destination header row editor for CBT request headers.
- 39c2721: Preserve the development account when opening the demo and verify direct sample-report access without a separate demo sign-in.
- 34210bb: Handle repeated dev launches without duplicate servers and report occupied ports before starting either app.
- 05eeb57: Group CPU slowdown, Device, and Browser Network profile in an Emulation fieldset on the Throttling tab.
- fe631d2: Shorten the run setup URL label and group its extra options in a fieldset with tooltip help.

  Remove the agent package version and upload destination fields from the runs tab.

- cd7e70d: Explain filmstrip frames per second beside the Run Test frame rate control.
- 97fc541: Remove the redundant product eyebrow from the CBT home lede.
- 97fc541: Arrange Extra options inline across Test setup and raise label help icons to superscript positions.
- b93c52e: Place Viewport and Emulation beside each other on the Throttling tab, stacking them on narrow screens.
- 3538d1a: Show Run Test setup notes through Tooltip components beside their labels.
- 86971ed: Make the default development command serve the live site's central CBT pages and managed Run Test form with isolated local fixture data.
- 02cf65c: Own public CBT features, plans, comparison data, and plan metadata in product page components reused by corporate.
- 97fc541: Replace the home page's illustrative waterfall with a screenshot of recorded Chromium requests.
- 501e42f: Add a first/repeat-view development report and browser coverage for artifact caching, stable report tabs, header loading progress, per-page Insights, and journey capture details.
- f240b63: Move HTTP authentication to the top of Requests and show its controls without a nested panel.
- 97fc541: Group Requests options into Request, Blocks, and Delays fieldsets.
- dbbc408: Start the standalone results list with Filters and remove its separate page heading.
- 83f09c3: Simplify test progress navigation and remove duplicate page headings while preserving scoped result links.
- 213f97b: Add opt-in Test Results fixtures and browser checks for tabs, fixed choices, URL-only filtering, time ranges, 25-row pages, and private/public report sharing confirmation.
- 97fc541: Rename the run charge subpanel to Run count breakdown and show the calculated total runs in its header.
- 97fc541: Remove the separate page heading from Run Test.
- 21b0cda: Move Run charge below the setup options with Run test in its header, and style Advanced settings as a subpanel whose tabs retain the Throttling height.

  Refresh the design-system package from source revision 98052b4.

- 1a52b24: Use consistent vertical spacing throughout Test progress, including grouped runs.
- 437e8ba: Rename the run-count tab to Runs and group run count/debug logging under General and timeout/frame rate under Timing.
- f4030f2: Rename the run settings tab to #runs.
- 97fc541: Stack Advanced settings fieldsets vertically across Runs, Throttling, and Requests.
- Updated dependencies [ef0cd9f]
  - @corridora/waterfall@0.1.3

## 0.0.2

### Patch Changes

- cd08561: License Corridora CBT changes and all CBT packages under Apache-2.0 to match
  upstream Telescope. Update package metadata and bundled license files while
  preserving upstream attribution and third-party license notices.
- 32dd205: Expose a Node-safe Waterfall renderer, build npm tarballs automatically, and
  correct Corridora package names and CLI help. Update Cross Browser Test package
  documentation while preserving attribution to Telescope by Cloudflare.
- Updated dependencies [cd08561]
- Updated dependencies [32dd205]
- Updated dependencies [32dd205]
  - @corridora/waterfall@0.1.2
