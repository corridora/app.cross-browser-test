<script lang="ts">
  import DestinationHeaders from '@corridora/design-system/components/DestinationHeaders.svelte';
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
  import TextField from '@corridora/design-system/components/TextField.svelte';
  import TextAreaField from '@corridora/design-system/components/TextAreaField.svelte';
  import NumberField from '@corridora/design-system/components/NumberField.svelte';
  import SelectField from '@corridora/design-system/components/SelectField.svelte';
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';
  import Tooltip from '@corridora/design-system/components/Tooltip.svelte';
  import Combobox from '@corridora/design-system/components/Combobox.svelte';
  import FilterList from '@corridora/design-system/components/FilterList.svelte';
  import FormField from '@corridora/design-system/components/FormField.svelte';
  import TelescopeCpuOptions from './TelescopeCpuOptions.svelte';
  import { TELESCOPE_MAX_RUN_COUNT, TELESCOPE_MAX_VIEWPORT_DIMENSION, TELESCOPE_MAX_CPU_THROTTLE } from '../shared/telescope-run-options.ts';
  import { TELESCOPE_CONNECTIONS, type TelescopeDeviceProfile } from './telescope-capture-options.ts';
  import { addTelescopeChromeFlag, removeTelescopeChromeFlag, telescopeChromeFlagOptions, telescopeChromeFlags, traceContextHint, type TelescopeCaptureDraft } from './telescope-capture-controls.ts';
  let { draft = $bindable(), section, disabled = false, devices = [], illustrative = false,
    runCount = $bindable<number | undefined>(), timeout = $bindable<number | undefined>(),
    width = $bindable<number | undefined>(), height = $bindable<number | undefined>(),
    cpuThrottle = $bindable<number | undefined>(), cpuEmulationAvailable = true, frameRateMax = 10, nativeObservationsAvailable = true, traceContextAvailable = true }: {
    draft: TelescopeCaptureDraft; section: 'general' | 'throttling' | 'requests' | 'authentication' | 'browser' | 'scripting';
    disabled?: boolean; devices?: TelescopeDeviceProfile[]; illustrative?: boolean;
    runCount?: number; timeout?: number; width?: number; height?: number;
    cpuThrottle?: number; cpuEmulationAvailable?: boolean; frameRateMax?: number; nativeObservationsAvailable?: boolean; traceContextAvailable?: boolean;
  } = $props();
  const uid = $props.id();
  let excludedHeader = $state('');
  let excludedCookie = $state('');
  let flagSelection = $state('');
  let flagQuery = $state('');
  const selectedFlags = $derived(telescopeChromeFlags(draft.flags));
  const flagOptions = $derived(telescopeChromeFlagOptions(flagQuery, draft.flags));
  function addChromeFlag(flag: string) {
    if (disabled) return;
    draft.flags = addTelescopeChromeFlag(draft.flags, flag);
    flagSelection = '';
    flagQuery = '';
  }
</script>

