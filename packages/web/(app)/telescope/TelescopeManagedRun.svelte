<script lang="ts">
  import TelescopeBulkList from '../../src/lib/host/TelescopeBulkList.svelte';
  import TelescopeBulkProgress from '../../src/lib/host/TelescopeBulkProgress.svelte';
  import {bulkAllowance,bulkUrlLines,CBT_BULK_ALLOWANCE_MESSAGE,CBT_BULK_POLICY_MESSAGE,readBulkProgress} from '../../src/lib/shared/telescope-bulk.ts';
  import SignupSecurityCheck from './SignupSecurityCheck.svelte';
  import { goto } from '$app/navigation';
  import { base } from '$app/paths';
  import { page } from '$app/state';
  import AuthFeedback from '@corridora/design-system/components/AuthFeedback.svelte';
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
  import Panel from '@corridora/design-system/components/Panel.svelte';
  import SelectField from '@corridora/design-system/components/SelectField.svelte';
  import StatusBadge from '@corridora/design-system/components/StatusBadge.svelte';
  import TextField from '@corridora/design-system/components/TextField.svelte';
  import TelescopeBulkOptions from '../../src/lib/host/TelescopeBulkOptions.svelte';
  import TelescopeAdvancedSettings from '../../src/lib/host/TelescopeAdvancedSettings.svelte';
  import TelescopeRunChecks from '../../src/lib/host/TelescopeRunChecks.svelte';
  import TelescopeRunCharge from '../../src/lib/host/TelescopeRunCharge.svelte';
  import TelescopeRunAllowance from '../../src/lib/host/TelescopeRunAllowance.svelte';
  import TelescopePublicResultLink from '../../src/lib/host/TelescopePublicResultLink.svelte';
  import TelescopeScriptEditor from '../../src/lib/host/TelescopeScriptEditor.svelte';
  import TelescopeWorkspaceSelect from '../../src/lib/host/TelescopeWorkspaceSelect.svelte';
  import { supportsTelescopeTraceContext, TELESCOPE_OPTIONS_VERSION } from '../../src/lib/host/telescope-capture-options.ts';
  import TelescopeCaptureControls from '../../src/lib/host/TelescopeCaptureControls.svelte';
  import TelescopeQuickSettings from '../../src/lib/host/TelescopeQuickSettings.svelte';
  import { createTelescopeCaptureDraft, parseTelescopeCaptureDraft } from '../../src/lib/host/telescope-capture-controls.ts';
  import { TELESCOPE_RESULTS_PATH, telescopeResultHref } from '../../src/lib/host/experience-telescope.ts';
  import { TELESCOPE_TENANT_HEADER, telescopeWorkspaceHref } from '../../src/lib/host/telescope-workspace.ts';
  import {
    TELESCOPE_MAX_CPU_THROTTLE,
    TELESCOPE_MAX_RUN_COUNT,
    TELESCOPE_MAX_SCRIPT_STEPS,
    TELESCOPE_MAX_STEP_VALUE_LENGTH,
    TELESCOPE_MAX_VIEWPORT_DIMENSION,
    formatTelescopeScriptText,
    parseTelescopeCaptureSettings,
    parseTelescopeScriptSteps,
    parseTelescopeScriptText,
    supportsTelescopeCpuThrottle,
    telescopeRunCharge,
    type TelescopeScriptStep,
  } from '../../src/lib/shared/telescope-run-options.ts';
  import { telescopeLocationHref } from '../../src/lib/location-paths.ts';

  const runStatusLabels = {
    scheduled: 'Scheduled', running: 'Running', passed: 'Completed', failed: 'Failed', cancelled: 'Cancelled',
  } as const;
  type Publication = { status: 'pending' } | { status: 'saved'; resultId?: string; isPublic?: boolean };
  type Run = {
    id: string;
    status: keyof typeof runStatusLabels;
    url: string;
    browser: string;
    name: string | null;
    createdAt: string;
    cancelRequested: boolean;
    publication?: Publication;
    publicResult?: boolean;
    runNumber?: number;
    repeatView?: boolean;
  };
  type QuotaWindow = { limit: string | null; used: number; resetsAt: string };
  type Quota = { daily: QuotaWindow; monthly: QuotaWindow; maxFrameRate?: number };
  type RunResponse = { run: Run; runs?: Run[]; quota?: Quota };

  class RunRequestError extends Error {
    readonly status: number;
    readonly retryAfter: number;
    readonly quota?: Quota;

    constructor(message: string, status: number, retryAfter: number, quota?: Quota) {
      super(message);
      this.status = status;
      this.retryAfter = retryAfter;
      this.quota = quota;
    }
  }

  let { id = '' }: { id?: string } = $props();
  const anonymous = $derived(!page.data.session);
  const systemAdmin = $derived(page.data.session?.user.is_system_admin === true && !page.data.session?.demo_mode);
  let challengeToken = $state('');
  let challengeVersion = $state(0);
  let target = $state('');
  let bulkText = $state('');
  let bulkEnabled=$state(false),bulkAuthEnabled=$state(false),bulkUsername=$state(''),bulkPassword=$state(''),bulkAuthOrigin=$state('');
  const deferredProgress=$derived(page.url.searchParams.get('bulk')==='1');
  const bulkRows=$derived(bulkUrlLines([target,...bulkText.split(/\r\n?|\n/)].join('\n')));

  const bulkUrls = $derived(bulkText.split(/\r?\n/).map(url => url.trim()).filter(Boolean));
  const bulkCount = $derived(bulkEnabled ? bulkRows.length : 1);
  const batchProgress = $derived(page.url.searchParams.get('batch') === '1');
  let publicResult = $state(false);
  let name = $state('');
  let browser = $state<string>('chrome');
  let captureDraft = $state(createTelescopeCaptureDraft());
  let quota = $state<Quota>();
  const frameRateMax = $derived(Math.max(1, Math.min(60, quota?.maxFrameRate ?? 1)));
  const agent = $derived(page.data.managedAgent);
  const nativeObservationsAvailable = $derived((agent.optionsVersion ?? 0) >= TELESCOPE_OPTIONS_VERSION);
  const effectiveBrowser = $derived(browser);
  const traceContextAvailable = $derived((agent.optionsVersion ?? 0) >= TELESCOPE_OPTIONS_VERSION && supportsTelescopeTraceContext(effectiveBrowser));
  $effect(() => { if (!traceContextAvailable) captureDraft.traceContext = false; });
  const extended = $derived(parseTelescopeCaptureDraft(captureDraft, effectiveBrowser));
  const browsers = $derived(page.data.localBrowsers as { value: string; label: string }[]);
  const browserAvailable = $derived(browsers.some(option => option.value === effectiveBrowser));
  let timeout = $state<number | undefined>(30);
  let runCount = $state<number | undefined>(1);
  let repeatView = $state(false);
  let lighthouse = $state(false);
  let lighthouseMode = $state<"first-step" | "per-step">("first-step");
  const lighthouseAvailable = $derived(agent.lighthouse === true);
  $effect(() => { if (!lighthouseAvailable) lighthouse = false; });
  const lighthouseError = $derived(lighthouse && extended.options &&
    (extended.options.loginRequest || extended.options.auth || extended.options.cookies?.length || extended.options.headers ||
      extended.options.device || extended.options.flags?.length || extended.options.block?.length ||
      extended.options.blockDomains?.length || extended.options.overrideHost || extended.options.delay)
    ? 'Lighthouse requires an unauthenticated starting page without device profiles, custom browser flags, or request modifications.' : '');
  let width = $state<number>();
  let height = $state<number>();
  let cpuThrottle = $state<number | undefined>(1);
  const cpuEmulationAvailable = $derived(supportsTelescopeCpuThrottle(effectiveBrowser));
  const viewportSettings = $derived(parseTelescopeCaptureSettings({ width, height }, effectiveBrowser));
  const cpuSettings = $derived(parseTelescopeCaptureSettings({ cpuThrottle: cpuEmulationAvailable ? cpuThrottle : undefined }, effectiveBrowser));
  let validScript = $state<TelescopeScriptStep[] | null>([]);
  const captureSettingsError = $derived(!viewportSettings
    ? `Enter viewport dimensions as whole numbers from 1 to ${TELESCOPE_MAX_VIEWPORT_DIMENSION} pixels.`
    : (captureDraft.nativeTimings || captureDraft.securityChecks) && !nativeObservationsAvailable ? 'Native observations require a compatible location.'
    : validScript?.some(step => !['navigate', 'click', 'wait'].includes(step.type)) && (agent.optionsVersion ?? 0) < 8 ? 'Form and assertion actions require a version 8 location.'
    : (captureDraft.frameRate ?? 1) > frameRateMax ? `Your workspace allows up to ${frameRateMax} FPS.`
    : !cpuSettings ? `Enter a CPU slowdown from 1× to ${TELESCOPE_MAX_CPU_THROTTLE}×.` : '');
  const validCount = $derived(runCount !== undefined && Number.isInteger(runCount) && runCount >= 1 && runCount <= TELESCOPE_MAX_RUN_COUNT);
  const charge = $derived(telescopeRunCharge({ runCount: runCount ?? 1, repeatView, lighthouse, lighthouseMode, loginRequest: captureDraft.authEnabled ? {} : undefined, scriptSteps: validScript ?? [] }));
  let run = $state<Run>();
  let groupedRuns = $state<Run[]>([]);
  let error = $state('');
  let quotaLoading = $state(true);

  let quotaError = $state('');
  const bulkIssue=$derived(!bulkEnabled?'':bulkRows.length<1||bulkRows.length>100?'Use 1 to 100 total URLs.':bulkRows.some(row=>row.error)?bulkRows.filter(row=>row.error).map(row=>`Row ${row.line}: ${row.error}`).join(' '):validScript===null||validScript?.length||captureDraft.authEnabled||captureDraft.parameters.length||extended.options?.customMetrics?.some(metric=>metric.kind==='javascript')?'Bulk testing does not support scripting, endpoint login, parameters or executable custom metrics.':lighthouse&&bulkAuthEnabled?'Lighthouse cannot be combined with HTTP authentication.':bulkAuthEnabled&&!bulkAuthOrigin.trim()&&new Set(bulkRows.map(row=>new URL(row.url).origin)).size>1?'Set an explicit HTTP authentication origin for a mixed-origin URL list.':'');
  const bulkValid = $derived(!bulkEnabled || (bulkCount>=1&&bulkCount<=100&&!bulkIssue));
  const bulkQuote=$derived(quota?bulkAllowance(charge.total*bulkCount,quota):null);
  const bulkAllowanceError=$derived(bulkEnabled&&(quotaLoading||quotaError||!quota)?'Refresh the allowance before submitting bulk work.':bulkEnabled&&!bulkQuote?.allowed?CBT_BULK_ALLOWANCE_MESSAGE:'');
  let quotaVersion = $state(0);
  let defaultsInitialized = $state(false);
  $effect(() => {
    if (defaultsInitialized || !quota || id) return;
    defaultsInitialized = true;
    captureDraft.frameRate = Math.min(10, frameRateMax);
    if ((agent.optionsVersion ?? 0) >= TELESCOPE_OPTIONS_VERSION) {
      captureDraft.browserTelemetry = true; captureDraft.visualMetrics = true;
      const device = agent.devices.find((profile: { name: string }) => profile.name === 'CBT Android lower v1');
      if (device && supportsTelescopeCpuThrottle(browser)) {
        captureDraft.device = device.name; captureDraft.connectionType = 'conservative-mobile'; cpuThrottle = 6;
      }
    } else { captureDraft.browserTelemetry = false; captureDraft.visualMetrics = false; }
  });
  let retryAt = $state<Date>();
  let loading = $state(true);
  let busy = $state(false);
  let lastSubmission: { draft: string; requestId: string } | undefined;
  let statusVersion = $state(0);
  const active = $derived(run && isActive(run));
  const workspace = $derived(page.data.telescopeWorkspace);
  const workspaceName = $derived(page.data.telescopeMemberships.find((item: { id: string; name: string }) => item.id === workspace)?.name ?? (anonymous ? 'Anonymous' : 'Personal'));
  const resultsHref = $derived(telescopeWorkspaceHref(page.data.runLocationCentralHref, workspace));

  function isActive(run: Run) {
    return run.status === 'scheduled' || run.status === 'running';
  }

  function needsPolling(run: Run) {
    return isActive(run) || run.publication?.status === 'pending';
  }

  function savedResultHref(run: Run) {
    if (run.publication?.status !== 'saved' || !run.publication.resultId) return undefined;
    const path = telescopeResultHref(run.publication.resultId, TELESCOPE_RESULTS_PATH, workspace, run.publication.isPublic === true || anonymous);
    const destination = new URL(path, page.data.runLocationCentralHref);
    if (anonymous) destination.searchParams.set("view", "anonymous");
    return destination.href;
  }

  function publicResultHref(run: Run) {
    if (run.publication?.status !== 'saved' || run.publication.isPublic !== true || !run.publication.resultId) return undefined;
    return new URL(telescopeResultHref(run.publication.resultId, TELESCOPE_RESULTS_PATH), page.data.runLocationCentralHref).href;
  }

  async function selectWorkspace(next: string | undefined) {
    if (busy || next === workspace) return;
    busy = true;
    error = '';
    quota = undefined;
    retryAt = undefined;
    try {
      await goto(telescopeWorkspaceHref(page.url.pathname + page.url.search, next), { replaceState: true, noScroll: true, keepFocus: true });
    } catch { error = 'Could not change workspace. Try again.'; }
    finally { busy = false; }
  }

  async function request(path: string, init: RequestInit, scope?: string, batch = batchProgress): Promise<RunResponse> {
    const headers = new Headers(init.headers);
    if (scope) headers.set(TELESCOPE_TENANT_HEADER, scope);
    const response = await fetch(telescopeLocationHref(`/cbt/managed-api/${batch ? 'batches' : 'runs'}${path}`, base), {
      ...init, headers, redirect: 'error', credentials: 'same-origin', cache: 'no-store',
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new RunRequestError(typeof value.error === 'string' ? value.error : 'Cross Browser Test (CBT) is temporarily unavailable.',
        response.status, Number(response.headers.get('retry-after')) || 0, value.quota);
    }
    return value;
  }

  $effect(() => {
    const scope = workspace;
    const version = quotaVersion;
    const controller = new AbortController();
    const headers = new Headers();
    if (scope) headers.set(TELESCOPE_TENANT_HEADER, scope);
    quota = undefined;
    quotaLoading = true;
    quotaError = '';
    let timer: number | undefined;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      quotaLoading=true;
      window.clearTimeout(timer);
      try {
        const response = await fetch(telescopeLocationHref('/cbt/managed-api/quota', base), {
          headers, signal: controller.signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        });
        const value = await response.json();
        if (!response.ok || !value.quota) throw new Error('quota unavailable');
        if (controller.signal.aborted || version !== quotaVersion) return;
        quota = value.quota;
        quotaError = '';
      } catch {
        if (!controller.signal.aborted) quotaError = 'Could not refresh your step allowance. Limits are checked when you submit.';
      } finally {
        pending = false;
        if (!controller.signal.aborted) {
          quotaLoading = false;
          timer = window.setTimeout(() => void refresh(), 30_000);
        }
      }
    }
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => { controller.abort(); window.clearTimeout(timer); window.removeEventListener('focus', onFocus); };
  });

  $effect(() => {
    if (!id || deferredProgress) return;
    const version = statusVersion;
    const scope = workspace;
    const controller = new AbortController();
    let timer: number | undefined;
    async function refresh() {
      let nextDelay = 3_000;
      try {
        const current = await request(`/${encodeURIComponent(id)}`, { signal: controller.signal }, scope);
        if (controller.signal.aborted || statusVersion !== version) return;
        run = current.run;
        groupedRuns = current.runs ?? [];
        error = '';
        if (!needsPolling(run) && !groupedRuns.some(needsPolling)) return;
      } catch (failure) {
        if (controller.signal.aborted) return;
        error = failure instanceof Error ? failure.message : 'Could not check test status.';
        if (failure instanceof RunRequestError && [401, 403, 404].includes(failure.status)) return;
        if (failure instanceof RunRequestError && failure.retryAfter) nextDelay = Math.min(failure.retryAfter * 1000, 300_000);
        else nextDelay = 10_000;
      } finally {
        if (!controller.signal.aborted) loading = false;
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void refresh(), nextDelay);
    }
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  });

  function checkStatus() {
    error = '';
    loading = true;
    statusVersion++;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!systemAdmin && (bulkEnabled || validScript?.length || extended.options?.customMetrics?.some(metric => metric.kind === 'javascript'))) {
      error = 'Scripting and bulk testing require a system administrator account.';
      return;
    }
    const scope = workspace;
    if (busy || (anonymous && !challengeToken) || !browserAvailable || !validCount || !validScript || !viewportSettings || !cpuSettings || !bulkValid || !!bulkAllowanceError || !extended.options || lighthouseError) return;
    busy = true;
    error = '';
    retryAt = undefined;
    const options = {
      url: target.trim(), name: name.trim(), ...(browser ? { browser } : {}), timeout: (timeout ?? 30) * 1000, publicResult,
      ...extended.options,
      ...(runCount && runCount > 1 ? { runCount } : {}),
      ...(repeatView ? { repeatView } : {}),
      ...(lighthouse ? { lighthouse: true, lighthouseMode } : {}),
      ...(validScript.length ? { scriptSteps: validScript } : {}),
      ...viewportSettings,
      ...cpuSettings,
    };
    const draft = JSON.stringify({ options, scope, bulkEnabled,bulkUrls,bulkAuthEnabled,bulkUsername,bulkPassword,bulkAuthOrigin });
    try {
      if (lastSubmission?.draft !== draft) lastSubmission = { draft, requestId: crypto.randomUUID() };
      if(bulkEnabled){
        const {url:_url,...configuration}=options;
        if(bulkAuthEnabled){Object.assign(configuration,{auth:{username:bulkUsername,password:bulkPassword,...(bulkAuthOrigin.trim()?{origin:bulkAuthOrigin.trim()}:{})}});}
        const response=await fetch(telescopeLocationHref('/cbt/managed-api/bulk',base),{method:'POST',headers:{'content-type':'application/json',...(scope?{[TELESCOPE_TENANT_HEADER]:scope}:{})},credentials:'same-origin',body:JSON.stringify({urls:bulkRows.map(row=>row.url),configuration,requestId:lastSubmission.requestId})});
        const value=await response.json();if(!response.ok)throw new RunRequestError(value.message??value.error??'Bulk submission unavailable.',response.status,0,value.quota);
        const created=readBulkProgress(value);if(!created)throw new Error('Bulk receipt unavailable; retry the same submission to recover it.');
        await goto(telescopeWorkspaceHref(telescopeLocationHref(`/cbt/runs/${encodeURIComponent(created.bulkId)}?bulk=1`,base),scope));
      }else{
        const created=await request('',{method:'POST',headers:{'content-type':'application/json',...(anonymous?{'x-telescope-turnstile-token':challengeToken}:{})},body:JSON.stringify({...options,requestId:lastSubmission.requestId})},scope,false);
        if(created.quota)quota=created.quota;publicResult=false;
        await goto(telescopeWorkspaceHref(telescopeLocationHref(`/cbt/runs/${encodeURIComponent(created.run.id)}`,base),scope));
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : 'Could not schedule the test.';
      if (failure instanceof RunRequestError) {
        if (failure.quota) quota = failure.quota;
        if(bulkEnabled&&failure.status===429)quotaVersion++;
        if (failure.retryAfter) retryAt = new Date(Date.now() + failure.retryAfter * 1000);
      }
    } finally {
      if (anonymous) { challengeToken = ''; challengeVersion++; }
      busy = false;
    }
  }

  async function cancel() {
    if (busy || !run || !active || run.cancelRequested) return;
    busy = true;
    error = '';
    try {
      const cancelled = await request(`/${encodeURIComponent(run.id)}/cancel`, { method: 'POST' }, workspace);
      statusVersion++;
      run = cancelled.run;
      groupedRuns = cancelled.runs ?? [];
    } catch (failure) {
      error = failure instanceof Error ? failure.message : 'Could not cancel the test.';
    } finally {
      busy = false;
    }
  }
