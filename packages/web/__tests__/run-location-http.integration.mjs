import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const jobId = "8e017a09-8da4-40ae-8442-65299d0b8430";
const organizationId = "76442fc9-c226-497c-903b-21b6cd98a843";
const localToken = "fixture-only-controller-token";
const centralUrl = "https://app.corridora.ai/cbt/results";
const centralOrigin = "https://app.corridora.ai";
const locationOrigin = "https://telescope-fixture.example.test";
const locationSelectUrl = "https://app.corridora.ai/cbt/locations";
const mountedBase = "/cbt/locations/fixture-region";
const proxyToken = "fixture-only-private-telescope-proxy-token";
const redirectTraceId = "b123456789abcdef0123456789abcdef";
const browserInventory = "chromium,chrome,chrome-beta,canary,edge,firefox,safari";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function chooseEssentialOnly(page) {
  const heading = page.getByRole("heading", { name: "Privacy preferences", exact: true });
  await heading.waitFor();
  await page.getByRole("button", { name: "Essential only", exact: true }).click();
  await heading.waitFor({ state: "hidden" });
  assert.equal(
    await page.getByRole("button", { name: "Privacy preferences", exact: true }).count(),
    0,
  );
}

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  try {
    playwright = require(
      join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "playwright"),
    );
  } catch {
    /* Optional browser dependency. */
  }
}