<div class="capture-controls">
  {#if section === 'general'}
    <div class="runs-fields">
      <fieldset>
        <legend>Runs</legend>
        <div class="run-options">
          <NumberField label="Number of runs" bind:value={runCount} min={1} max={TELESCOPE_MAX_RUN_COUNT} required {disabled}/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Capture</legend>
        <div class="capture-options">
          <CheckboxField hintDisplay="tooltip" label="Capture request bodies" bind:checked={draft.captureRequestBodies} {disabled}
            hint="Off by default. Enable to store request payloads in private results. Bodies can contain sensitive values."/>
          <CheckboxField hintDisplay="tooltip" label="Capture response bodies" bind:checked={draft.captureResponseBodies} {disabled}
            hint="Off by default. Enable to store response content in private results. Bodies can contain sensitive values."/>
          <CheckboxField hintDisplay="tooltip" label="Visual completeness" bind:checked={draft.visualMetrics} {disabled} hint="Measure recorded visual progress after capture. Final-image stability and sampling determine available metrics."/>
          <CheckboxField hintDisplay="tooltip" label="Runtime charts" bind:checked={draft.browserTelemetry} {disabled} hint="Capture supported page CPU, bandwidth, main-thread and long-task samples. Scope and unavailable collectors are recorded."/>
          <CheckboxField hintDisplay="tooltip" label="Native browser timings" bind:checked={draft.nativeTimings} disabled={disabled || !nativeObservationsAvailable} hint="Off by default. Capture supported main-document interaction, element, animation-frame, SPA and lifecycle observations. Lab summaries retain coverage limits."/>
          <CheckboxField hintDisplay="tooltip" label="Browser security checks" bind:checked={draft.securityChecks} disabled={disabled || !nativeObservationsAvailable} hint="Off by default. Review observed response policies, accepted cookie attributes, mixed content and CSP violations. Findings are private and do not prove exploitability."/>
          <CheckboxField hintDisplay="tooltip" label="W3C Trace Context" bind:checked={draft.traceContext}
            disabled={disabled || !traceContextAvailable} hint={traceContextHint}/>
          <CheckboxField hintDisplay="tooltip" label="Include Playwright report" bind:checked={draft.includePlaywrightReport} {disabled}
            hint="Off by default. Capture the default Playwright report"/>
          <CheckboxField hintDisplay="tooltip" label="Enable debug logging" bind:checked={draft.debug} {disabled} hint="Configuration credentials are excluded from debug logs."/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Timing</legend>
        <div class="run-options">
          <NumberField label="Timeout" bind:value={timeout} min={1} max={120} unit="seconds" required {disabled}/>
          <NumberField hintDisplay="tooltip" label="Filmstrip frame rate" bind:value={draft.frameRate} min={1} max={frameRateMax} unit="FPS" required {disabled}
            hint="Number of still images extracted per second of recorded video for the filmstrip. 1 FPS means one image per second; 10 FPS means one every 100 milliseconds. Higher values show finer detail and create larger results."/>
        </div>
      </fieldset>
    </div>
  {:else if section === 'throttling'}
    <div class="throttling-fields">
      <fieldset>
        <legend><span class="legend-help">Viewport <Tooltip content="Each dimension overrides the device profile or browser default independently." label="About Viewport"/></span></legend>
        <div class="viewport-fields">
          <NumberField label="Width" bind:value={width} min={1} max={TELESCOPE_MAX_VIEWPORT_DIMENSION} unit="px" {disabled}/>
          <NumberField label="Height" bind:value={height} min={1} max={TELESCOPE_MAX_VIEWPORT_DIMENSION} unit="px" {disabled}/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Emulation</legend>
        <div class="emulation-fields">
          <TelescopeCpuOptions bind:value={cpuThrottle} available={cpuEmulationAvailable} max={TELESCOPE_MAX_CPU_THROTTLE} {disabled}/>
          <SelectField hintDisplay="tooltip" label="Emulated device" bind:value={draft.device} {disabled}
            options={[{ value: '', label: 'Browser default' }, ...devices.map(device => ({ value: device.name, label: `${device.name} · ${device.width} × ${device.height}` }))]}
            hint={illustrative ? 'Illustrative Playwright profiles. Emulation does not use a physical device.' : 'Installed Playwright profiles. Safari uses WebKit on Linux; emulation does not use a physical device.'}/>
          <SelectField hintDisplay="tooltip" label="Browser Network profile" bind:value={draft.connectionType} {disabled}
            options={[{ value: '', label: 'No throttling' }, ...TELESCOPE_CONNECTIONS.map(value => ({ value, label: value.toUpperCase() }))]}
            hint="Chromium browser emulation. Host CPU and RAM budgets are managed by the location."/>
        </div>
      </fieldset>
    </div>
  {:else if section === 'authentication'}
    <CheckboxField label="Use endpoint authentication" bind:checked={draft.authEnabled} {disabled}/>
    <p>Username and password will not be stored in configuration or persisted in results. Each HTTP authentication request counts as one run.</p>
    <TextField label="Login endpoint" bind:value={draft.loginEndpoint} disabled={disabled || !draft.authEnabled} required={draft.authEnabled} autocomplete="off" placeholder="https://example.com/login"/>
    <div class="authentication-fields">
      <TextField hintDisplay="tooltip" label="Username field/selector" bind:value={draft.usernameField} disabled={disabled || !draft.authEnabled} required={draft.authEnabled} autocomplete="off" hint="Form field name submitted to the login endpoint."/>
      <TextField label="Username" bind:value={draft.username} disabled={disabled || !draft.authEnabled} required={draft.authEnabled} autocomplete="off"/>
      <TextField hintDisplay="tooltip" label="Password field/selector" bind:value={draft.passwordField} disabled={disabled || !draft.authEnabled} required={draft.authEnabled} autocomplete="off" hint="Form field name submitted to the login endpoint."/>
      <TextField label="Password" type="password" bind:value={draft.password} disabled={disabled || !draft.authEnabled} required={draft.authEnabled} autocomplete="off" revealable/>
    </div>
    <SelectField label="HTTP method" bind:value={draft.loginMethod} disabled={disabled || !draft.authEnabled} options={['POST', 'PUT', 'PATCH', 'DELETE'].map(value => ({ value, label: value }))}/>
    <CheckboxField label="Capture as step 1" bind:checked={draft.captureLogin} disabled={disabled || !draft.authEnabled} hint="Include login results as the first step. Username and password will not be stored or persisted."/>
    <p>The Authentication header is already excluded. Authorization is also excluded.</p>
    <TextField label="Header to exclude from capture" bind:value={excludedHeader} {disabled} autocomplete="off"/>
    <ButtonGroup label="Add excluded header" align="start" compact><button type="button" disabled={disabled || !excludedHeader.trim() || draft.excludeHeaders.length >= 50} onclick={() => { draft.excludeHeaders = [...new Set([...draft.excludeHeaders, excludedHeader.trim().toLowerCase()])]; excludedHeader = ''; }}>Add header</button></ButtonGroup>
    <FilterList label="Headers excluded from capture" emptyLabel="No additional headers excluded" filters={draft.excludeHeaders.map(name => ({ key: name, label: name, value: 'Excluded' }))} {disabled} onRemove={name => draft.excludeHeaders = draft.excludeHeaders.filter(item => item !== name)}/>
    <TextField label="Cookie to exclude from capture" bind:value={excludedCookie} {disabled} autocomplete="off"/>
    <ButtonGroup label="Add excluded cookie" align="start" compact><button type="button" disabled={disabled || !excludedCookie.trim() || draft.excludeCookies.length >= 50} onclick={() => { draft.excludeCookies = [...new Set([...draft.excludeCookies, excludedCookie.trim()])]; excludedCookie = ''; }}>Add cookie</button></ButtonGroup>
    <FilterList label="Cookies excluded from capture" emptyLabel="No cookies excluded" filters={draft.excludeCookies.map(name => ({ key: name, label: name, value: 'Excluded' }))} {disabled} onRemove={name => draft.excludeCookies = draft.excludeCookies.filter(item => item !== name)}/>
  {:else if section === 'requests'}
    <div class="request-fields">
      <fieldset>
        <legend>Request Headers</legend>
        <div class="request-headers">
          <div class="header-label">Request headers<Tooltip label="About request headers" content="Sent to the tested website. Sensitive headers are used during the test and omitted from stored results."/></div>
          <DestinationHeaders label="Request headers" bind:rows={draft.headers} {disabled} maxHeaders={50}/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Request</legend>
        <div class="request-options">
          <TextAreaField hintDisplay="tooltip" label="Cookies (JSON)" bind:value={draft.cookies} {disabled} placeholder={'[{"name":"preference","value":"compact"}]'} hint="Omitted cookie scope uses each target URL."/>
          <TextAreaField hintDisplay="tooltip" label="Host overrides (JSON)" bind:value={draft.overrideHost} {disabled} placeholder={'{"www.example.com":"staging.example.org"}'} hint="Public DNS hostnames only. Managed address restrictions still apply."/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Blocking</legend>
        <div class="request-options">
          <TextAreaField hintDisplay="tooltip" label="Domains" bind:value={draft.blockDomains} {disabled} hint="Exact hostnames to block, separated by commas or new lines."/>
          <TextAreaField hintDisplay="tooltip" label="URLs" bind:value={draft.block} {disabled} hint="Request URL substring matches to block, separated by commas or new lines."/>
        </div>
      </fieldset>
      <fieldset>
        <legend>Delays</legend>
        <div class="request-options">
          <TextAreaField hintDisplay="tooltip" label="Response delays (JSON)" bind:value={draft.delay} {disabled} placeholder={'{".css$":2000,".js$":5000}'} hint="Bounded regular expressions mapped to milliseconds, up to 30000. No regex groups or backreferences."/>
          <SelectField hintDisplay="tooltip" label="Delay method" bind:value={draft.delayUsing} {disabled} options={[{ value: 'continue', label: 'Continue · delay before request continues' }, { value: 'fulfill', label: 'Fulfill · delay delivering the fetched response' }]}/>
        </div>
      </fieldset>
    </div>
  {:else if section === 'browser'}
    <CheckboxField hintDisplay="tooltip" label="Disable JavaScript" bind:checked={draft.disableJS} {disabled}/>
    <TextField hintDisplay="tooltip" label="User Agent override" bind:value={draft.userAgent} {disabled} maxlength={2048}/>
    <TextField hintDisplay="tooltip" label="Append to browser User Agent" bind:value={draft.agentExtra} {disabled} maxlength={2048} hint="Takes precedence over the override. Tokens: %TESTID%, %RUN%, %CACHED%, %VERSION%."/>
    <div class="chrome-flags">
      <FormField id={`${uid}-chrome-flags`} label="Chrome flags" hintDisplay="tooltip"
        hint="Search supported flags and select one to add it to the configuration. Enter --lang= followed by a language value for another language. Selecting a new language or color profile replaces its previous value.">
        <Combobox id={`${uid}-chrome-flags`} label="Chrome flags" showLabel={false} bind:value={flagSelection} bind:query={flagQuery}
          options={flagOptions} {disabled} placeholder="Search and add a Chrome flag…" onchange={addChromeFlag}/>
      </FormField>
      <FilterList label="Chrome flag configuration" emptyLabel="No Chrome flags selected"
        filters={selectedFlags.map(flag => ({ key: flag, label: flag, value: 'Enabled' }))} {disabled}
        onRemove={flag => { draft.flags = removeTelescopeChromeFlag(draft.flags, flag); }}/>
    </div>
    <TextAreaField hintDisplay="tooltip" label="Firefox preferences (JSON)" bind:value={draft.firefoxPrefs} {disabled} placeholder={'{"network.trr.mode":2}'} hint="Firefox only. Supported preferences cover TRR mode, tracking protection, disk/memory cache, accepted languages and color scheme."/>
  {:else}
    <Panel title="Variables" variant="nested" subtitle="Script built-ins: %URL%, %HOST%, %ORIGIN%, %TEST_ID%. Use %% for a literal percent sign. Named parameters use %name%.">
      {#each draft.parameters as parameter, index}
        <div class="parameter">
          <TextField hintDisplay="tooltip" label="Parameter name" bind:value={parameter.name} {disabled} maxlength={64}/>
          <SelectField hintDisplay="tooltip" label="Parameter type" bind:value={parameter.type} {disabled} options={['string', 'number', 'boolean'].map(value => ({ value, label: value }))}/>
          <TextField hintDisplay="tooltip" label="Parameter value" type={parameter.secret ? 'password' : 'text'} bind:value={parameter.value} {disabled} maxlength={1024} autocomplete="off"/>
          <CheckboxField hintDisplay="tooltip" label="Secret value" bind:checked={parameter.secret} {disabled}/>
          <ButtonGroup label="Parameter actions" align="start" compact><button type="button" {disabled} onclick={() => draft.parameters.splice(index, 1)}>Remove parameter</button></ButtonGroup>
        </div>
      {/each}
      <ButtonGroup label="Add a parameter" align="start" compact><button type="button" disabled={disabled || draft.parameters.length >= 25} onclick={() => draft.parameters.push({ name: '', type: 'string', value: '', secret: false })}>Add parameter</button></ButtonGroup>
    </Panel>
    <Panel title="Custom metrics" variant="nested" subtitle="Collected after native measurements. Metric code runs only in the test browser, with a two-second deadline and a 16 KiB output limit per metric. No extra test steps. Outputs remain private.">
      <CheckboxField hintDisplay="tooltip" label="Collect custom metrics" bind:checked={draft.metricsEnabled} {disabled}/>
      {#if draft.metricsEnabled}
        {#each draft.customMetrics as metric, index}
          <Panel title={`Metric ${index + 1}`} variant="nested">
            <div class="fields">
              <TextField hintDisplay="tooltip" label="Metric ID" bind:value={metric.id} {disabled} required maxlength={64}/>
              <TextField hintDisplay="tooltip" label="Metric name" bind:value={metric.name} {disabled} required maxlength={120}/>
              <NumberField hintDisplay="tooltip" label="Definition revision" bind:value={metric.revision} min={1} max={1000000} required {disabled}/>
              <SelectField hintDisplay="tooltip" label="Value type" bind:value={metric.type} {disabled} options={['number', 'boolean', 'string', 'json'].map(value => ({ value, label: value }))}/>
              <TextField hintDisplay="tooltip" label="Unit" bind:value={metric.unit} {disabled} maxlength={32} placeholder="Optional"/>
              <SelectField hintDisplay="tooltip" label="Collection" bind:value={metric.kind} {disabled} options={[{ value: 'user-timing', label: 'User Timing mark or measure' }, { value: 'page-value', label: 'Page property' }, { value: 'javascript', label: 'Browser JavaScript' }]}/>
              <SelectField hintDisplay="tooltip" label="Metric scope" bind:value={metric.scope} {disabled} options={[{ value: 'view', label: 'End of each view' }, { value: 'step', label: 'Each journey step' }]}/>
            </div>
            <TextAreaField hintDisplay="tooltip" label={metric.kind === 'javascript' ? 'Browser JavaScript (return a value)' : metric.kind === 'user-timing' ? 'Timing entry name' : 'Page property path'} bind:value={metric.source} {disabled} required maxlength={8192}
              hint={metric.kind === 'javascript' ? 'Use parameters.name for typed parameters. Network work and WPT data objects are unavailable. Example: return document.querySelectorAll("img").length;' : ''}/>
            <ButtonGroup label="Metric actions" align="start" compact><button type="button" {disabled} onclick={() => draft.customMetrics.splice(index, 1)}>Remove metric</button></ButtonGroup>
          </Panel>
        {/each}
        <ButtonGroup label="Add a metric" align="start" compact><button type="button" disabled={disabled || draft.customMetrics.length >= 20} onclick={() => draft.customMetrics.push({ id: `metric_${draft.customMetrics.length + 1}`, name: 'Custom metric', revision: 1, type: 'number', unit: '', kind: 'user-timing', source: '', scope: 'view' })}>Add metric</button></ButtonGroup>
      {/if}
    </Panel>
  {/if}
</div>

<style>
  .capture-controls, .parameter, .request-options, .runs-fields, .run-options, .throttling-fields, .emulation-fields, .viewport-fields, .capture-options { display: grid; gap: var(--space-4); min-width: 0; }
  .runs-fields, .throttling-fields { grid-template-columns: minmax(0, 1fr); align-items: start; }
  .viewport-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .legend-help { display: inline-flex; align-items: center; gap: var(--space-2); }
  .request-headers { display: grid; gap: var(--space-2); min-width: 0; }
  .chrome-flags { display: grid; gap: var(--space-2); min-width: 0; }
  .header-label { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-control); }
  .fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
  .authentication-fields { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: end; gap: var(--space-4); min-width: 0; }
  .request-fields { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: var(--space-4); }
  fieldset { min-width: 0; margin: 0; padding: var(--space-3); border: 1px solid var(--line); border-radius: var(--radius); }
  legend { padding-inline: var(--space-1); color: var(--ink); font-size: var(--font-size-ui); font-weight: 600; }
  .parameter { border-block-end: 1px solid var(--line); padding-block: var(--space-3); }
  button { justify-self: start; }
  @media (max-width: 1000px) { .authentication-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 650px) { .fields, .viewport-fields, .authentication-fields { grid-template-columns: 1fr; } }
</style>
