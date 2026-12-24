import {readBulkList,readBulkProgress,readBulkAllowanceDetails,CBT_BULK_ALLOWANCE_MESSAGE} from '../shared/telescope-bulk.ts';
import {
  TELESCOPE_MAX_RUN_COUNT,
  TELESCOPE_MAX_SCRIPT_STEPS,
  parseTelescopeCaptureSettings,
  parseTelescopeScriptSteps,
} from "../shared/telescope-run-options.ts";
import { localBrowserInventory, type BrowserEnvironment } from "./browser-inventory.ts";
import {
  parseTelescopeCaptureOptions,
  TELESCOPE_CAPTURE_OPTION_KEYS,
} from "../shared/telescope-capture-options.ts";

type ManagedEnvironment = BrowserEnvironment & {
  CORRIDORA_API_URL?: string;
  TELESCOPE_LOCAL_PROFILE?: string;
  TELESCOPE_LOCAL_MANAGED_RUNS?: string;
  TELESCOPE_MANAGED_OPERATOR_ONLY?: string;
  TELESCOPE_MANAGED_RELAY_TOKEN?: string;
};

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TELESCOPE_TENANT_HEADER = "x-corridora-tenant-id";
const RESULT_ID =
  /^\d{4}_\d{2}_\d{2}_\d{2}_\d{2}_\d{2}_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SUBMISSION_KEYS = new Set([
  "url",
  "browser",
  "timeout",
  "name",
  "requestId",
  "runCount",
  "repeatView",
  "scriptSteps",
  "publicResult",
  "width",
  "height",
  "cpuThrottle",
  "lighthouse",
  ...TELESCOPE_CAPTURE_OPTION_KEYS,
]);
const RUN_STATUSES = new Set(["scheduled", "running", "passed", "failed", "cancelled"]);
const MAX_REQUEST_JSON = 128 * 1024;
// Group responses repeat bounded run metadata and include the script only on the primary run.
const MAX_RESPONSE_JSON = 64 * 1024;
const MAX_RUN_CHARGE = TELESCOPE_MAX_RUN_COUNT * (4 * (1 + TELESCOPE_MAX_SCRIPT_STEPS) + 1);
const SESSION_VALUE = /^[a-zA-Z0-9._~-]+$/;
const ERROR_MESSAGES: Record<number, string> = {
  400: "Check the page address and test options.",
  401: "Your Corridora session has expired. Sign in again.",
  403: "This test request is unavailable for this account or target.",
  404: "This test run is unavailable.",
  409: "This test was already submitted or changed. Refresh its status.",
  413: "The test request is too large.",
  415: "Tests require a JSON request.",
  429: "You’ve reached a CBT run limit. Sign in for your account allowance or try again after the limit resets.",
  503: "The run location is temporarily unavailable. Try again shortly.",
};

type JsonRecord = Record<string, unknown>;

function jsonObject(value: unknown): value is JsonRecord {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function json(status: number, value: unknown, headers?: Record<string, string>): Response {
  return Response.json(value, {
    status,
    headers: {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}

function failure(
  status: number,
  message = ERROR_MESSAGES[status] ?? ERROR_MESSAGES[503],
): Response {
  return json(status, { error: message });
}

function retryHeaders(response: Response) {
  const retryAfter = response.headers.get("retry-after");
  return retryAfter && /^[1-9]\d{0,7}$/.test(retryAfter)
    ? { "retry-after": retryAfter }
    : undefined;
}

export function managedRunLocation(environment: ManagedEnvironment): boolean {
  return (
    environment.TELESCOPE_LOCAL_PROFILE === "run-location" &&
    environment.TELESCOPE_LOCAL_MANAGED_RUNS === "true"
  );
}

export function runLocationAccess(environment: ManagedEnvironment): "account" | "operator" {
  if (!managedRunLocation(environment) || environment.TELESCOPE_MANAGED_OPERATOR_ONLY === "true")
    return "operator";
  return "account";
}

export function managedRunConfiguration(
  environment: ManagedEnvironment,
): { origin: string; token: string } | null {
  if (!managedRunLocation(environment)) return null;
  const token = environment.TELESCOPE_MANAGED_RELAY_TOKEN?.trim();
  if (!token || !/^[a-z0-9_-]{32,256}$/i.test(token)) return null;
  try {
    const base = new URL(environment.CORRIDORA_API_URL ?? "");
    if (
      base.protocol === "https:" &&
      base.pathname === "/" &&
      !base.username &&
      !base.password &&
      !base.search &&
      !base.hash
    ) {
      return { origin: base.origin, token };
    }
  } catch {
    return null;
  }
  return null;
}

async function readBoundedJson(
  message: Request | Response,
  maxBytes: number,
): Promise<JsonRecord | null> {
  if (
    message.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json" ||
    !message.body
  )
    return null;
  const reader = message.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        throw new RangeError("JSON size limit");
      }
      bytes.set(value, length);
      length += value.length;
    }
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)),
    );
    return jsonObject(value) ? value : null;
  } finally {
    reader.releaseLock();
  }
}