</script>

{#snippet runStatus(item: Run, includeResult: boolean)}
  {@const savedHref = includeResult ? savedResultHref(item) : undefined}
  {@const shareHref = includeResult ? publicResultHref(item) : undefined}
  <div class="run-status">
    <StatusBadge label={runStatusLabels[item.status]} tone={item.status === 'passed' ? 'good' : item.status === 'failed' ? 'critical' : 'neutral'}  progress={item.status === 'running'}/>
    {#if includeResult && item.publication?.status === 'pending'}<StatusBadge label="Uploading to Corridora" tone="info" progress={true}/>{/if}
    {#if includeResult && item.publication?.status === 'saved'}<StatusBadge label="Uploaded" tone="good"/>{/if}
    {#if savedHref}<p>{anonymous ? 'Saved for this browser.' : workspace ? `Saved to ${workspaceName}.` : 'Saved to your Corridora account.'}</p>{/if}
    {#if item.cancelRequested && isActive(item)}<p>Cancellation requested.</p>{/if}
    {#if shareHref}<TelescopePublicResultLink href={shareHref}/>{/if}
  </div>
{/snippet}

{#if !id}
  <form onsubmit={submit}>
    <Panel title="Test setup">
      <AuthFeedback message={error} tone="error"/>
      {#if !browsers.length}<AuthFeedback message="No installed browsers are available at this location." tone="error"/>{/if}
      {#if retryAt}<p>Next available run <time datetime={retryAt.toISOString()}>{retryAt.toLocaleString()}</time></p>{/if}
      {#if anonymous}<p>Try CBT without an account: 5 test steps per day and 25 per month, shared across locations and limited by browser and network. Limits reset at midnight UTC and on the first of each month. <a href={page.data.loginHref}>Sign in</a> for your account allowance. Keep this browser’s cookies to reopen private results.</p>{/if}
      <div class="options">
        <TelescopeWorkspaceSelect workspaces={page.data.telescopeMemberships} {workspace} disabled={busy}
          onchange={next => void selectWorkspace(next)} hint="The selected workspace owns the results and uses its step allowance."/>
        <TelescopeRunAllowance {anonymous} {quota} loading={quotaLoading} error={quotaError} onretry={() => { quotaVersion++; }}/>
        <div class="fields">
          <TextField label="URL" type="url" bind:value={target} maxlength={2048}
            placeholder="https://example.com/" required disabled={busy}/>
          <SelectField label="Browser" bind:value={browser} options={browsers} required disabled={busy || !browsers.length}/>
          <TextField label="Test name" bind:value={name} maxlength={120} placeholder="Optional" disabled={busy}/>
        </div>
        <p class="preset-summary">{captureDraft.device ? `Emulated device: ${captureDraft.device} · ${cpuThrottle ?? 1}× host-relative CPU (uncalibrated)` : 'Browser layout defaults'} · {captureDraft.connectionType === 'conservative-mobile' ? '9 Mbps down / 3 Mbps up · 100 ms RTT' : captureDraft.connectionType || 'No network throttling'} · {captureDraft.frameRate} FPS</p>
        <TelescopeQuickSettings bind:draft={captureDraft} bind:browser bind:width bind:height bind:cpuThrottle
          devices={agent.devices} {browsers} disabled={busy}/>
        <TelescopeRunChecks bind:lighthouse bind:lighthouseMode bind:repeatView bind:publicResult disabled={busy} sharingDisabled={anonymous} {lighthouseAvailable}/>
        {#if lighthouseError}<AuthFeedback message={lighthouseError} tone="error"/>{/if}
        {#if anonymous}
          {#if page.data.authConfig.turnstileSiteKey}
            <SignupSecurityCheck siteKey={page.data.authConfig.turnstileSiteKey} bind:token={challengeToken} resetVersion={challengeVersion} action="cbt_run" message="Complete the security check to run an anonymous test."/>
          {:else}<AuthFeedback message="Anonymous testing is unavailable at this location. Sign in to run a test." tone="error"/>{/if}
        {/if}
        <div class="run-submit-action">
          <ButtonGroup label="Test run" align="start">
            <button type="submit" disabled={busy || (anonymous && !challengeToken) || !browserAvailable || !validCount || !validScript || !!captureSettingsError || !bulkValid || !!bulkAllowanceError || !extended.options || !!lighthouseError}
              data-tone="primary">{busy ? 'Scheduling…' : bulkEnabled ? 'Queue bulk URLs' : 'Run test'}</button>
          </ButtonGroup>
        </div>
        <TelescopeAdvancedSettings bulkAvailable={systemAdmin} bulkUnavailableHint="Requires a system administrator account" scriptingUnavailableHint={!systemAdmin ? "Requires a system administrator account" : bulkEnabled ? "Unavailable in bulk testing" : "Requires a version 8 location"} scriptingAvailable={systemAdmin && !bulkEnabled && (agent.optionsVersion ?? 0) >= 8}>
          {#snippet general()}<TelescopeCaptureControls section="general" bind:draft={captureDraft} bind:runCount bind:timeout {frameRateMax} {nativeObservationsAvailable} {traceContextAvailable} disabled={busy}/>{/snippet}
          {#snippet throttling()}<TelescopeCaptureControls section="throttling" bind:draft={captureDraft}
            bind:width bind:height bind:cpuThrottle {cpuEmulationAvailable} devices={agent.devices} disabled={busy}/>{/snippet}
          {#snippet authentication()}<TelescopeCaptureControls section="authentication" bind:draft={captureDraft} disabled={busy||bulkEnabled}/>{/snippet}
          {#snippet requests()}<TelescopeCaptureControls section="requests" bind:draft={captureDraft} disabled={busy}/>{/snippet}
          {#snippet browser()}<TelescopeCaptureControls section="browser" bind:draft={captureDraft} disabled={busy}/>{/snippet}
          {#snippet scripting()}
            <TelescopeScriptEditor bind:steps={validScript} disabled={busy} richActionsAvailable={(agent.optionsVersion ?? 0) >= 8}
              maxSteps={TELESCOPE_MAX_SCRIPT_STEPS} maxStepValueLength={TELESCOPE_MAX_STEP_VALUE_LENGTH}
              parseSteps={parseTelescopeScriptSteps} parseText={parseTelescopeScriptText} formatText={formatTelescopeScriptText}/>
            <TelescopeCaptureControls section="scripting" bind:draft={captureDraft} disabled={busy}/>
          {/snippet}
          {#snippet bulk()}<TelescopeBulkOptions bind:value={bulkText} bind:enabled={bulkEnabled} bind:authEnabled={bulkAuthEnabled} bind:username={bulkUsername} bind:password={bulkPassword} bind:authOrigin={bulkAuthOrigin} primaryUrl={target} disabled={busy}/>{/snippet}
        </TelescopeAdvancedSettings>
        {#if captureSettingsError}<p class="charge-note" role="status">{captureSettingsError}</p>{/if}
        {#if extended.error}<AuthFeedback message={extended.error} tone="error"/>{/if}
        {#if bulkEnabled}<p>{CBT_BULK_POLICY_MESSAGE}</p>{#if validScript===null||validScript?.length||captureDraft.authEnabled||captureDraft.parameters.length||extended.options?.customMetrics?.some(metric=>metric.kind==='javascript')}<ButtonGroup label="Unsupported bulk settings" align="start"><button type="button" onclick={()=>{validScript=[];captureDraft.authEnabled=false;captureDraft.parameters=[];captureDraft.customMetrics=captureDraft.customMetrics.filter(metric=>metric.kind!=='javascript');}}>Clear unsupported journey settings</button></ButtonGroup>{/if}<p>{bulkCount} URLs · {charge.total} estimated steps per URL · {charge.total*bulkCount} estimated total. Units are deducted only as individual URLs enter the execution queue.</p>{#if bulkRows.some(row=>row.duplicate)}<p>Duplicate URLs are retained as separately charged tests. Use Remove duplicate URLs to remove them.</p>{/if}{#if bulkIssue||bulkAllowanceError}<p role="alert">{bulkIssue||bulkAllowanceError}</p>{/if}{:else}<TelescopeRunCharge {charge} count={bulkCount} {workspaceName}
          error={!bulkValid ? bulkIssue
            : !validCount ? `Enter a number of runs from 1 to ${TELESCOPE_MAX_RUN_COUNT} to see the charge.`
            : !validScript ? 'Correct the scripted steps to see the step deduction.' : ''}/>{/if}
      </div>
    </Panel>
  </form>
  {#if !anonymous}<TelescopeBulkList {workspace} {base}/>{/if}
{:else if deferredProgress}
  <TelescopeBulkProgress {id} {workspace} {base} {resultsHref} retryAvailable={systemAdmin}/>
{:else}
  {@const savedHref = run && !groupedRuns.length ? savedResultHref(run) : undefined}
  <Panel title={run?.name || 'Test progress'}>
    <div class="test-progress">
      <AuthFeedback message={error} tone="error"/>
      <p>Workspace: {workspaceName}</p>
      <TelescopeRunAllowance {anonymous} {quota} loading={quotaLoading} error={quotaError} onretry={() => { quotaVersion++; }}/>
      {#if loading}<p role="status">Loading test status…</p>{/if}
      {#if run?.publicResult === true && (active || run.publication?.status === 'pending')}
        <p>The public link will appear after the saved report is available.</p>
      {/if}
      {#if run}
        <div aria-live="polite" class="progress">
          {@render runStatus(run, !groupedRuns.length)}
          <p class="target">{run.url} · {browsers.find(option => option.value === run?.browser)?.label ?? run.browser}</p>
          {#if run.repeatView}<p class="target">Each run includes a first view and a repeat view.</p>{/if}
          {#each groupedRuns as child, index (child.id)}
            {@const childHref = savedResultHref(child)}
            <Panel title={`Run ${child.runNumber ?? index + 1}`} variant="nested">
              <div class="progress">
                <p class="target">{child.url}</p>
                {@render runStatus(child, true)}
                {#if childHref}
                  <ButtonGroup label={`Run ${child.runNumber ?? index + 1} result`} align="start">
                    <a href={childHref} data-tone="primary" data-sveltekit-reload>View result</a>
                  </ButtonGroup>
                {/if}
              </div>
            </Panel>
          {/each}
        </div>
      {/if}
      <ButtonGroup label="Test progress actions" align="start">
        {#if run && active && !run.cancelRequested}
          <button type="button" disabled={busy} onclick={cancel}>{groupedRuns.length ? 'Cancel unfinished runs' : 'Cancel run'}</button>
        {/if}
        {#if error && !loading}<button type="button" disabled={busy} onclick={checkStatus}>Check again</button>{/if}
        {#if savedHref}<a href={savedHref} data-tone="primary" data-sveltekit-reload>View result</a>{/if}
        <a href={resultsHref}>All results</a>
      </ButtonGroup>
    </div>
  </Panel>
{/if}

<style>
  form, .options, .fields, .test-progress, .progress, .run-status { display: grid; gap: var(--space-4); }
  .fields { grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; }
  p { color: var(--muted); }
  .options :global(.cx-tooltip:has(> .cx-tooltip-trigger)) { vertical-align: super; top: -0.4em; }
  .run-submit-action :global(button) { width: 100%; }
  .charge-note { margin-bottom: 0; }
  .target { margin: 0; overflow-wrap: anywhere; }
  .test-progress p { margin: 0; }
  .run-status :global(.badge) { justify-self: start; }
  @media (max-width: 700px) { .fields { grid-template-columns: 1fr; } }
</style>
