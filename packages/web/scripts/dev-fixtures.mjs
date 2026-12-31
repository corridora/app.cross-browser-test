import { createServer } from 'node:https';
import { devices as installedDevices } from 'playwright';
import { TELESCOPE_OPTIONS_VERSION } from '../src/lib/host/telescope-capture-options.ts';
const devices = { ...installedDevices };
for (const [name, reference, width, height] of [
  ['CBT Android lower v1', 'Galaxy S24', 360, 780], ['CBT Android flagship v1', 'Galaxy S24', 360, 780],
  ['CBT iPhone lower v1', 'iPhone SE (3rd gen)', 375, 667], ['CBT iPhone flagship v1', 'iPhone 17 Pro', 402, 681],
]) if (installedDevices[reference]) devices[name] = { ...installedDevices[reference], viewport: { width, height } };
import { randomUUID } from 'node:crypto';

export const DEVELOPMENT_SESSION = 'cbt-local-development';
export const DEVELOPMENT_USER = '00000000-0000-4000-8000-000000000001';
export const DEVELOPMENT_SUBMISSION_ERROR = 'Local development uses fixture data. Browser tests are not executed or submitted to production.';
const profiles = Object.entries(devices).map(([name, device]) => ({
  name, browser: { chromium: 'chrome', firefox: 'firefox', webkit: 'safari' }[device.defaultBrowserType],
  width: device.viewport.width, height: device.viewport.height, isMobile: device.isMobile,
}));
const sharedReports = new Set();
const plannedFeatures = [
  { id: 'b37a0000-0000-4000-8000-000000000001', title: 'Scripting', description: 'Automate multi-step browser journeys.', status: 'planned' },
  { id: 'b37a0000-0000-4000-8000-000000000002', title: 'Bulk testing', description: 'Submit multiple URLs and browser configurations together.', status: 'testing' },
  { id: 'b37a0000-0000-4000-8000-000000000006', title: 'Import WPT results', description: 'Import WebPageTest results into CBT for reporting and comparison.', status: 'considering' },
].map(feature => ({ ...feature, upvotes: 0, downvotes: 0, vote: 0 }));
export const DEVELOPMENT_JOURNEY = '2026_12_08_12_00_00_00000000-0000-4000-8000-000000000902';
const enrichmentFixtures = { schemaVersion: 1,
  crux: {source:'crux',status:'ready',revision:1,producerRevision:'crux-origin-v1',origin:'https://example.test',formFactor:'ALL',retrievedAt:'2026-12-08T10:00:00Z',period:{first:'2026-11-10',last:'2026-12-07'},metrics:{lcp:{p75:1800,histogram:[{start:0,end:2500,density:.75},{start:2500,end:4000,density:.15},{start:4000,density:.1}]},inp:{p75:200},cls:{p75:0}}},
  beacon: {source:'beacon',status:'partial',revision:1,producerRevision:'beacon-schema1.6-pageview-28days-v1',retrievedAt:'2026-12-08T10:00:00Z',cohorts:[{id:'worldwide-all',device:'All',engine:'All',status:'ready',period:{first:'2026-11-10',last:'2026-12-07'},retrievedAt:'2026-12-08T10:00:00Z',metrics:{lcp:{p75:2200,p90:3800,samples:100000},inp:{p75:180,p90:400,samples:40000},cls:{p75:0,p90:.1,samples:100000}}},{id:'mobile-webkit',device:'Mobile',engine:'WebKit',status:'sparse',period:{first:'2026-11-10',last:'2026-12-07'},retrievedAt:'2026-12-08T10:00:00Z',metrics:{lcp:{p75:null,p90:null,samples:12},inp:{p75:null,p90:null,samples:2},cls:{p75:null,p90:null,samples:12}}}]},
  technologies: {source:'technologies',status:'ready',revision:1,producerRevision:'http-archive-a30c547f49244f532d8b8ff7fd7d9c1ad14014dd-passive-v1',retrievedAt:'2026-12-08T10:00:00Z',coverage:{headers:true,resourceNames:true,dom:false,javascript:false,truncated:false},technologies:[{name:'WordPress',slug:'wordpress',confidence:100,categories:['CMS','Blogs'],version:'6.9',evidence:['scriptSrc']}]},
};
export const DEVELOPMENT_REPORT = '2026_12_08_12_00_00_00000000-0000-4000-8000-000000000901';