function relayRoute(path: string, method: string) {
  if(path==='bulk'&&method==='GET')return {submission:false,id:null,bulk:false,deferred:true,retry:false,index:true};
  if(path==='bulk'&&method==='POST')return {submission:true,id:null,bulk:false,deferred:true,retry:false};
  const deferred=/^bulk\/([a-f0-9-]+)(?:\/(cancel)|\/children\/([a-f0-9-]+)\/(cancel|retry))?$/.exec(path);
  if(deferred){if(!UUID.test(deferred[1])||(deferred[3]&&!UUID.test(deferred[3]))||(deferred[2]||deferred[3]?method!=='POST':method!=='GET'))return null;return {submission:false,id:deferred[1],bulk:false,deferred:true,retry:deferred[4]==='retry'};}

  if (path === "quota" && method === "GET")
    return { submission: false, id: null, bulk: false, quota: true };
  if (["runs", "batches"].includes(path) && method === "POST")
    return { submission: true, id: null, bulk: path === "batches" };
  const match = /^(?:runs|batches)\/([a-f0-9-]+)(\/cancel)?$/.exec(path);
  if (!match || !UUID.test(match[1]) || (match[2] ? method !== "POST" : method !== "GET"))
    return null;
  return { submission: false, id: match[1], bulk: path.startsWith("batches/") };
}

function submissionData(value: JsonRecord | null): JsonRecord | null {
  if (!value || Object.keys(value).some((key) => !SUBMISSION_KEYS.has(key))) return null;
  const {
    url,
    browser,
    timeout,
    name,
    requestId,
    runCount,
    repeatView,
    scriptSteps,
    publicResult,
    lighthouse,
  } = value;
  if (
    typeof url !== "string" ||
    url.length > 2048 ||
    (browser !== undefined && (typeof browser !== "string" || browser.length > 24)) ||
    typeof timeout !== "number" ||
    !Number.isInteger(timeout) ||
    timeout < 1000 ||
    timeout > 120_000 ||
    typeof requestId !== "string" ||
    !UUID.test(requestId) ||
    (name !== undefined && (typeof name !== "string" || name.length > 120)) ||
    (runCount !== undefined && !boundedInteger(runCount, TELESCOPE_MAX_RUN_COUNT)) ||
    (repeatView !== undefined && typeof repeatView !== "boolean") ||
    (lighthouse !== undefined && typeof lighthouse !== "boolean") ||
    (publicResult !== undefined && typeof publicResult !== "boolean")
  )
    return null;
  const script = scriptSteps === undefined ? undefined : parseTelescopeScriptSteps(scriptSteps);
  if (script === null) return null;
  const captureSettings = parseTelescopeCaptureSettings(value, browser);
  if (!captureSettings) return null;
  let extended;
  try {
    extended = parseTelescopeCaptureOptions(
      value,
      typeof browser === "string" ? browser : undefined,
      url,
    );
  } catch {
    return null;
  }
  return {
    url,
    browser,
    timeout,
    requestId,
    name,
    runCount,
    repeatView,
    scriptSteps: script,
    publicResult,
    lighthouse,
    ...captureSettings,
    ...extended,
  };
}