test("run location serves only operator runs and keeps saved capture access local", {
  timeout: 40_000,
}, async (t) => {
  const code = randomBytes(32).toString("base64url");
  const sessionId = `8e017a09-8da4-40ae-8442-65299d0b8431.${randomBytes(32).toString("base64url")}`;
  const exchanges = [];
  const api = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/web/api/v1/auth/cbt/exchange") {
      assert.equal(request.method, "POST");
      assert.equal(request.headers.origin, locationOrigin);
      assert.equal(request.headers.cookie, undefined);
      let body = "";
      for await (const chunk of request) body += chunk;
      const exchange = JSON.parse(body);
      exchanges.push(exchange);
      if (exchange.code !== code || exchanges.length !== 1) {
        response.writeHead(400).end("{}");
        return;
      }
      response.setHeader(
        "set-cookie",
        `corridora_session=${sessionId}; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax; Secure; Domain=.example.test`,
      );
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    assert.equal(request.url, "/web/api/v1/auth/me");
    const cookie = request.headers.cookie;
    response.end(
      JSON.stringify({
        user: {
          id: "fixture-user",
          username: "Fixture",
          is_system_admin: cookie !== "corridora_session=member",
        },
        demo_mode: cookie === "corridora_session=demo",
      }),
    );
  });
  const apiPort = await listen(api);
  t.after(() => new Promise((resolve) => api.close(resolve)));

  const exported = [];
  const ingest = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    exported.push({ path: request.url, headers: request.headers, payload: JSON.parse(body) });
    if (request.url === "/v1/traces" && body.includes(redirectTraceId)) {
      response.writeHead(307, { location: "/unexpected-redirect-target" }).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
  const ingestPort = await listen(ingest);
  t.after(() => new Promise((resolve) => ingest.close(resolve)));

  const calls = [];
  const job = {
    id: jobId,
    options: { url: "https://www.example.test/", browser: "firefox", timeout: 30_000 },
    status: "passed",
  };
  const controller = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    calls.push({
      path: request.url,
      method: request.method,
      body,
      authorization: request.headers.authorization,
      traceparent: request.headers.traceparent,
    });
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ job }));
  });
  const controllerPort = await listen(controller);
  t.after(() => new Promise((resolve) => controller.close(resolve)));

  const reservation = createServer();
  const uiPort = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const origin = `http://127.0.0.1:${uiPort}`;
  const ui = spawn(process.execPath, ["build/index.js"], {
    cwd: process.env.TELESCOPE_TEST_RUNTIME_DIR || new URL("../", import.meta.url),
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(uiPort),
      ORIGIN: locationOrigin,
      NODE_ENV: "production",
      CORRIDORA_API_URL: `http://127.0.0.1:${apiPort}`,
      TELESCOPE_LOCAL_PROFILE: "run-location",
      TELESCOPE_LOCAL_CENTRAL_URL: "https://app.corridora.ai/rum/cbt",
      CORRIDORA_DASHBOARD_URL: centralOrigin,
      TELESCOPE_LOCAL_CONTROLLER_URL: `http://127.0.0.1:${controllerPort}`,
      TELESCOPE_LOCAL_TOKEN: localToken,
      TELESCOPE_LOCAL_BROWSER: "chromium",
      TELESCOPE_LOCAL_BROWSERS: browserInventory,
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${ingestPort}`,
      OTEL_SERVER_KEY: "fixture-ingest-key",
      OTEL_SERVICE_NAME: "",
      OTEL_RESOURCE_ATTRIBUTES: "",
      OTEL_SERVICE_ROLE: "",
      CORRIDORA_OTEL_SINK: "0",
      OTEL_TRACING_ENABLED: "1",
      OTEL_CLIENT_TRACING_ENABLED: "1",
      TELESCOPE_CLIENT_TELEMETRY_ENABLED: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  for (const output of [ui.stdout, ui.stderr])
    output.on("data", (chunk) => {
      logs = (logs + chunk).slice(-16_000);
    });
  t.after(async () => {
    if (ui.exitCode === null) {
      ui.kill("SIGTERM");
      await once(ui, "exit");
    }
  });

  let health;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      health = await fetch(origin + "/cbt/health");
      break;
    } catch {
      /* Wait for the UI. */
    }
    if (ui.exitCode !== null) break;
    await delay(100);
  }
  assert.equal(health?.status, 200, logs);
  assert.deepEqual(await health.json(), { profile: "run-location", status: "ready" });
  const visit = (path, identity, init = {}) =>
    fetch(origin + path, {
      ...init,
      redirect: "manual",
      headers: {
        ...(identity ? { cookie: "corridora_session=" + identity } : {}),
        ...init.headers,
      },
    });

  const home = await visit("/cbt");
  assert.equal(home.status, 303);
  assert.equal(home.headers.get("location"), "/cbt/run");
  const anonymous = await visit("/cbt/run");
  assert.equal(anonymous.status, 303);
  const login = new URL(anonymous.headers.get("location"));
  assert.equal(login.origin + login.pathname, `${centralOrigin}/login`);
  const continuation = new URL(login.searchParams.get("redirect"), centralOrigin);
  assert.equal(continuation.pathname, "/cbt/auth/continue");
  assert.equal(continuation.searchParams.get("origin"), locationOrigin);
  assert.equal(continuation.searchParams.get("returnTo"), "/cbt/run");
  const verifierCookie = anonymous.headers.get("set-cookie").split(";")[0];
  assert.match(verifierCookie, /^__Host-corridora_telescope_sign_in=[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(anonymous.headers.get("set-cookie"), /Domain=/i);
  const verifier = verifierCookie.split("=")[1];
  assert.equal(
    continuation.searchParams.get("challenge"),
    createHash("sha256").update(verifier).digest("base64url"),
  );
  assert.ok(!login.href.includes(verifier));

  const progress = `/cbt/runs/${jobId}?otel=0`;
  const legacy = await visit(`/cbt/login?redirect=${encodeURIComponent(progress)}`, undefined, {
    headers: { cookie: verifierCookie },
  });
  assert.equal(legacy.status, 303);
  const legacyLogin = new URL(legacy.headers.get("location"));
  assert.equal(legacyLogin.origin + legacyLogin.pathname, `${centralOrigin}/login`);
  assert.equal(
    new URL(legacyLogin.searchParams.get("redirect"), centralOrigin).searchParams.get("returnTo"),
    progress,
  );
  const unsafe = await visit("/login?redirect=https%3A%2F%2Felsewhere.example.test");
  const unsafeLogin = new URL(unsafe.headers.get("location"));
  assert.equal(
    new URL(unsafeLogin.searchParams.get("redirect"), centralOrigin).searchParams.get("returnTo"),
    "/cbt/run",
  );
  assert.equal(
    (
      await visit("/cbt/auth-api/login", undefined, {
        method: "POST",
        headers: { "content-type": "application/json", origin: locationOrigin },
        body: "{}",
      })
    ).status,
    404,
  );

  const callback = `/cbt/auth/callback?code=${code}&returnTo=${encodeURIComponent(progress)}`;
  assert.equal((await visit(callback)).status, 400);
  assert.equal(
    (await visit(callback, undefined, { method: "HEAD", headers: { cookie: verifierCookie } }))
      .status,
    405,
  );
  assert.equal(
    (
      await visit(
        `/cbt/auth/callback?code=${code}&returnTo=%2F%2Felsewhere.example.test`,
        undefined,
        {
          headers: { cookie: verifierCookie },
        },
      )
    ).status,
    400,
  );
  assert.deepEqual(exchanges, []);
  const signedIn = await visit(callback, undefined, { headers: { cookie: verifierCookie } });
  assert.equal(signedIn.status, 303, logs);
  assert.equal(signedIn.headers.get("location"), progress);
  assert.equal(signedIn.headers.get("referrer-policy"), "no-referrer");
  assert.equal(signedIn.headers.get("cache-control"), "private, no-store");
  const session = signedIn.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("corridora_session="));
  assert.ok(session?.startsWith(`corridora_session=${sessionId};`));
  assert.match(session, /; HttpOnly; Secure; SameSite=Lax/i);
  assert.doesNotMatch(session, /Domain=/i);
  assert.ok(
    signedIn.headers
      .getSetCookie()
      .some((cookie) => cookie.startsWith("__Host-corridora_telescope_sign_in=;")),
  );
  assert.deepEqual(exchanges, [{ origin: locationOrigin, code, verifier }]);
  assert.equal(
    (await visit(callback, undefined, { headers: { cookie: verifierCookie } })).status,
    400,
  );
  assert.equal((await visit("/cbt/run", sessionId)).status, 200);
  const results = await visit("/cbt/results");
  assert.equal(results.status, 303);
  assert.equal(results.headers.get("location"), centralUrl);
  assert.equal((await visit("/preview/cbt/result", "admin")).status, 404);
  assert.equal(
    (await visit("/cbt/library-api/tests/import", "admin", { method: "POST" })).status,
    404,
  );

  const queue = "/cbt/local-api/jobs";
  const request = (options, additional = {}) => ({
    method: "POST",
    headers: { "content-type": "application/json", origin: locationOrigin },
    body: JSON.stringify({ options }),
    ...additional,
  });
  assert.equal((await visit(queue, undefined, request(job.options))).status, 401);
  for (const identity of ["member", "demo"]) {
    assert.equal((await visit(queue, identity, request(job.options))).status, 403);
    assert.equal((await visit("/cbt/run", identity)).status, 403);
  }
  assert.equal((await visit(queue, "admin")).status, 404);
  assert.equal((await visit("/cbt/local-api/results", "admin")).status, 404);
  const runPage = await visit("/cbt/run", "admin");
  assert.equal(runPage.status, 200);
  const html = await runPage.text();
  assert.match(html, /Run a test on this server/);
  assert.match(html, /Safari \(WebKit\)/);
  assert.ok(html.includes(centralUrl));
  assert.ok(html.includes('href="' + locationSelectUrl + '"'));
  assert.doesNotMatch(
    html,
    /Runs on this server|Design preview|captures stay on this server|saved captures remain on this server|Uploading to Corridora/,
  );

  assert.equal(
    (
      await visit(
        queue,
        "admin",
        request({ ...job.options, uploadUrl: "https://elsewhere.example.test/" }),
      )
    ).status,
    400,
  );
  assert.equal(
    (await visit(queue, "admin", request({ ...job.options, args: ["fixture-flag"] }))).status,
    400,
  );
  assert.equal(
    (await visit(queue, "admin", request({ ...job.options, browser: "opera" }))).status,
    400,
  );
  assert.equal(
    (await visit(queue, "admin", request({ ...job.options, url: "file:///private/capture.zip" })))
      .status,
    400,
  );
  assert.equal(
    (
      await visit(
        queue,
        "admin",
        request(job.options, {
          headers: {
            "content-type": "application/json",
            origin: "https://elsewhere.example.test/",
          },
        }),
      )
    ).status,
    403,
  );
  assert.deepEqual(calls, []);

  const traceId = "a123456789abcdef0123456789abcdef";
  const parentSpanId = "1234567890abcdef";
  const runRequest = request(job.options);
  runRequest.headers.traceparent = `00-${traceId}-${parentSpanId}-01`;
  assert.deepEqual(await (await visit(queue, "admin", runRequest)).json(), { job });
  assert.deepEqual(
    await (
      await visit(queue + "/" + jobId, "admin", {
        headers: { traceparent: runRequest.headers.traceparent },
      })
    ).json(),
    { job },
  );
  assert.deepEqual(
    calls.map((call) => [call.method, call.path]),
    [
      ["POST", "/api/local/jobs"],
      ["GET", "/api/local/jobs/" + jobId],
    ],
  );
  assert.deepEqual(JSON.parse(calls[0].body), { options: job.options });
  assert.ok(calls.every((call) => call.authorization === "Bearer " + localToken));

  const spans = () =>
    exported.flatMap((item) =>
      item.payload.resourceSpans.flatMap((resource) =>
        resource.scopeSpans.flatMap((scope) =>
          scope.spans
            .filter((span) => span.traceId === traceId)
            .map((span) => ({ item, resource: resource.resource.attributes, span })),
        ),
      ),
    );
  for (let attempt = 0; spans().length < 4 && attempt < 100; attempt++) await delay(30);
  assert.equal(spans().length, 4);
  const server = spans().find((raw) => raw.span.kind === 2 && raw.span.name.startsWith("POST "));
  const client = spans().find((raw) => raw.span.kind === 3 && raw.span.name.endsWith("job.submit"));
  assert.ok(server, "SvelteKit SERVER span");
  assert.ok(client, "Local controller CLIENT span");
  assert.equal(server.span.name, "POST /cbt/local-api/[...path]");
  assert.equal(server.span.parentSpanId, parentSpanId);
  assert.equal(client.span.name, "telescope.controller.job.submit");
  assert.equal(client.span.parentSpanId, server.span.spanId);
  assert.equal(calls[0].traceparent, `00-${traceId}-${client.span.spanId}-01`);
  for (const { item, resource } of spans()) {
    assert.equal(item.path, "/v1/traces");
    assert.equal(item.headers["x-corridora-key"], "fixture-ingest-key");
    assert.equal(item.headers["x-corridora-ingest-source"], "service_trace");
    assert.ok(
      resource.some(
        (attribute) =>
          attribute.key === "service.name" &&
          attribute.value.stringValue === "corridora-telescope-server",
      ),
    );
    const payload = JSON.stringify(item.payload);
    for (const privateValue of [
      localToken,
      jobId,
      job.options.url,
      "fixture-user",
      "fixture-ingest-key",
    ]) {
      assert.ok(!payload.includes(privateValue), "private request values stay outside OTLP spans");
    }
  }

  const timing = {
    route: "run",
    navigation: "document",
    startedAtUnixMs: Date.now() - 25,
    durationMs: 25,
  };
  const relay = (identity, payload = timing, source = locationOrigin, consent = "granted") =>
    visit("/cbt/telemetry/client", identity, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: source,
        ...(consent === null ? {} : { "x-corridora-analytics-consent": consent }),
      },
      body: JSON.stringify(payload),
    });
  assert.equal((await relay(undefined)).status, 401);
  for (const identity of ["member", "demo"]) assert.equal((await relay(identity)).status, 403);
  assert.equal((await relay("admin", timing, "https://elsewhere.example.test")).status, 403);
  assert.equal((await relay("admin", timing, locationOrigin, null)).status, 403);
  assert.equal((await relay("admin", timing, locationOrigin, "denied")).status, 403);
  assert.equal((await relay("admin", { ...timing, testUrl: job.options.url })).status, 400);
  assert.equal((await relay("admin")).status, 204);
  const browser = exported.filter((item) =>
    item.payload.resourceSpans[0].resource.attributes.some(
      (attribute) =>
        attribute.key === "service.name" &&
        attribute.value.stringValue === "corridora-telescope-client",
    ),
  );
  assert.equal(browser.length, 1);
  assert.equal(browser[0].path, "/v1/traces");
  assert.equal(browser[0].headers["x-corridora-key"], "fixture-ingest-key");
  assert.equal(
    browser[0].payload.resourceSpans[0].scopeSpans[0].spans[0].name,
    "telescope document run",
  );

  assert.equal(
    (
      await visit(queue + "/" + jobId, "admin", {
        headers: { traceparent: `00-${redirectTraceId}-${parentSpanId}-01` },
      })
    ).status,
    200,
  );
  const redirectExports = () =>
    exported.filter((item) => JSON.stringify(item.payload).includes(redirectTraceId));
  for (let attempt = 0; redirectExports().length < 2 && attempt < 100; attempt++) await delay(30);
  await delay(100);
  assert.equal(redirectExports().length, 2);
  assert.ok(
    exported.every((item) => item.path === "/v1/traces"),
    "span exports must never follow a collector redirect",
  );
  assert.ok(
    exported.every((item) => !JSON.stringify(item.payload).includes("/cbt/telemetry/client")),
    "relay requests must not generate SSR spans",
  );
});

test("run repetitions and extras use the selected workspace allowance", {
  timeout: 35_000,
  skip: !playwright,
}, async (t) => {
  const origin = await startManagedUI(t);
  const browser = await playwright.chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies([{ name: "corridora_session", value: "admin", url: origin }]);
  const page = await context.newPage();
  const run = {
    id: jobId,
    status: "scheduled",
    url: "https://example.com/",
    browser: "chromium",
    name: "Run options fixture",
  };
  let allowanceUnavailable = true;
  await page.route(`${origin}/cbt/managed-api/quota`, (route) => {
    if (allowanceUnavailable) return route.fulfill({ status: 503, json: { error: "unavailable" } });
    return route.continue();
  });
  let submitted;
  await page.route(`${origin}/cbt/managed-api/runs`, async (route) => {
    submitted = route.request().postDataJSON();
    assert.equal(route.request().headers()["x-corridora-tenant-id"], organizationId);
    await route.fulfill({ status: 202, json: { run } });
  });
  await page.route(`${origin}/cbt/managed-api/runs/${jobId}`, (route) =>
    route.fulfill({ json: { run } }),
  );
  await page.goto(origin + "/cbt/run");
  await chooseEssentialOnly(page);
  const balance = page.getByRole("status", { name: "Test steps remaining" });
  await balance.getByRole("button", { name: "Refresh allowance", exact: true }).waitFor();
  assert.deepEqual((await balance.locator("dd").allTextContents()).map(text => text.trim()), ["—", "—"]);
  allowanceUnavailable = false;
  await balance.getByRole("button", { name: "Refresh allowance", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent?.trim() === "93",
  );
  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: "Storefront team", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent?.trim() === "493",
  );
  assert.deepEqual((await balance.locator("dd").allTextContents()).map(text => text.trim()), ["493", "4,935"]);
  await page.getByRole("textbox", { name: "URL", exact: true }).fill(run.url);
  await page.getByRole("checkbox", { name: "Repeat view", exact: true }).check();
  await page.getByRole("checkbox", { name: "Run Lighthouse audit", exact: true }).check();
  await page.getByRole("button", { name: /^(Expand|Collapse) Advanced settings$/, exact: true }).click();
  const tracing = page.getByRole("checkbox", { name: "W3C Trace Context", exact: true });
  assert.equal(await tracing.isChecked(), false);
  await tracing.check();
  const charge = page.getByRole("region", { name: /^Test step breakdown/ });
  assert.equal(await charge.getByRole("button", { name: /^Expand Test step breakdown/ }).getAttribute("aria-expanded"), "false");
  await charge.getByRole("button", { name: /^Expand Test step breakdown/ }).click();
  assert.deepEqual(await charge.locator("dd").allTextContents(), ["1", "1", "0", "0", "1", "3"]);
  await page.getByRole("spinbutton", { name: "Number of runs" }).fill("2");
  assert.deepEqual(await charge.locator("dd").allTextContents(), ["2", "2", "0", "0", "2", "6"]);
  await page.getByRole("combobox", { name: "Lighthouse steps", exact: true }).click();
  await page.getByRole("option", { name: "Every step", exact: true }).click();
  assert.deepEqual(await charge.locator("dd").allTextContents(), ["2", "2", "0", "0", "4", "8"]);
  await page.getByRole("button", { name: "Run test", exact: true }).click();
  await page.waitForURL((url) => url.pathname === `/cbt/runs/${jobId}`);
  assert.equal(submitted.url, run.url);
  assert.equal(submitted.traceContext, true);
  assert.equal(submitted.runCount, 2);
  assert.equal(submitted.repeatView, true);
  assert.equal(submitted.lighthouse, true);
  assert.equal(submitted.publicResult, false);
});

test("Lighthouse is unavailable without a capable runner and rejects authenticated configurations", {
  timeout: 35_000,
  skip: !playwright,
}, async (t) => {
  const browser = await playwright.chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const available of [false, true]) {
    const origin = await startManagedUI(t, undefined, false, "", available);
    const context = await browser.newContext();
    await context.addCookies([{ name: "corridora_session", value: "admin", url: origin }]);
    const page = await context.newPage();
    await page.goto(origin + "/cbt/run");
    await chooseEssentialOnly(page);
    const audit = page.getByRole("checkbox", { name: "Run Lighthouse audit", exact: true });
    assert.equal(await audit.isDisabled(), !available);
    if (available) {
      await page.getByRole("textbox", { name: "URL", exact: true }).fill("https://example.com/");
      await audit.check();
      await page.getByRole("button", { name: /^(Expand|Collapse) Advanced settings$/, exact: true }).click();
      await page.getByRole("tab", { name: "Authentication", exact: true }).click();
      await page.getByRole("checkbox", { name: "Use endpoint authentication", exact: true }).check();
      await page.getByRole("textbox", { name: "Username", exact: true }).fill("fixture-user");
      await page.getByRole("tabpanel", { name: "Authentication", exact: true }).locator('input[type="password"]').fill("fixture-password");
      await page.getByRole("textbox", { name: "Login endpoint", exact: true }).fill("https://example.com/login");
      assert.equal(await page.getByRole("checkbox", { name: "Capture as step 1", exact: true }).isChecked(), true);
      assert.equal(await page.getByLabel("HTTP method", { exact: true }).inputValue(), "POST");
      const exclusion = page.getByRole("textbox", { name: "Header to exclude from capture", exact: true });
      assert.equal(await exclusion.getAttribute("autocomplete"), "off");
      await exclusion.fill("X-Session");
      await page.getByRole("button", { name: "Add header", exact: true }).click();
      await page.getByRole("button", { name: "Remove x-session filter", exact: true }).waitFor();
      await page.getByText("Lighthouse requires an unauthenticated starting page without device profiles, custom browser flags, or request modifications.", { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Run test", exact: true }).isDisabled(), true);
      await audit.uncheck();
      assert.equal(await page.getByRole("button", { name: "Run test", exact: true }).isDisabled(), false);
    }
    await context.close();
  }
});

async function startManagedUI(t, siteKey, operatorOnly = false, locationBase = "", lighthouse = true) {
  const reservation = createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const sessionFixture = `
    const realFetch = globalThis.fetch;
    globalThis.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.href === 'https://api.example.test/web/api/v1/cbt/location-capabilities') {
        const request = new Request(input, options);
        if (request.headers.get('authorization') !== 'Bearer fixture-only-managed-run-relay-token') throw new Error('Missing managed location credentials.');
        return Promise.resolve(Response.json({ lighthouse: ${lighthouse}, optionsVersion: 11, devices: [] }));
      }
      const runsPath = '/web/api/v1/cbt/runs';
      if (url.href === 'https://api.example.test/web/api/v1/cbt/quota') {
        const request = new Request(input, options);
        const cookie = request.headers.get('cookie');
        if (!cookie || cookie === 'cbt_anonymous=fixture.signed') {
          if (request.headers.get('x-telescope-client-ip') !== '127.0.0.1') throw new Error('Anonymous quota must use the server client address.');
          return Promise.resolve(Response.json({ quota: {
            daily: { limit: '5', used: 0, resetsAt: '2026-12-11T00:00:00Z' },
            monthly: { limit: '25', used: 0, resetsAt: '2027-01-01T00:00:00Z' },
          } }, { headers: { 'set-cookie': 'cbt_anonymous=fixture.signed; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax' } }));
        }
        if (!['corridora_session=admin', 'corridora_session=member'].includes(cookie)) return Promise.resolve(Response.json({}, { status: 401 }));
        const workspace = request.headers.get('x-corridora-tenant-id');
        if (workspace && workspace !== '${organizationId}') return Promise.resolve(Response.json({}, { status: 403 }));
        return Promise.resolve(Response.json({ quota: {
          daily: { limit: workspace ? '500' : '100', used: 7, resetsAt: '2026-12-04T00:00:00Z' },
          monthly: { limit: workspace ? '5000' : '1000', used: 65, resetsAt: '2027-01-01T00:00:00Z' },
        } }));
      }
      if (url.origin === 'https://api.example.test'
        && [runsPath, runsPath + '/${jobId}', runsPath + '/${jobId}/cancel'].includes(url.pathname)) {
        const request = new Request(input, options);
        const headers = request.headers;
        const cookie = headers.get('cookie');
        const anonymous = cookie === 'cbt_anonymous=fixture.signed';
        if (anonymous) {
          if (headers.get('x-telescope-client-ip') !== '127.0.0.1') throw new Error('Client address must be server derived.');
          if (url.pathname === runsPath && request.method === 'POST' && headers.get('x-telescope-turnstile-token') !== 'fresh-fixture-challenge') return Promise.resolve(Response.json({}, { status: 403 }));
        } else if (!cookie) return Promise.resolve(Response.json({}, { status: 401 }));
        else if (headers.has('x-telescope-client-ip')) throw new Error('Account runs must omit the browser address.');
        if (cookie === 'corridora_session=demo') return Promise.resolve(Response.json({}, { status: 403 }));
        if (!anonymous && !['corridora_session=member', 'corridora_session=admin'].includes(cookie)) return Promise.resolve(Response.json({}, { status: 401 }));
        const workspace = headers.get('x-corridora-tenant-id');
        if (workspace && workspace !== '${organizationId}') return Promise.resolve(Response.json({}, { status: 403 }));
        const submitting = url.pathname === runsPath && request.method === 'POST';
        return Promise.resolve(Response.json({
          run: { id: '${jobId}', url: 'https://example.com/', browser: 'chromium', timeout: 30_000,
            status: url.pathname.endsWith('/cancel') ? 'cancelled' : 'scheduled',
            name: workspace ? 'Organization run' : null, createdAt: '2026-11-29T20:00:00.000Z' },
        }, { status: submitting ? 202 : 200 }));
      }
      if (url.href !== 'https://api.example.test/web/api/v1/auth/me') return realFetch(input, options);
      const cookie = new Request(input, options).headers.get('cookie');
      const identity = cookie?.replace(/^corridora_session=/, '');
      if (!['admin', 'member', 'demo'].includes(identity)) return Promise.resolve(Response.json({}, { status: 401 }));
      return Promise.resolve(Response.json({
        user: { id: 'fixture-user', username: 'Fixture', is_system_admin: identity !== 'member' },
        demo_mode: identity === 'demo',
        tenants: [{ id: '${organizationId}', slug: 'storefront', name: 'Storefront team', role: identity === 'member' ? 'member' : 'system_admin',
          member_role: identity === 'admin' ? 'tenant_admin' : 'member', is_member: true, is_active: true }],
      }));
    };
  `;
  const ui = spawn(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(sessionFixture)}`, "build/index.js"],
    {
      cwd: process.env.TELESCOPE_TEST_RUNTIME_DIR || new URL("../", import.meta.url),
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: String(port),
        ORIGIN: origin,
        NODE_ENV: "production",
        OTEL_TRACING_ENABLED: "0",
        CORRIDORA_API_URL: "https://api.example.test",
        CORRIDORA_DASHBOARD_URL: centralOrigin,
        TELESCOPE_LOCAL_PROFILE: "run-location",
        TELESCOPE_LOCAL_MANAGED_RUNS: "true",
        TELESCOPE_LOCAL_UI_BASE: locationBase,
        TELESCOPE_LOCATION_PROXY_TOKEN: locationBase ? proxyToken : "",
        TELESCOPE_MANAGED_OPERATOR_ONLY: String(operatorOnly),
        TELESCOPE_LOCAL_BROWSER: "chromium",
        TELESCOPE_LOCAL_BROWSERS: browserInventory,
        TELESCOPE_LOCAL_CONTROLLER_URL: "http://127.0.0.1:4321",
        TELESCOPE_LOCAL_TOKEN: localToken,
        TELESCOPE_MANAGED_RELAY_TOKEN: "fixture-only-managed-run-relay-token",
        TELESCOPE_TURNSTILE_SITE_KEY: siteKey,
        CORRIDORA_TURNSTILE_SITE_KEY: "signup-fixture-site-key",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let logs = "";
  for (const output of [ui.stdout, ui.stderr])
    output.on("data", (chunk) => {
      logs = (logs + chunk).slice(-16_000);
    });
  t.after(async () => {
    if (ui.exitCode === null) {
      ui.kill("SIGTERM");
      await once(ui, "exit");
    }
  });
  for (let attempt = 0; attempt < 100 && ui.exitCode === null; attempt++) {
    const health = locationBase ? `${locationBase}/health` : "/cbt/health";
    const headers = locationBase ? { "x-corridora-telescope-proxy-token": proxyToken } : {};
    try {
      if ((await fetch(origin + health, { headers })).ok) return origin;
    } catch {
      /* Wait for the UI. */
    }
    await delay(100);
  }
  assert.fail(logs || "Managed run location did not start.");
}