// Synthetic private observation data for the local report/browser smoke test.
const observationFixtures = {
  'browser-timings.json': { schemaVersion: 1, collector: 'performance-observer-v1', scope: 'main-document', status: 'ready', startedAtEpochMs: Date.parse('2026-12-08T12:00:00Z'), options: {}, dropped: 0,
    documents: [{ id: 'd1', timeOrigin: Date.parse('2026-12-08T12:00:00Z'), initialVisibility: 'visible', late: false, supported: ['paint','event','longtask'], enabled: ['paint','event','longtask','lifecycle'], failed: [], interactionCount: 1, endTime: 600, dropped: 0, browserDropped: 0, clockUncertaintyMs: 2 }],
    entries: [{ id:1,documentId:'d1',activation:0,entryType:'paint',name:'first-contentful-paint',startTime:50,duration:0,values:{} },
      { id:2,documentId:'d1',activation:0,entryType:'event',name:'click',startTime:100,duration:120,values:{interactionId:7,processingStart:110,processingEnd:180},target:{id:'e1',tag:'button'} },
      { id:3,documentId:'d1',activation:0,entryType:'longtask',name:'self',startTime:100,duration:120,values:{} }], summaries: [] },
  'security-audit.json': { schemaVersion:1,analyzer:'passive-browser-v1',scope:'observed-main-document',status:'ready',navigations:1,requests:3,cookieCount:0,dropped:0,policyViolations:0,policyEnforced:0,policyReportOnly:0,
    cookieAttributes:{secure:0,httpOnly:0,strict:0,lax:0,none:0,session:0},coverage:{headers:true,cookies:true,mixedContent:true,policyViolations:true},
    findings:[{rule:'nosniff-missing',severity:'warning',confidence:'observed',navigation:1,count:1}] },
};