function boundedInteger(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

function runData(value: unknown, expectedId: string | null) {
  if (!jsonObject(value)) return null;
  const {
    id,
    status,
    url,
    browser,
    timeout,
    name,
    createdAt,
    cancelRequested,
    runCount,
    runNumber,
    repeatView,
  } = value;
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    (expectedId && id !== expectedId) ||
    typeof status !== "string" ||
    !RUN_STATUSES.has(status) ||
    typeof url !== "string" ||
    typeof browser !== "string" ||
    typeof timeout !== "number" ||
    !Number.isInteger(timeout) ||
    (name !== undefined && name !== null && typeof name !== "string") ||
    typeof createdAt !== "string" ||
    !Number.isFinite(Date.parse(createdAt))
  )
    return null;
  const publication = publicationData(value.publication);
  const captureSettings = parseTelescopeCaptureSettings(value, browser);
  if (!captureSettings) return null;
  return {
    id,
    status,
    url,
    browser,
    timeout,
    name,
    createdAt,
    cancelRequested: cancelRequested === true,
    publication,
    publicResult: value.publicResult === true ? true : undefined,
    runCount: boundedInteger(runCount, TELESCOPE_MAX_RUN_COUNT) ? runCount : undefined,
    runNumber: boundedInteger(runNumber, 20) ? runNumber : undefined,
    repeatView: typeof repeatView === "boolean" ? repeatView : undefined,
    ...captureSettings,
  };
}

function groupedRunData(value: unknown, primaryId: string, bulk = false) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !boundedInteger(value.length, bulk ? 20 : TELESCOPE_MAX_RUN_COUNT))
    return null;
  const seen = new Set<string>();
  const runs = [];
  for (const [index, item] of value.entries()) {
    const run = runData(item, !bulk && index === 0 ? primaryId : null);
    if (!run || run.runNumber !== index + 1 || seen.has(run.id)) return null;
    seen.add(run.id);
    runs.push(run);
  }
  return runs;
}

function publicationData(value: unknown) {
  if (!jsonObject(value) || (value.status !== "pending" && value.status !== "saved"))
    return undefined;
  if (
    value.status === "saved" &&
    typeof value.resultId === "string" &&
    RESULT_ID.test(value.resultId)
  ) {
    return {
      status: value.status,
      resultId: value.resultId,
      ...(value.isPublic === true ? { isPublic: true } : {}),
    };
  }
  return { status: value.status };
}

function quotaWindow(value: unknown) {
  if (!jsonObject(value)) return null;
  const { limit, used, resetsAt } = value;
  if (
    (limit !== null && (typeof limit !== "string" || !/^\d{1,19}$/.test(limit))) ||
    typeof used !== "number" ||
    !Number.isSafeInteger(used) ||
    used < 0 ||
    typeof resetsAt !== "string" ||
    !Number.isFinite(Date.parse(resetsAt))
  )
    return null;
  return { limit, used, resetsAt };
}

function quotaData(value: unknown) {
  if (!jsonObject(value)) return undefined;
  const daily = quotaWindow(value.daily);
  const monthly = quotaWindow(value.monthly);
  const maxFrameRate = value.maxFrameRate;
  if (maxFrameRate !== undefined && (typeof maxFrameRate !== "number" || !Number.isInteger(maxFrameRate) || maxFrameRate < 0 || maxFrameRate > 60)) return undefined;
  return daily && monthly ? { daily, monthly, ...(maxFrameRate !== undefined ? { maxFrameRate } : {}) } : undefined;
}