test("standalone managed runs admit anonymous browsers with private cookies and a fresh challenge", {
  timeout: 40_000,
}, async t => {
  const origin = await startManagedUI(t, "stale-guest-fixture-site-key");
  const progress = `/cbt/runs/${jobId}`;
  for (const path of ["/cbt/run", progress]) {
    const response = await fetch(origin + path, { redirect: "manual" });
    assert.equal(response.status, 200);
    const html = await response.text();
    if (path === "/cbt/run") assert.match(html, /5 test steps per day and 25 per month/);
  }
  const quota = await fetch(origin + "/cbt/managed-api/quota", { headers: { "x-telescope-client-ip": "198.51.100.99", "cf-connecting-ip": "198.51.100.98" } });
  assert.equal(quota.status, 200);
  assert.equal((await quota.json()).quota.daily.limit, "5");
  const capability = quota.headers.get("set-cookie");
  assert.match(capability, /^cbt_anonymous=fixture.signed;.*HttpOnly; SameSite=Lax$/);
  const cookie = capability.split(";")[0];
  const runApi = `${origin}/cbt/managed-api/runs`;
  const post = {
    method: "POST",
    headers: { origin, "content-type": "application/json", "cf-connecting-ip": "192.0.2.45" },
    body: JSON.stringify({ url: "https://example.com/", browser: "chromium", timeout: 30_000, requestId: jobId }),
  };
  assert.equal((await fetch(runApi, post)).status, 401);
  assert.equal((await fetch(runApi, { ...post, headers: { ...post.headers, cookie } })).status, 403);
  const accepted = await fetch(runApi, { ...post, headers: { ...post.headers, cookie, "x-telescope-turnstile-token": "fresh-fixture-challenge" } });
  assert.equal(accepted.status, 202);
  assert.equal((await accepted.json()).run.id, jobId);
  assert.equal((await fetch(`${runApi}/${jobId}`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${runApi}/${jobId}/cancel`, { method: "POST", headers: { origin, cookie } })).status, 200);
  assert.equal((await fetch(origin + "/cbt/run", { headers: { cookie: "corridora_session=demo" } })).status, 403);
  assert.equal((await fetch(runApi, { ...post, headers: { ...post.headers, cookie: "corridora_session=member" } })).status, 202);
  await t.test("an anonymous visitor completes the security check and queues a run in the browser", { skip: !playwright, timeout: 20_000 }, async () => {
    const browser = await playwright.chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(5_000);
      await page.addInitScript(() => {
        window.turnstile = {
          render(_container, options) { window.setTimeout(() => options.callback('fresh-fixture-challenge'), 0); return 'fixture-widget'; },
          reset() {}, remove() {},
        };
      });
      await page.goto(origin + '/cbt/run');
      await chooseEssentialOnly(page);
      await page.getByRole('textbox', { name: 'URL', exact: true }).fill('https://example.com/');
      const submit = page.getByRole('button', { name: 'Run test', exact: true });
      await submit.waitFor();
      await submit.click();
      await page.waitForURL(origin + progress);
      await page.getByText('Scheduled', { exact: true }).waitFor();
      assert.ok((await page.context().cookies()).some(cookie => cookie.name === 'cbt_anonymous' && cookie.httpOnly));
    } finally { await browser.close(); }
  });
});

test("mounted run location gates pages and assets and uses central sign-in and scoped browser routes", {
  timeout: 40_000,
  skip:
    process.env.TELESCOPE_TEST_MOUNTED !== "true" && "Requires a build mounted at " + mountedBase,
}, async (t) => {
  const origin = await startManagedUI(t, "operator-fixture-site-key", true, mountedBase);
  const path = `${mountedBase}/run`;
  const progress = `${mountedBase}/runs/${jobId}`;
  const proxyHeaders = { "x-corridora-telescope-proxy-token": proxyToken };
  const signed = { ...proxyHeaders, cookie: "corridora_session=admin" };
  const visit = (pathname, headers) => fetch(origin + pathname, { headers, redirect: "manual" });
  for (const target of [path, progress, `${mountedBase}/health`, `${mountedBase}/favicon.svg`]) {
    assert.equal((await visit(target)).status, 404);
    assert.equal(
      (await visit(target, { "x-corridora-telescope-proxy-token": "x".repeat(proxyToken.length) }))
        .status,
      404,
    );
  }
  assert.equal((await visit("/cbt/run", proxyHeaders)).status, 404);
  const health = await visit(`${mountedBase}/health`, proxyHeaders);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    profile: "run-location",
    status: "ready",
    access: "operator",
  });
  assert.equal(
    (await visit(path, { ...proxyHeaders, cookie: "corridora_session=member" })).status,
    403,
  );
  const signIn = await visit(progress + "?source=test", proxyHeaders);
  assert.equal(signIn.status, 303);
  const login = new URL(signIn.headers.get("location"));
  assert.equal(login.origin, centralOrigin);
  assert.equal(login.pathname, "/login");
  assert.equal(login.searchParams.get("redirect"), progress + "?source=test");
  assert.deepEqual(signIn.headers.getSetCookie(), []);
  const pageResponse = await visit(path, signed);
  assert.equal(pageResponse.status, 200);
  const html = await pageResponse.text();
  assert.match(html, /<label[^>]*>URL</);
  assert.match(html, /\/logout\?\/submit/);
  const asset = html.match(/href="([^"]*\/_app\/immutable\/assets\/[^"]+\.css)"/)?.[1];
  assert.ok(asset?.startsWith(mountedBase));
  assert.equal((await visit(asset)).status, 404);
  const allowedAsset = await visit(asset, proxyHeaders);
  assert.equal(allowedAsset.status, 200);
  assert.equal(allowedAsset.headers.get("cache-control"), "private, no-store");
  assert.equal((await visit(`${progress}/__data.json`, signed)).status, 200);

  const runApi = `${mountedBase}/managed-api/runs`;
  const obsoleteHeaders = { ...proxyHeaders, "x-corridora-telescope-client-ip": "192.0.2.45" };
  await t.test(
    "mounted runs allow anonymous setup, reject anonymous organizations, and preserve member access",
    async (t) => {
      const location = await startManagedUI(t, "stale-guest-fixture-site-key", false, mountedBase);
      const health = await fetch(location + mountedBase + "/health", { headers: proxyHeaders });
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), {
        profile: "run-location",
        status: "ready",
        access: "account",
      });
      for (const destination of [path, progress + "?source=fixture"]) {
        const response = await fetch(location + destination, { headers: proxyHeaders, redirect: "manual" });
        assert.equal(response.status, 200);
      }
      assert.equal((await fetch(location + path + `?workspace=${organizationId}`, { headers: proxyHeaders })).status, 403);
      const deniedData = await (await fetch(location + `${progress}/__data.json?workspace=${organizationId}`, { headers: proxyHeaders })).json();
      assert.ok(deniedData.nodes.some(node => node?.type === "error" && node.status === 403));
      const member = { ...proxyHeaders, cookie: "corridora_session=member" };
      const form = await fetch(location + path, { headers: member });
      assert.equal(form.status, 200);
      const html = await form.text();
      assert.match(html, /<label[^>]*>URL</);
      assert.doesNotMatch(
        html,
        /Guest verification|system administrators|stale-guest-fixture-site-key/,
      );
      assert.equal((await fetch(location + progress, { headers: member })).status, 200);
      assert.equal((await fetch(location + runApi + "/" + jobId, { headers: member })).status, 200);
      const scoped = await fetch(location + path + `?workspace=${organizationId}`, {
        headers: member,
      });
      assert.equal(scoped.status, 200);
      assert.match(await scoped.text(), /Storefront team/);
      assert.equal(
        (await fetch(location + path + `?workspace=${jobId}`, { headers: member })).status,
        403,
      );
      const scopedStatus = await fetch(location + runApi + "/" + jobId, {
        headers: { ...member, "x-corridora-tenant-id": organizationId },
      });
      assert.equal(scopedStatus.status, 200);
      assert.equal((await scopedStatus.json()).run.name, "Organization run");
      assert.equal(
        (await fetch(location + runApi + "/" + jobId, { headers: obsoleteHeaders })).status,
        401,
      );
      for (const suffix of ["", `/${jobId}/cancel`]) {
        assert.equal(
          (
            await fetch(location + runApi + suffix, {
              method: "POST",
              headers: { ...obsoleteHeaders, origin: location, "content-type": "application/json" },
              body: "{}",
            })
          ).status,
          401,
        );
      }
      const signedPost = {
        method: "POST",
        headers: { ...member, origin: location, "content-type": "application/json" },
      };
      assert.equal(
        (
          await fetch(location + runApi, {
            ...signedPost,
            body: JSON.stringify({
              url: "https://example.com/",
              browser: "chromium",
              timeout: 30_000,
              requestId: jobId,
            }),
          })
        ).status,
        202,
      );
      const cancellation = await fetch(location + runApi + `/${jobId}/cancel`, signedPost);
      assert.equal(cancellation.status, 200);
      assert.equal((await cancellation.json()).run.status, "cancelled");
      const demo = { ...proxyHeaders, cookie: "corridora_session=demo" };
      assert.equal((await fetch(location + path, { headers: demo })).status, 403);
      assert.equal((await fetch(location + runApi + "/" + jobId, { headers: demo })).status, 403);
      const expired = await fetch(location + runApi + "/" + jobId, {
        headers: { ...obsoleteHeaders, cookie: "corridora_session=expired" },
      });
      assert.equal(expired.status, 401);
      assert.deepEqual(await expired.json(), {
        error: "Your Corridora session has expired. Sign in again.",
      });
    },
  );

  await t.test(
    "the browser opts in and copies a published report link without workspace scope",
    { skip: !playwright },
    async (t) => {
      const browser = await playwright.chromium.launch({ channel: "chrome" });
      t.after(() => browser.close());
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: {
            async writeText(value) {
              window.copiedPublicReportLink = value;
            },
          },
        });
      });
      let submitted = false;
      let statusChecked = false;
      let centralNavigation = false;
      const scope = `?workspace=${organizationId}`;
      const resultId = `2026_11_30_01_02_03_${jobId}`;
      const run = {
        id: jobId,
        status: "passed",
        url: "https://example.com/",
        browser: "chromium",
        name: null,
      };
      await page.route(`${centralOrigin}/**`, async (route) => {
        const { pathname, search } = new URL(route.request().url());
        if (pathname === "/cbt/results") {
          centralNavigation = route.request().isNavigationRequest();
          assert.equal(search, scope);
          return route.fulfill({
            contentType: "text/html",
            body: `<h1>Results</h1><a href="${path}${scope}">Configure test</a>`,
          });
        }
        if (pathname === `${mountedBase}/managed-api/runs`) {
          assert.equal(route.request().headers()["x-corridora-tenant-id"], organizationId);
          assert.equal(route.request().postDataJSON().publicResult, true);
          submitted = true;
          return route.fulfill({ status: 202, json: { run } });
        }
        if (pathname === `${mountedBase}/managed-api/runs/${jobId}`) {
          assert.equal(route.request().headers()["x-corridora-tenant-id"], organizationId);
          statusChecked = true;
          return route.fulfill({
            json: {
              run: {
                ...run,
                publicResult: true,
                publication: { status: "saved", resultId, isPublic: true },
              },
            },
          });
        }
        if (!pathname.startsWith(`${mountedBase}/`)) return route.fulfill({ status: 404 });
        const response = await route.fetch({
          url: origin + pathname + search,
          headers: { ...route.request().headers(), ...signed },
          maxRedirects: 0,
        });
        return route.fulfill({ response });
      });
      assert.equal((await page.goto(centralOrigin + path)).status(), 200);
      await chooseEssentialOnly(page);
      await page.getByRole("textbox", { name: "URL", exact: true }).fill(run.url);
      await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
      await page.getByRole("option", { name: "Storefront team", exact: true }).click();
      await page.waitForURL(centralOrigin + path + scope);
      const visibility = page.getByRole("checkbox", { name: "Make test public", exact: true });
      assert.equal(await visibility.isChecked(), false);
      const urlBounds = await page.getByRole("textbox", { name: "URL", exact: true }).boundingBox();
      const visibilityBounds = await visibility.boundingBox();
      assert.ok(
        urlBounds && visibilityBounds && visibilityBounds.y >= urlBounds.y + urlBounds.height,
      );
      await visibility.check();
      await page.getByRole("button", { name: "Run test", exact: true }).click();
      await page.waitForURL(centralOrigin + progress + scope);
      await page.getByText("Completed", { exact: true }).waitFor();
      assert.ok(submitted && statusChecked);
      const publicLink = `${centralUrl}/${resultId}`;
      assert.equal(
        await page.getByRole("textbox", { name: "Public report link", exact: true }).inputValue(),
        publicLink,
      );
      assert.equal(
        await page.getByRole("link", { name: "View result" }).getAttribute("href"),
        publicLink + scope,
      );
      await page.getByRole("button", { name: "Copy Public report link" }).click();
      await page.getByText("Copied.", { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.copiedPublicReportLink), publicLink);
      await page.goBack();
      await page.waitForURL(centralOrigin + path + scope);
      assert.equal(await visibility.isChecked(), false);
      await page.goForward();
      await page.waitForURL(centralOrigin + progress + scope);
      await page.getByRole("link", { name: "All results", exact: true }).click();
      await page.getByRole("heading", { name: "Results" }).waitFor();
      assert.ok(centralNavigation);
      await page.getByRole("link", { name: "Configure test", exact: true }).click();
      assert.equal(await visibility.isChecked(), false);
    },
  );

  await t.test(
    "the browser shows a failed account run without a saved report",
    { skip: !playwright },
    async (t) => {
      const location = await startManagedUI(t, "", false, mountedBase);
      const browser = await playwright.chromium.launch({ channel: "chrome" });
      t.after(() => browser.close());
      const page = await browser.newPage({ serviceWorkers: "block" });
      const memberHeaders = { ...proxyHeaders, cookie: "corridora_session=member" };
      const run = {
        id: jobId,
        status: "scheduled",
        url: "https://example.com/checkout?session=private",
        browser: "chromium",
        name: "Checkout",
        createdAt: "2026-12-01T14:15:00.000Z",
      };
      await page.route(`${centralOrigin}/**`, async (route) => {
        const { pathname, search } = new URL(route.request().url());
        if (pathname === runApi) return route.fulfill({ status: 202, json: { run } });
        if (pathname === `${runApi}/${jobId}`)
          return route.fulfill({ json: { run: { ...run, status: "failed" } } });
        if (!pathname.startsWith(`${mountedBase}/`)) return route.fulfill({ status: 404 });
        return route.fulfill({
          response: await route.fetch({
            url: location + pathname + search,
            headers: { ...route.request().headers(), ...memberHeaders },
            maxRedirects: 0,
          }),
        });
      });
      assert.equal((await page.goto(centralOrigin + path)).status(), 200);
      await chooseEssentialOnly(page);
      await page.getByRole("textbox", { name: "URL", exact: true }).fill(run.url);
      await page.getByRole("button", { name: "Run test", exact: true }).click();
      await page.waitForURL(centralOrigin + progress);
      await page.getByText("Failed", { exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "View result" }).count(), 0);
      assert.equal(
        await page.getByRole("link", { name: "All results" }).getAttribute("href"),
        centralUrl,
      );
      await page.reload();
      await page.getByText("Failed", { exact: true }).waitFor();
    },
  );
});

test("only system administrators can use scripting and bulk testing controls", {
  timeout: 40000,
  skip: !playwright && "Install Playwright to run browser integration.",
}, async (t) => {
  const origin = await startManagedUI(t, "fixture-site-key");
  const browser = await playwright.chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const identity of [null, "member", "admin"]) {
    const context = await browser.newContext();
    if (identity) await context.addCookies([{ name: "corridora_session", value: identity, url: origin }]);
    const page = await context.newPage();
    await page.goto(origin + "/cbt/run");
    await page.getByRole("button", { name: "Expand Advanced settings", exact: true }).click();
    const admin = identity === "admin";
    for (const label of ["Scripting", "Bulk testing"]) {
      const tab = page.getByRole("tab", { name: admin ? label : `${label} (Requires a system administrator account)`, exact: true });
      assert.equal(await tab.isDisabled(), !admin);
    }
    assert.equal(await page.getByRole("tab", { name: "General", exact: true }).isDisabled(), false);
    await context.close();
  }
});

test("a signed-in retry keeps the same request ID and links to the saved result", {
  timeout: 40_000,
  skip: !playwright && "Install Playwright to run browser integration.",
}, async (t) => {
  const origin = await startManagedUI(t, "stale-guest-fixture-site-key");
  const browser = await playwright.chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies([{ name: "corridora_session", value: "member", url: origin }]);
  const page = await context.newPage();
  const submissions = [];
  const resultId = `2026_11_30_01_02_03_${jobId}`;
  const run = {
    id: jobId,
    status: "passed",
    url: "https://example.com/",
    browser: "safari",
    name: null,
    publication: { status: "saved", resultId },
  };
  await page.route(`${origin}/cbt/managed-api/runs`, async (route) => {
    submissions.push(route.request().postDataJSON());
    if (submissions.length === 1) {
      await route.fulfill({
        status: 503,
        json: { error: "Temporarily unable to schedule this test." },
      });
      return;
    }
    await route.fulfill({ status: 202, json: { run } });
  });
  await page.route(`${origin}/cbt/managed-api/runs/${jobId}`, (route) =>
    route.fulfill({ json: { run } }),
  );
  assert.equal((await page.goto(origin + "/cbt/run")).status(), 200);
  await chooseEssentialOnly(page);
  const button = page.getByRole("button", { name: "Run test", exact: true });
  await page.getByRole("textbox", { name: "URL", exact: true }).fill(run.url);
  const advanced = page.getByRole("button", { name: /^(Expand|Collapse) Advanced settings$/, exact: true });
  await advanced.click();
  const tracing = page.getByRole("checkbox", { name: "W3C Trace Context", exact: true });
  await tracing.check();
  await page.getByRole("tab", { name: "Throttling", exact: true }).click();
  const cpu = page.getByRole("spinbutton", { name: "CPU slowdown" });
  await cpu.fill("2.5");
  await page.getByRole("combobox", { name: "Browser", exact: true }).click();
  const browserOptions = page.getByRole("listbox", { name: "Browser suggestions", exact: true });
  assert.deepEqual(await browserOptions.getByRole("option").allTextContents(), [
    "Chromium",
    "Google Chrome",
    "Google Chrome Beta",
    "Chrome Canary",
    "Microsoft Edge",
    "Firefox",
    "Safari (WebKit)",
  ]);
  await browserOptions.getByRole("option", { name: "Safari (WebKit)", exact: true }).click();
  assert.equal(await cpu.isVisible(), false);
  await page.getByRole("tab", { name: "General", exact: true }).click();
  assert.equal(await tracing.isDisabled(), true);
  assert.equal(await tracing.isChecked(), false);
  await button.click();
  await page.getByText("Temporarily unable to schedule this test.", { exact: true }).waitFor();
  await button.click();
  await page.waitForURL(`${origin}/cbt/runs/${jobId}`);
  await page.getByText("Completed", { exact: true }).waitFor();
  await page.getByText("Uploaded", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "View result" }).getAttribute("href"),
    `${centralUrl}/${resultId}`,
  );
  assert.equal(
    await page.getByRole("textbox", { name: "Public report link", exact: true }).count(),
    0,
  );
  await page.getByText("Saved to your Corridora account.", { exact: true }).waitFor();
  await page.getByText("https://example.com/ · Safari (WebKit)", { exact: true }).waitFor();
  const [first, second] = submissions;
  assert.equal(submissions.length, 2);
  assert.match(first.requestId, /^[a-f0-9-]{36}$/);
  assert.equal(first.browser, "safari");
  assert.equal(first.publicResult, false);
  assert.equal(first.width, undefined);
  assert.equal(first.height, undefined);
  assert.equal(first.cpuThrottle, undefined);
  assert.equal(first.traceContext, undefined);
  assert.equal(first.turnstile_token, undefined);
  assert.deepEqual(second, first);
});

test("managed operator location requires an administrator and follows capture publication", {
  timeout: 35_000,
}, async (t) => {
  const origin = await startManagedUI(t, "", true);
  const read = (path, identity) =>
    fetch(origin + path, {
      redirect: "manual",
      headers: identity ? { cookie: `corridora_session=${identity}` } : {},
    });
  const anonymous = await read("/cbt/run");
  assert.equal(anonymous.status, 303);
  assert.equal(new URL(anonymous.headers.get("location")).origin, centralOrigin);
  assert.equal((await read(`/cbt/managed-api/runs/${jobId}`)).status, 401);
  for (const identity of ["member", "demo"]) {
    assert.equal((await read("/cbt/run", identity)).status, 403);
    assert.equal((await read(`/cbt/managed-api/runs/${jobId}`, identity)).status, 403);
  }
  const form = await read("/cbt/run", "admin");
  assert.equal(form.status, 200);
  assert.doesNotMatch(
    await form.text(),
    /Guest verification is temporarily unavailable|captures stay on this server/,
  );

  await t.test(
    "progress polls through upload and links only the confirmed report",
    { skip: !playwright && "Install Playwright to run browser integration." },
    async (t) => {
      const browser = await playwright.chromium.launch({ channel: "chrome" });
      t.after(() => browser.close());
      const context = await browser.newContext();
      await context.addCookies([{ name: "corridora_session", value: "admin", url: origin }]);
      const page = await context.newPage();
      const resultId = `2026_11_30_01_02_03_${jobId}`;
      const run = {
        id: jobId,
        status: "passed",
        url: "https://example.com/",
        browser: "chromium",
        name: null,
      };
      let checks = 0;
      await page.route(`${origin}/cbt/managed-api/runs/${jobId}`, async (route) => {
        checks++;
        if (checks === 2) {
          await route.fulfill({ status: 503, json: { error: "Could not check upload progress." } });
          return;
        }
        await route.fulfill({
          json: {
            run: {
              ...run,
              publicResult: true,
              publication:
                checks === 1
                  ? { status: "pending" }
                  : { status: "saved", resultId, isPublic: true },
            },
          },
        });
      });
      assert.equal((await page.goto(`${origin}/cbt/runs/${jobId}`)).status(), 200);
      await chooseEssentialOnly(page);
      await page.getByText("Completed", { exact: true }).waitFor();
      await page.getByText("Uploading to Corridora", { exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "View result" }).count(), 0);
      assert.equal(
        await page.getByRole("textbox", { name: "Public report link", exact: true }).count(),
        0,
      );
      await page.getByText("Could not check upload progress.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Check again" }).click();
      await page.getByText("Uploaded", { exact: true }).waitFor();
      await page.getByText("Saved to your Corridora account.", { exact: true }).waitFor();
      assert.equal(
        await page.getByRole("link", { name: "View result" }).getAttribute("href"),
        `${centralUrl}/${resultId}?view=owner`,
      );
      assert.equal(
        await page.getByRole("textbox", { name: "Public report link", exact: true }).inputValue(),
        `${centralUrl}/${resultId}`,
      );
      assert.equal(checks, 3);
    },
  );

  await t.test(
    "available advanced tabs preserve settings, surface invalid fields, and submit runs",
    { skip: !playwright && "Install Playwright to run browser integration." },
    async (t) => {
      const browser = await playwright.chromium.launch({ channel: "chrome" });
      t.after(() => browser.close());
      const context = await browser.newContext();
      await context.addCookies([{ name: "corridora_session", value: "admin", url: origin }]);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const siblingId = "8e017a09-8da4-40ae-8442-65299d0b8431";
      const resultId = (id) => `2026_11_30_01_02_03_${id}`;
      const run = {
        id: jobId,
        status: "running",
        url: "https://example.com/",
        browser: "chromium",
        name: "Grouped capture",
        repeatView: true,
        runCount: 2,
      };
      const firstRun = {
        ...run,
        runNumber: 1,
        status: "passed",
        publication: { status: "saved", resultId: resultId(jobId) },
      };
      const secondRun = { ...run, id: siblingId, runNumber: 2 };
      let submitted;
      let submissions = 0;
      let checks = 0;
      await page.route(`${origin}/cbt/managed-api/runs`, async (route) => {
        submissions++;
        submitted = route.request().postDataJSON();
        await route.fulfill({
          status: 202,
          json: { acceptedCharge: 12, run, runs: [firstRun, secondRun] },
        });
      });
      await page.route(`${origin}/cbt/managed-api/runs/${jobId}`, async (route) => {
        checks++;
        await route.fulfill({
          json:
            checks === 1
              ? { run, runs: [firstRun, secondRun] }
              : {
                  run: { ...run, status: "passed", publication: { status: "saved" } },
                  runs: [
                    firstRun,
                    {
                      ...secondRun,
                      status: "passed",
                      publication: { status: "saved", resultId: resultId(siblingId) },
                    },
                  ],
                },
        });
      });

      assert.equal((await page.goto(origin + "/cbt/run")).status(), 200);
      await chooseEssentialOnly(page);
      const allowance = page.getByRole("status", { name: "Test steps remaining" });
      await page.waitForFunction(
        () => document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent?.trim() === "93",
      );
      assert.deepEqual((await allowance.locator("dd").allTextContents()).map(text => text.trim()), ["93", "935"]);
      const setup = page.getByRole("region", { name: "Test setup", exact: true });
      const charge = setup.getByRole("region", { name: /^Test step breakdown/ });
      const expandCharge = charge.getByRole("button", { name: /^Expand Test step breakdown/ });
      assert.equal(await expandCharge.getAttribute("aria-expanded"), "false");
      assert.equal(await charge.locator(".charge-breakdown").isVisible(), false);
      assert.equal(await charge.evaluate(panel => panel.classList.contains("sub-panel")), true);
      assert.equal(await charge.evaluate(panel => panel.closest('.options').lastElementChild === panel.closest('.sub-panel-disclosure')), true);
      const start = setup.getByRole("button", { name: "Run test", exact: true });
      assert.equal(await charge.getByRole("button", { name: "Run test", exact: true }).count(), 0);
      const extras = setup.getByRole("group", { name: "Extra", exact: true });
      const extrasBox = await extras.boundingBox();
      const startBox = await start.boundingBox();
      assert.ok(Math.abs(startBox.width - extrasBox.width) < 1);
      assert.ok(startBox.y >= extrasBox.y + extrasBox.height);
      assert.equal(await start.evaluate(button => button.closest('.run-submit-action').previousElementSibling.tagName), 'FIELDSET');
      await expandCharge.click();
      assert.deepEqual(await charge.locator("dd").allTextContents(), ["1", "0", "0", "0", "0", "1"]);
      const runs = page.getByRole("tabpanel", { name: "General", exact: true });
      const throttling = page.getByRole("tabpanel", { name: "Throttling", exact: true });
      const scripting = page.getByRole("tabpanel", { name: "Scripting", exact: true });
      const summary = page.getByRole("button", { name: /^(Expand|Collapse) Advanced settings$/, exact: true });
      const advanced = page.locator(".advanced-settings");
      const tabs = advanced.getByRole("tablist", { name: "Advanced settings", exact: true });
      const runsTab = tabs.getByRole("tab", { name: "General", exact: true });
      const throttlingTab = tabs.getByRole("tab", { name: "Throttling", exact: true });
      const scriptingTab = tabs.getByRole("tab", { name: "Scripting", exact: true });
      assert.equal(await summary.getAttribute("aria-expanded"), "false");
      assert.equal(
        await page.getByRole("combobox", { name: "Browser", exact: true }).isVisible(),
        true,
      );
      assert.equal(
        await page.getByRole("checkbox", { name: "Make test public" }).isVisible(),
        true,
      );
      assert.deepEqual(
        await page
          .locator("form label")
          .filter({ has: page.getByRole("checkbox") })
          .allTextContents()
          .then((labels) => labels.map((label) => label.trim())),
        ["Run Lighthouse audit", "Repeat view", "Make test public"],
      );
      assert.equal(await extras.getByRole("checkbox").count(), 3);
      assert.equal(await extras.getByRole("checkbox", { name: "Run Lighthouse audit", exact: true }).isDisabled(), false);
      const helpText = [
        ["Run Lighthouse audit", "Run a separate desktop Chromium audit on the first step or every step. Each audit deducts one additional test step. Requires a page without authentication or request modifications."],
        ["Repeat view", "Run a second view in the same browser session. Cache reuse depends on the location request-routing policy. Each repeat view counts as a test step. Scripted navigations in the repeat view also count."],
        ["Make test public", "Anyone with the link can view the report’s metrics and captured visuals."],
      ];
      for (const [label, description] of helpText) {
        const help = extras.getByRole("button", { name: `About ${label}`, exact: true });
        assert.equal(await help.textContent(), "?");
        await help.click();
        const tooltip = page.getByRole("tooltip");
        await tooltip.waitFor({ state: "visible" });
        assert.equal((await tooltip.textContent()).trim(), description);
        assert.equal(await extras.getByRole("checkbox", { name: label, exact: true }).isChecked(), false);
        await help.press("Escape");
        await tooltip.waitFor({ state: "hidden" });
      }
      assert.equal(submissions, 0);
      assert.equal(
        await page.getByRole("spinbutton", { name: "Number of runs" }).isVisible(),
        false,
      );
      assert.equal(await page.getByRole("spinbutton", { name: "Width" }).isVisible(), false);
      await page.getByRole("textbox", { name: "URL", exact: true }).fill(run.url);
      await page.getByRole("textbox", { name: "Test name" }).fill(run.name);
      await summary.click();
      assert.deepEqual(await tabs.getByRole("tab").allTextContents(), [
        "General",
        "Throttling",
        "Requests",
        "Authentication",
        "Browser",
        "Scripting",
        "Bulk testing",
      ]);
      assert.equal(await runsTab.getAttribute("aria-selected"), "true");
      assert.equal(await throttling.isVisible(), false);
      assert.equal(await scripting.isVisible(), false);
      const bulkTab=tabs.getByRole("tab",{name:"Bulk testing",exact:true});
      assert.equal(await bulkTab.isEnabled(),true);await bulkTab.click();assert.equal(await bulkTab.getAttribute("aria-selected"),"true");await runsTab.click();
      await runsTab.focus();
      await runsTab.press("End");
      assert.equal(
        await tabs.getByRole("tab", { name: "Bulk testing", exact: true }).getAttribute("aria-selected"),
        "true",
      );
      await page.keyboard.press("ArrowRight");
      assert.equal(await runsTab.getAttribute("aria-selected"), "true");
      await tabs.getByRole("tab",{name:"Scripting",exact:true}).click();
      await page.getByRole("textbox",{name:"Script text"}).waitFor();
      await bulkTab.click();await page.getByRole("textbox",{name:"Additional URLs for bulk testing",exact:true}).waitFor();
      await runsTab.click();
      const originalViewport = page.viewportSize();
      for (const viewport of [originalViewport, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        await throttlingTab.click();
        const referenceHeight = (await advanced.boundingBox()).height;
        const referenceBottom = await charge.evaluate(element => element.getBoundingClientRect().top + scrollY);
        for (const tab of await tabs.locator('[role="tab"]:not(:disabled)').all()) {
          await tab.click();
          const heightChange = (await advanced.boundingBox()).height - referenceHeight;
          const chargePosition = await charge.evaluate(element => element.getBoundingClientRect().top + scrollY);
          assert.ok(Math.abs(chargePosition - referenceBottom - heightChange) < 2,
            `${await tab.textContent()} pushes the following content at ${viewport.width}px`);
          const panel = page.locator(`[id="${await tab.getAttribute("aria-controls")}"]`);
          assert.equal(await panel.evaluate(element => getComputedStyle(element).position), "static");
          assert.ok(await panel.evaluate(element => element.scrollHeight <= element.clientHeight + 1),
            "The active panel expands instead of scrolling internally");
          assert.equal(await advanced.locator('[role="tabpanel"][hidden]').evaluateAll(elements =>
            elements.every(element => getComputedStyle(element).display === "none")), true);
          assert.equal(await panel.locator(".form-field > small:not(.sr-only):not(.field-error)").count(), 0);
          for (const help of await panel.getByRole("button", { name: /^About / }).all()) {
            await help.focus();
            const tooltip = page.getByRole("tooltip");
            await tooltip.waitFor({ state: "visible" });
            assert.ok((await tooltip.textContent()).trim().length > 0);
            await help.press("Escape");
            await tooltip.waitFor({ state: "hidden" });
          }
        }
        await tabs.getByRole("tab", { name: "Requests", exact: true }).click();
        const beforeHeight = (await advanced.boundingBox()).height;
        const beforeCharge = await charge.evaluate(element => element.getBoundingClientRect().top + scrollY);
        await page.getByRole("tabpanel", { name: "Requests", exact: true })
          .getByRole("button", { name: "Add header", exact: true }).click();
        const growth = (await advanced.boundingBox()).height - beforeHeight;
        assert.ok(growth > 0, "Adding a header increases the active tab height");
        const chargeGrowth = await charge.evaluate(element => element.getBoundingClientRect().top + scrollY) - beforeCharge;
        assert.ok(chargeGrowth >= growth - 2,
          `Added tab content pushes the page down: panel grew ${growth}px, following content moved ${chargeGrowth}px`);
        await page.getByRole("tabpanel", { name: "Requests", exact: true })
          .getByRole("button", { name: "Remove header 1", exact: true }).click();
      }
      await page.setViewportSize(originalViewport);
      await runsTab.click();
      const timeout = runs.getByRole("spinbutton", { name: "Timeout" });
      await timeout.fill("121");
      await runsTab.press("ArrowRight");
      assert.equal(await throttlingTab.getAttribute("aria-selected"), "true");
      assert.equal(await timeout.isVisible(), false);
      await summary.click();
      assert.equal(await summary.getAttribute("aria-expanded"), "false");
      await start.click();
      await timeout.waitFor({ state: "visible" });
      assert.equal(await runsTab.getAttribute("aria-selected"), "true");
      assert.equal(await timeout.evaluate((element) => document.activeElement === element), true);
      assert.equal(submissions, 0);
      await timeout.fill("45");
      await runs.getByRole("spinbutton", { name: "Number of runs" }).fill("2");
      await page.getByRole("checkbox", { name: "Repeat view", exact: true }).check();
      await throttlingTab.click();
      await throttling.getByRole("spinbutton", { name: "Width" }).fill("1280");
      assert.ok(await start.isEnabled());
      await throttling.getByRole("spinbutton", { name: "Height" }).fill("720");
      await throttling.getByRole("spinbutton", { name: "CPU slowdown" }).fill("2.5");
      const cpuHelp = throttling.getByRole("button", { name: "About CPU slowdown", exact: true });
      await cpuHelp.focus();
      const cpuTooltip = page.getByRole("tooltip");
      await cpuTooltip.waitFor({ state: "visible" });
      assert.equal((await cpuTooltip.textContent()).trim(), "1 uses normal CPU speed. 2 uses 1/2 normal CPU speed.");
      await cpuHelp.press("Escape");
      await cpuTooltip.waitFor({ state: "hidden" });
      assert.deepEqual(await charge.locator("dd").allTextContents(), ["2", "2", "0", "0", "0", "4"]);
      assert.equal(await scripting.isVisible(), false);
      await runsTab.click();
      assert.equal(await timeout.inputValue(), "45");
      await start.click();
      await page.waitForURL(`${origin}/cbt/runs/${jobId}`);
      assert.equal(submissions, 1);
      assert.equal(submitted.runCount, 2);
      assert.equal(submitted.repeatView, true);
      assert.equal(submitted.timeout, 45_000);
      assert.equal(submitted.width, 1280);
      assert.equal(submitted.height, 720);
      assert.equal(submitted.cpuThrottle, 2.5);
      assert.equal(submitted.scriptSteps, undefined);

      const firstReport = page.getByRole("region", { name: "Run 1", exact: true });
      const secondReport = page.getByRole("region", { name: "Run 2", exact: true });
      await secondReport.getByText("Running", { exact: true }).waitFor();
      assert.equal(
        await firstReport.getByRole("link", { name: "View result" }).getAttribute("href"),
        `${centralUrl}/${resultId(jobId)}`,
      );
      assert.equal(await secondReport.getByRole("link", { name: "View result" }).count(), 0);
      await secondReport.getByText("Uploaded", { exact: true }).waitFor();
      assert.equal(
        await secondReport.getByRole("link", { name: "View result" }).getAttribute("href"),
        `${centralUrl}/${resultId(siblingId)}`,
      );
      assert.equal(checks, 2);
    },
  );
});

test(
  'deferred bulk form blocks exhausted or unavailable allowance and retains per-URL recovery in a selected workspace',
  { skip: !playwright, timeout: 60000 },
  async (t) => {
    const origin = await startManagedUI(t, '', false);
    const browser = await playwright.chromium.launch({ channel: 'chrome', headless: true });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ name: 'corridora_session', value: 'admin', url: origin }]);
    await context.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let daily = 100,
      unavailable = false,
      submissions = [];
    const parentId = '00000000-0000-4000-8000-000000009100',
      retryId = '00000000-0000-4000-8000-000000009101';
    let progress = {
      bulkId: parentId,
      createdAt: '2026-12-23T00:00:00Z',
      expiresAt: '2026-12-30T00:00:00Z',
      estimatedUnits: 100,
      deductedUnits: 1,
      cancelled: false,
      complete: false,
      children: Array.from({ length: 100 }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(9200 + index).padStart(12, '0')}`,
        ordinal: index + 1,
        url: `https://example.com/${index}`,
        bucket: Math.floor((index * 24) / 100),
        eligibleAt: '2026-12-24T00:00:00Z',
        state: index === 1 ? 'blocked' : 'pending',
        ...(index === 1 ? { reason: 'quota', retryAt: '2026-12-24T00:00:00Z' } : {}),
        deductedUnits: 0,
      })),
    };
    progress.children[0] = {...progress.children[0],state:'admitted',admittedId:retryId,run:{id:retryId,status:'passed',cancelRequested:false},runs:[{id:retryId,status:'passed',cancelRequested:false},{id:'00000000-0000-4000-8000-000000009102',status:'running',cancelRequested:false}]};
    const policy =
      'This bulk test would exhaust your available runs or incur overages. Reduce the URL count or test settings before submitting.';
    await page.route(`${origin}/cbt/managed-api/quota`, (route) =>
      route.fulfill({
        status: unavailable ? 503 : 200,
        json: unavailable
          ? { error: 'unavailable' }
          : {
              quota: {
                maxFrameRate: 4,
                daily: { limit: String(daily), used: 0, resetsAt: '2027-01-01T00:00:00Z' },
                monthly: { limit: '10000', used: 0, resetsAt: '2027-01-01T00:00:00Z' },
              },
            },
      }),
    );
    await page.route(`${origin}/cbt/managed-api/bulk`, async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { submissions: [] } });
      assert.equal(route.request().headers()['x-corridora-tenant-id'], organizationId);
      const input = route.request().postDataJSON();
      submissions.push(input);
      if (submissions.length === 1) {
        daily = 95;
        return route.fulfill({
          status: 429,
          json: { error: policy, message: policy, code: 'bulk_run_allowance_exceeded' },
        });
      }
      return route.fulfill({ status: 202, json: progress });
    });
    await page.route(`${origin}/cbt/managed-api/bulk/${parentId}`, (route) =>
      route.fulfill({ json: progress }),
    );
    await page.route(`${origin}/cbt/managed-api/bulk/${parentId}/children/*/cancel`, (route) => {
      const child = route.request().url().split('/').at(-2);
      progress = {
        ...progress,
        children: progress.children.map((row) =>
          row.id === child ? { ...row, state: 'cancelled' } : row,
        ),
      };
      return route.fulfill({ json: progress });
    });
    await page.route(`${origin}/cbt/managed-api/bulk/${parentId}/children/*/retry`, (route) => {
      assert.match(route.request().postDataJSON().requestId, /^[a-f0-9-]{36}$/);
      return route.fulfill({ status: 202, json: { run: { id: retryId } } });
    });
    await page.route(`${origin}/cbt/managed-api/runs/${retryId}`, (route) =>
      route.fulfill({
        json: {
          run: {
            id: retryId,
            status: 'scheduled',
            url: 'https://example.com/2',
            browser: 'chromium',
            name: 'Individual retry',
            createdAt: '2026-12-23T00:00:00Z',
            cancelRequested: false,
          },
        },
      }),
    );
    await page.goto(origin + '/cbt/run');
    await chooseEssentialOnly(page);
    await page.getByRole('combobox', { name: 'Workspace', exact: true }).click();
    await page.getByRole('option', { name: 'Storefront team', exact: true }).click();
    await page.getByRole('textbox', { name: 'URL', exact: true }).fill('https://example.com/0');
    await page.getByRole('button', { name: 'Expand Advanced settings', exact: true }).click();
    await page.getByRole('tab',{name:'Scripting',exact:true}).click();
    await page.getByRole('textbox',{name:'Script text'}).fill('invalid command');
    await page.getByRole('tab', { name: 'Bulk testing', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Use bulk queue', exact: true }).check();
    await page.getByRole('button',{name:'Clear unsupported journey settings',exact:true}).click();
    const textarea = page.getByRole('textbox', {
      name: 'Additional URLs for bulk testing',
      exact: true,
    });
    await textarea.fill(
      Array.from({ length: 99 }, (_, index) => `https://example.com/${index + 1}`).join('\n'),
    );
    const submit = page.getByRole('button', { name: 'Queue bulk URLs', exact: true });
    await page.getByText(policy, { exact: true }).waitFor();
    assert.equal(await submit.isDisabled(), true);
    assert.equal(submissions.length, 0);
    unavailable = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('button', { name: 'Refresh allowance', exact: true }).waitFor();
    assert.equal(await submit.isDisabled(), true);
    unavailable = false;
    daily = 101;
    await page.getByRole('button', { name: 'Refresh allowance', exact: true }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent?.trim() ===
        '101',
    );
    assert.equal(await submit.isEnabled(), true);
    await page.getByRole('tab',{name:'General',exact:true}).click();
    await page.getByRole('spinbutton',{name:'Number of runs',exact:true}).fill('1.5');
    assert.equal(await submit.isDisabled(),true);
    await page.getByRole('spinbutton',{name:'Number of runs',exact:true}).fill('1');
    await page.getByRole('tab',{name:'Bulk testing',exact:true}).click();
    await textarea.fill(
      'https://EXAMPLE.com/0\n' +
        Array.from({ length: 98 }, (_, index) => `https://example.com/${index + 1}`).join('\n'),
    );
    await page.getByRole('button', { name: 'Remove duplicate URLs', exact: true }).click();
    assert.equal((await textarea.inputValue()).split('\n').length, 98);
    await textarea.fill(
      Array.from({ length: 99 }, (_, index) => `https://example.com/${index + 1}`).join('\n'),
    );
    await page
      .getByRole('checkbox', { name: 'Use shared HTTP authentication', exact: true })
      .check();
    await page
      .getByRole('textbox', { name: 'Bulk HTTP username', exact: true })
      .fill('fixture-basic-user');
    await page
      .getByRole('textbox', { name: 'Bulk HTTP password', exact: true })
      .fill('fixture-basic-password');
    await page
      .getByRole('textbox', { name: 'Bulk HTTP authentication origin', exact: true })
      .fill('https://example.com');
    await submit.click();
    await page.getByText(policy, { exact: true }).first().waitFor();
    assert.equal(submissions.length, 1);
    assert.equal(await submit.isDisabled(), true);
    daily = 200;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="Test steps remaining"] dd')?.textContent?.trim() ===
        '200',
    );
    await submit.click();
    await page.waitForURL(
      (url) => url.pathname === `/cbt/runs/${parentId}` && url.searchParams.get('bulk') === '1',
    );
    assert.equal(submissions.length, 2);
    assert.equal(submissions[0].requestId, submissions[1].requestId);
    assert.equal(submissions[1].urls.length, 100);
    assert.equal(submissions[1].configuration.url, undefined);
    assert.equal(submissions[1].configuration.auth.origin, 'https://example.com');
    assert.equal(submissions[1].configuration.auth.password, 'fixture-basic-password');
    await page.getByRole('table', { name: 'Bulk URL outcomes', exact: true }).waitFor();
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /fixture-basic-password|fixture-basic-user/,
    );
    assert.equal(await page.getByRole('button',{name:'Cancel URL 1',exact:true}).isEnabled(),true,'A running sibling remains cancellable after its first repetition finishes');
    await page.getByRole('button', { name: 'Cancel URL 3', exact: true }).click();
    await page.getByText('Cancelled before admission', { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button', { name: 'Retry URL 3 individually', exact: true }).click();
    await page.waitForURL((url) => url.pathname === `/cbt/runs/${retryId}`);
    assert.equal(new URL(page.url()).searchParams.get('workspace'), organizationId);
    assert.deepEqual(errors, []);
  },
);