const fixtureLocation = {id:'00000000-0000-4000-8000-000000000001',slug:'local',name:'Local development',management:'user',visibility:'private',geo:null,provider:null,revision:1,enabled:true,operatorOnly:false,ready:true};
const fixtureSchedules=[], fixtureSecrets=[], fixtureOccurrences=[];
/** Local data for the production page components; never relays to a live service. */
export function developmentApi(request, response) {
  const path = new URL(request.url, 'https://localhost').pathname;
  const json = (body, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  if (path === '/health' || path === '/web/api/v1/cbt/location-capabilities') return json({ status: 'ready', optionsVersion: TELESCOPE_OPTIONS_VERSION, lighthouse: true, devices: profiles });
  if (path === '/web/api/v1/auth/me') {
    if (!request.headers.cookie?.includes(`corridora_session=${DEVELOPMENT_SESSION}`))
      return json({ error: 'Sign in to continue.' }, 401);
    return json({
      user: { id: DEVELOPMENT_USER, username: 'local-developer', full_name: 'Local developer',
        email: 'developer@example.test', is_system_admin: true },
      tenants: [], selected_tenant_id: null, selected_tenant: null,
      preferences: {}, demo_mode: request.headers.cookie.includes(`${DEVELOPMENT_SESSION}-demo`),
    });
  }
  if (path === '/web/api/v1/cbt/locations')
    return json({ locations: [{ ...fixtureLocation,browsers:['Chrome','Chromium'],browserIds:['chrome','chromium'],access:'account',queueLength:0 }] });
  if (path.startsWith('/web/api/v1/synthetic/')) {
    if (!request.headers.cookie?.includes(`corridora_session=${DEVELOPMENT_SESSION}`)) return json({error:'unauthorized'},401);
    if (request.headers.cookie.includes(`${DEVELOPMENT_SESSION}-demo`)) return json({error:'demo_readonly'},403);
    const route=path.slice('/web/api/v1/synthetic/'.length), [resource,id,action]=route.split('/');
    if(request.method==='GET') return json(resource==='locations'?{locations:[fixtureLocation]}:resource==='schedules'?{schedules:fixtureSchedules}:resource==='secrets'?{secrets:fixtureSecrets}:{occurrences:fixtureOccurrences});
    let body='';request.on('data',chunk=>{body+=chunk;});request.on('end',()=>{
      let input;try{input=body?JSON.parse(body):{};}catch{return json({error:'invalid_json'},400);}
      if(resource==='schedules') {
        if(input.options){const {browserTelemetry,...rest}=input.options;input.options={...rest,captureOptions:browserTelemetry?{browserTelemetry}:{}};}
        if(!id){const row={...input,id:randomUUID(),version:1,enabled:true,nextDue:'2026-12-28T09:00:00.000Z'};fixtureSchedules.push(row);return json({id:row.id,version:1},201);}
        const row=fixtureSchedules.find(item=>item.id===id);if(!row)return json({error:'not_found'},404);
        if(action==='pause'||action==='resume')row.enabled=action==='resume';
        else if(action==='run-now')fixtureOccurrences.unshift({id:randomUUID(),scheduleId:id,version:row.version,dueAt:'2026-12-27T12:00:00.000Z',status:'pending',reason:'fixture',runs:[]});
        else if(request.method==='DELETE')fixtureSchedules.splice(fixtureSchedules.indexOf(row),1);
        else Object.assign(row,input,{version:row.version+1});
        return json({id:row.id,version:row.version});
      }
      if(resource==='secrets'){
        const row=id?fixtureSecrets.find(item=>item.id===id):{id:randomUUID(),revision:0};
        if(!row)return json({error:'not_found'},404);
        if(!id)fixtureSecrets.push(row);
        if(request.method==='DELETE')Object.assign(row,{revokedAt:'2026-12-27T12:00:00.000Z',revision:row.revision+1});
        else Object.assign(row,{name:input.name,origin:input.origin,revision:row.revision+1,revokedAt:null});
        return json({id:row.id,revision:row.revision});
      }
      if(resource==='locations'){Object.assign(fixtureLocation,input,{revision:fixtureLocation.revision+1});return json(fixtureLocation);}
      if(resource==='occurrences'){const row=fixtureOccurrences.find(item=>item.id===id);if(row)row.status='cancelled';return json({id});}
      return json({error:'not_found'},404);
    });return;
  }
  const featureBase = '/web/api/v1/cbt/planned-features';
  if (path === featureBase && request.method === 'GET') {
    const offset = Number(new URL(request.url, 'https://localhost').searchParams.get('offset')) || 0;
    return json({ features: plannedFeatures.slice(offset, offset + 50), total: plannedFeatures.length, limit: 50, offset, hasMore: offset + 50 < plannedFeatures.length });
  }
  if ((path === featureBase && request.method === 'POST') || (path.startsWith(featureBase + '/') && request.method === 'PUT')) {
    if (!request.headers.cookie?.includes(`corridora_session=${DEVELOPMENT_SESSION}`)) return json({ error: 'unauthorized' }, 401);
    if (request.headers.cookie.includes(`${DEVELOPMENT_SESSION}-demo`)) return json({ error: 'demo_readonly' }, 403);
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      let input;
      try { input = JSON.parse(body); } catch { return json({ error: 'invalid_json' }, 400); }
      if (request.method === 'POST') {
        const title = typeof input.title === 'string' ? input.title.trim().replace(/ +/g, ' ') : '';
        if (title.length < 3 || title.length > 200 || /[\u0000-\u001f\u007f]/.test(title)) return json({ message: 'Describe your feature in 3–200 characters on one line.' }, 400);
        if (plannedFeatures.some(feature => feature.title.toLowerCase() === title.toLowerCase())) return json({ message: 'That feature is already listed. Vote for it instead.' }, 409);
        const feature = { id: randomUUID(), title, description: '', status: 'requested', upvotes: 0, downvotes: 0, vote: 0 };
        plannedFeatures.push(feature);
        return json({ id: feature.id }, 201);
      }
      const feature = plannedFeatures.find(feature => path === `${featureBase}/${feature.id}/vote`);
      if (!feature) return json({ error: 'feature_not_found' }, 404);
      if (![-1, 0, 1].includes(input.vote)) return json({ error: 'invalid_vote' }, 400);
      feature.upvotes = input.vote === 1 ? 1 : 0;
      feature.downvotes = input.vote === -1 ? 1 : 0;
      feature.vote = input.vote;
      return json({ saved: true, vote: feature.vote });
    });
    return;
  }
  if (path === '/web/api/v1/cbt/quota') {
    const now = new Date();
    return json({ quota: { maxFrameRate: 10,
      daily: { limit: '100', used: 0, resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString() },
      monthly: { limit: '1000', used: 0, resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString() },
    } });
  }
  if (path === '/web/api/v1/cbt/imports/webpagetest')
    return json({ message: 'WPT uploads are unavailable in the local development preview.' }, 501);
  if (process.env.CBT_DEV_HISTORY_FIXTURES === 'true') {
    const journeyPath = `/web/api/v1/cbt/tests/${DEVELOPMENT_JOURNEY}`;
    const steps = ['First view', 'Repeat view'].map((name, index) => ({
      id: `000${index + 1}`, order: index, name, kind: 'navigation', status: 'passed',
      artifactBase: `steps/000${index + 1}`, metricScope: 'navigation', startOffsetMs: index * 3000, durationMs: 2000,
      startingUrl: `https://example.test/${index ? 'repeat' : 'first'}`, endingUrl: `https://example.test/${index ? 'repeat' : 'first'}`,
    }));
    const metrics = { lcp: 1250, cls: 0, fcp: 850, ttfb: 150, load: 1600 };
    const summaryFor = bytes => ({ version: 1, provenance: 'native', scope: 'navigation', availability: 'partial', metrics,
      definitions: { cls: 'session-window', ttfb: 'navigation-to-response-start', load: 'navigation-to-load-end', transferBytes: 'har-observed-transfer' },
      insights: { carbon: { status: 'ready', gramsCO2e: bytes / 10000, transferBytes: bytes, knownRequests: 1, totalRequests: 1,
        model: 'swd-v4', library: '@tgwf/co2@0.19.0', assumptions: 'global-average-grid; green-hosting-unverified; observed-transfer' } } });
    const files = ['scenario.json', 'pageload.har', ...steps.flatMap(step => [`${step.artifactBase}/metrics.json`, `${step.artifactBase}/pageload.har`])];
    if (path === journeyPath) return json({ userId: DEVELOPMENT_USER, result: {
      id: DEVELOPMENT_JOURNEY, name: 'Local repeat view review', description: '', url: 'https://example.test/first',
      capturedAt: '2026-12-08T12:00:00Z', browser: 'chromium', browserVersion: '142', agent: 'Local development',
      viewport: '1440 × 900', network: 'Unthrottled', timeout: 30000, advanced: {}, source: 'agent',
      screenshot: null, hasVideo: false, sample: false, metrics, traceId: null, visibilityRevision: 0,
      summary: summaryFor(999), stepSummaries: { '0001': summaryFor(111), '0002': summaryFor(222) },
      artifactSource: { baseUrl: journeyPath + '/artifacts/', files },
    } });
    const filename = path.startsWith(journeyPath + '/artifacts/') ? path.slice((journeyPath + '/artifacts/').length) : null;
    if (files.includes(filename)) {
      if (filename === 'scenario.json') return json({ schemaVersion: 1, name: 'First and repeat views', status: 'passed',
        startedAt: '2026-12-08T12:00:00Z', durationMs: 6000, steps });
      if (filename.endsWith('.har')) return json({ log: { version: '1.2', creator: { name: 'Local fixture', version: '1' }, browser: { name: 'Chromium', version: '142' }, entries: [], pages: [] } });
      return json({});
    }
    const reportPath = `/web/api/v1/cbt/tests/${DEVELOPMENT_REPORT}`;
    const publicPath = `/web/api/v1/cbt/public/tests/${DEVELOPMENT_REPORT}`;
    const observation = path.startsWith(reportPath + '/artifacts/') ? path.slice((reportPath + '/artifacts/').length) : null;
    if (observation && Object.hasOwn(observationFixtures, observation)) return json(observationFixtures[observation]);
    if (path === reportPath + '/visibility' && request.method === 'PATCH') {
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        const input = JSON.parse(body);
        if (input.publicResult !== true || input.visibilityRevision !== 0)
          return json({ message: 'Sharing changed. Refresh this report.' }, 409);
        sharedReports.add(DEVELOPMENT_REPORT);
        json({ testId: DEVELOPMENT_REPORT, isPublic: true, visibilityRevision: 1 });
      });
      return;
    }
    if (path === reportPath || path === publicPath) {
      if (path === publicPath && !sharedReports.has(DEVELOPMENT_REPORT)) return json({ error: 'not_found' }, 404);
      const metrics = { lcp: 1250, cls: 0, fcp: 850, ttfb: 150, load: 1600 };
      return json({ userId: DEVELOPMENT_USER, result: {
        ...(path === publicPath ? {} : {enrichments:enrichmentFixtures}),
        id: DEVELOPMENT_REPORT, name: 'Local sharing review', description: '', url: 'https://example.test/',
        capturedAt: '2026-12-08T12:00:00Z', browser: 'chromium', browserVersion: '142', agent: 'Local development',
        viewport: '1440 × 900', network: 'Unthrottled', timeout: 30000, advanced: {}, source: 'agent',
        screenshot: null, hasVideo: false, sample: false, metrics, traceId: null,
        isPublic: sharedReports.has(DEVELOPMENT_REPORT), visibilityRevision: sharedReports.has(DEVELOPMENT_REPORT) ? 1 : 0,
        summary: { version: 1, provenance: 'native', scope: 'navigation', availability: 'partial', metrics,
          definitions: { cls: 'session-window', ttfb: 'navigation-to-response-start', load: 'navigation-to-load-end', transferBytes: 'har-observed-transfer' } },
        artifactSource: { baseUrl: path + '/artifacts/', files: path === publicPath ? [] : Object.keys(observationFixtures) },
      } });
    }
  }
  if (['tests', 'pending-tests', 'run-history'].some(name => path === `/web/api/v1/cbt/${name}`)) {
    let runs = [];
    if (process.env.CBT_DEV_HISTORY_FIXTURES === 'true') {
      const kind = path.split('/').at(-1);
      runs = Array.from({ length: 31 }, (_, index) => {
        const uuid = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
        const capturedAt = new Date(Date.now() - 120_000 - (index + 1) * 1000).toISOString();
        return {
          id: kind === 'tests' ? `${capturedAt.slice(0, 10).replaceAll('-', '_')}_12_00_00_${uuid}` : uuid,
          name: 'Name-only needle', url: `https://${index < 26 ? 'target' : 'another'}.example/case/${index + 1}`,
          browser: index % 2 ? 'chrome' : 'chromium', location: 'Local development', locationSlug: 'local',
          createdAt: capturedAt, capturedAt, finishedAt: capturedAt, runNumber: kind === 'tests' ? undefined : null,
          status: kind === 'tests' ? 'completed' : kind === 'run-history' ? index === 30 ? 'cancelled' : 'failed' : 'scheduled',
          cancelRequested: false, sample: true,
        };
      });
      const params = new URL(request.url, 'https://localhost').searchParams;
      if (kind === 'tests' && params.get('source') === 'webpagetest') runs = [];
      runs = runs.filter(run => (!params.get('url') || run.url.toLowerCase().includes(params.get('url').toLowerCase()))
        && (!params.get('browser') || run.browser === params.get('browser'))
        && (!params.get('status') || run.status === params.get('status'))
        && (!params.get('from') || Date.parse(run.createdAt) >= Date.parse(params.get('from')))
        && (!params.get('to') || Date.parse(run.createdAt) < Date.parse(params.get('to'))));
    }
    const params = new URL(request.url, 'https://localhost').searchParams;
    const limit = Number(params.get('limit')) || 25, offset = Number(params.get('offset')) || 0;
    return json({ userId: DEVELOPMENT_USER, runs: runs.slice(offset, offset + limit), total: runs.length,
      limit, offset, hasMore: offset + limit < runs.length });
  }
  if (request.method === 'POST' && /^\/web\/api\/v1\/cbt\/(runs|batches)(?:\/|$)/.test(path))
    return json({ error: DEVELOPMENT_SUBMISSION_ERROR }, 501);
  return json({ error: 'This operation is not available in the local development fixture.' }, 404);
}

export function createDevelopmentApi(credentials) {
  return createServer(credentials, developmentApi);
}