/** Relay fixed managed operations without disclosing the location credential or controller. */
export async function relayManagedRun(
  request: Request,
  path: string,
  environment: ManagedEnvironment,
  sessionCookie?: string,
  perform: typeof fetch = fetch,
  locationBase = "",
  anonymous?: { cookie?: string; clientIp: string },
): Promise<Response> {
  if (!managedRunLocation(environment)) return failure(404);
  const route = relayRoute(path, request.method);
  if (!route) return failure(404);
  const deferred="deferred" in route&&route.deferred;
  if (!sessionCookie && !anonymous) return failure(401, "Sign in to run tests at this location.");
  if (sessionCookie && !SESSION_VALUE.test(sessionCookie)) return failure(401);
  if (!sessionCookie && (runLocationAccess(environment) === "operator" || route.bulk || deferred)) return failure(403);
  const config = managedRunConfiguration(environment);
  if (!config) return failure(503);
  const source = new URL(request.url);
  if (source.search) return failure(400);
  if (request.method === "POST" && request.headers.get("origin") !== source.origin) {
    return failure(403, "Submit the run from the Telescope page.");
  }
  const workspace = request.headers.get(TELESCOPE_TENANT_HEADER);
  if (workspace !== null && !UUID.test(workspace)) return failure(400, "Choose a valid workspace.");
  const headers = new Headers({
    accept: "application/json",
    authorization: `Bearer ${config.token}`,
    ...(sessionCookie ? { cookie: `corridora_session=${sessionCookie}` } : {}),
  });
  if (!sessionCookie && anonymous) {
    if (!anonymous.cookie && !("quota" in route)) return failure(401, "Refresh your allowance to initialize anonymous testing.");
    if (workspace) return failure(403);
    if (anonymous.cookie && /^[A-Za-z0-9_.-]{1,256}$/.test(anonymous.cookie)) headers.set("cookie", `cbt_anonymous=${anonymous.cookie}`);
    headers.set("x-telescope-client-ip", anonymous.clientIp);
    if (route.submission) {
      const challenge = request.headers.get("x-telescope-turnstile-token");
      if (challenge && challenge.length <= 2048) headers.set("x-telescope-turnstile-token", challenge);
    }
  }
  if (locationBase) headers.set("x-telescope-location-base", locationBase);
  if (workspace) headers.set(TELESCOPE_TENANT_HEADER, workspace);

  let body: string | undefined;
  if (request.method === "POST") {
    headers.set("origin", source.origin);
    headers.set("content-type", "application/json");
    body = "{}";
    if(deferred&&'retry' in route&&route.retry){const input=await readBoundedJson(request,1024).catch(()=>null);if(!input||Object.keys(input).length!==1||typeof input.requestId!=='string'||!UUID.test(input.requestId))return failure(400);body=JSON.stringify({requestId:input.requestId});}
  }
  if (route.submission) {
    if (
      request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !==
      "application/json"
    )
      return failure(415);
    try {
      const input = await readBoundedJson(request, route.bulk || deferred ? 256 * 1024 : MAX_REQUEST_JSON);
      let data: JsonRecord | null;
      if(deferred){
        if(!input||Object.keys(input).some(key=>!['urls','configuration','requestId'].includes(key))||!Array.isArray(input.urls)||input.urls.length<1||input.urls.length>100||input.urls.some(url=>typeof url!=='string'||url.length>2048)||!jsonObject(input.configuration)||'url' in input.configuration||'requestId' in input.configuration||typeof input.requestId!=='string'||!UUID.test(input.requestId))return failure(400);
        if(jsonObject(input.configuration.auth)&&!('origin' in input.configuration.auth)&&new Set(input.urls.map(url=>new URL(String(url)).origin)).size>1)return failure(400,'Set an explicit HTTP authentication origin for a mixed-origin URL list.');
        const parsed=submissionData({...input.configuration,url:input.urls[0],requestId:input.requestId});if(!parsed)return failure(400);
        const {url:_url,requestId:_id,...configuration}=parsed;data={urls:input.urls,configuration,requestId:input.requestId};
      } else if (route.bulk) {
        if (
          !input ||
          Object.keys(input).some((key) => key !== "tests" && key !== "requestId") ||
          typeof input.requestId !== "string" ||
          !UUID.test(input.requestId) ||
          !Array.isArray(input.tests) ||
          input.tests.length < 1 ||
          input.tests.length > 20
        )
          return failure(400);
        const tests = input.tests.map((test) => {
          if (!jsonObject(test) || "requestId" in test) return null;
          const parsed = submissionData({ ...test, requestId: input.requestId });
          if (!parsed) return null;
          const { requestId: _requestId, ...options } = parsed;
          return options;
        });
        if (tests.some((test) => !test)) return failure(400);
        data = { requestId: input.requestId, tests };
      } else data = submissionData(input);
      if (!data) return failure(400);
      const { browsers } = localBrowserInventory(environment);
      if (!browsers.length)
        return failure(503, "The browser inventory is unavailable at this location.");
      const tests = deferred ? [data.configuration as JsonRecord] : route.bulk ? (data.tests as JsonRecord[]) : [data];
      if (
        tests.some(
          (test) =>
            test.browser !== undefined &&
            !browsers.some((browser) => browser.value === test.browser),
        )
      ) {
        return failure(400, "Choose a browser installed at this location.");
      }
      body = JSON.stringify(data);
    } catch (cause) {
      return failure(cause instanceof RangeError ? 413 : 400);
    }
  }

  try {
    const response = await perform(new URL(`/web/api/v1/cbt/${path}`, config.origin), {
      method: request.method,
      body,
      headers,
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
    });
    if (!response.ok && response.status !== 429) {
      if(deferred){const failureBody=await readBoundedJson(response,8192).catch(()=>null);if(failureBody?.error==='telescope_private_settings_required')return failure(400,'Private settings have expired. Enter them again in a new individual test.');if(response.status===410)return failure(410,'Bulk details have expired. Use a new explicit submission.');}
      void response.body?.cancel().catch(() => {});
      const status = Object.hasOwn(ERROR_MESSAGES, response.status) ? response.status : 503;
      return json(status, { error: ERROR_MESSAGES[status] }, retryHeaders(response));
    }
    const respond = (status: number, value: unknown, extra?: Record<string, string>) => {
      const output = json(status, value, extra);
      const cookie = response.headers.get("set-cookie");
      if (!sessionCookie && cookie && /^cbt_anonymous=[A-Za-z0-9_.-]{1,256}; Path=\/; Max-Age=31536000; HttpOnly; SameSite=Lax(?:; Secure)?$/.test(cookie)) output.headers.set("set-cookie", cookie);
      return output;
    };
    const value = await readBoundedJson(response, deferred ? 1024*1024 : MAX_RESPONSE_JSON);
    const quota = quotaData(value?.quota);
    if (response.status === 429) {
      const details=deferred&&value?.error==='bulk_run_allowance_exceeded'?readBulkAllowanceDetails(value.details):null;
      if(details)return respond(429,{error:CBT_BULK_ALLOWANCE_MESSAGE,code:'bulk_run_allowance_exceeded',message:CBT_BULK_ALLOWANCE_MESSAGE,details},retryHeaders(response));
      return respond(429, { error: ERROR_MESSAGES[429], quota }, retryHeaders(response));
    }
    if ("quota" in route) return quota ? respond(200, { quota }) : failure(503);
    if(deferred&&'index' in route){const list=readBulkList(value);return list?respond(200,list):failure(503);}
    if(deferred&&!('retry' in route&&route.retry)){const progress=readBulkProgress(value);return progress?respond(response.status,progress):failure(503);}
    const run = runData(value?.run, deferred ? null : route.id);
    if (!run) return failure(503);
    const runs = groupedRunData(value?.runs, run.id, route.bulk);
    if (runs === null) return failure(503);
    const acceptedCharge = value?.acceptedCharge;
    const testIds =
      route.bulk &&
      Array.isArray(value?.testIds) &&
      value.testIds.length <= 20 &&
      value.testIds.every((id) => typeof id === "string" && UUID.test(id))
        ? value.testIds
        : undefined;
    return respond(response.status, {
      run,
      runs,
      quota,
      ...(route.bulk ? { batchId: run.id, testIds } : {}),
      acceptedCharge: boundedInteger(
        acceptedCharge,
        route.bulk ? 20 * MAX_RUN_CHARGE : MAX_RUN_CHARGE,
      )
        ? acceptedCharge
        : undefined,
    });
  } catch {
    return failure(503);
  }
}
