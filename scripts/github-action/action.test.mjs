import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import AdmZip from "adm-zip";
import {
  browsers,
  browserInstallArguments,
  settings,
  endpoint,
} from "./config.mjs";
import { captureApplication, waitForApplication } from "./capture.mjs";
import { uploadCaptures } from "./upload.mjs";
import { launchTest } from "../../packages/telescope/dist/src/index.js";

const organizationId = "00000000-0000-4000-8000-000000000123";
const id = "2026_12_21_12_00_00_00000000-0000-4000-8000-000000000456";

test("defaults select only Chrome and force installation of the current stable channel", () => {
  assert.deepEqual(settings({}).browsers, ["chrome"]);
  assert.deepEqual(browserInstallArguments(browsers()), [
    "install",
    "--with-deps",
    "--force",
    "chrome",
  ]);
  assert.deepEqual(
    browserInstallArguments(browsers("chrome,firefox webkit safari edge")),
    [
      "install",
      "--with-deps",
      "--force",
      "chrome",
      "firefox",
      "webkit",
      "msedge",
    ],
  );
  for (const value of ["chrome;echo", "unknown", "", "Chrome"])
    assert.throws(() => browsers(value));
  assert.throws(() => settings({ CBT_WORKING_DIRECTORY: "../outside" }));
  assert.throws(() => settings({ CBT_START_SERVER: "yes" }));
  assert.throws(() => settings({ CBT_FRAME_RATE: "100" }));
  assert.equal(settings({}).includePlaywrightReport, false);
  assert.equal(settings({}).traceContext, false);
  assert.equal(settings({ CBT_TRACE_CONTEXT: "false" }).traceContext, false);
  assert.throws(() => settings({ CBT_TRACE_CONTEXT: "yes" }), /trace-context/);
  for (const selected of ["chrome,firefox", "webkit", "safari"]) {
    assert.throws(
      () => settings({ CBT_BROWSERS: selected, CBT_TRACE_CONTEXT: "true" }),
      /Chromium-based browser/,
    );
  }
  assert.equal(settings({}).browserTimings, false);
  assert.equal(settings({}).securityChecks, false);
  assert.throws(() => settings({ CBT_SECURITY_CHECKS: "yes" }));
  assert.throws(() => endpoint("http://example.com/upload"));
  assert.throws(() => endpoint("https://user:password@example.com/upload"));
});

test("application readiness is bounded and detects early server exit", async () => {
  await assert.rejects(
    waitForApplication(
      "http://127.0.0.1",
      30,
      null,
      async () => new Response("", { status: 503 }),
    ),
    /timed out/,
  );
  await assert.rejects(
    waitForApplication("http://127.0.0.1", 1000, {
      exitCode: 1,
      signalCode: null,
    }),
    /exited/,
  );
});

test(
  "native application capture builds, starts, cleans up and uploads only after verification",
  { timeout: 60_000 },
  async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), "cbt-action-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const reservation = createServer();
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const port = reservation.address().port;
    await new Promise((resolve) => reservation.close(resolve));
    await writeFile(
      path.join(directory, "server.mjs"),
      `import {createServer} from 'node:http';createServer((q,s)=>{s.setHeader('content-type','text/html');s.end('<h1>Action fixture</h1>')}).listen(${port},'127.0.0.1');`,
    );
    const noKey = "capture-step-must-not-inherit-this-value";
    const old = process.env.CBT_INGEST_KEY;
    process.env.CBT_INGEST_KEY = noKey;
    const config = settings({
      GITHUB_WORKSPACE: directory,
      CBT_BROWSERS: "chromium",
      CBT_TRACE_CONTEXT: "true",
      CBT_BROWSER_TIMINGS: "true",
      CBT_SECURITY_CHECKS: "true",
      CBT_URL: `http://127.0.0.1:${port}`,
      CBT_INSTALL_COMMAND: `${process.execPath} -e 'require("fs").writeFileSync("env.json",JSON.stringify({key:process.env.CBT_INGEST_KEY??null}))'`,
      CBT_BUILD_COMMAND: `${process.execPath} -e 'require("fs").writeFileSync("built.txt","yes")'`,
      CBT_START_COMMAND: `exec ${process.execPath} server.mjs`,
    });
    const reportsPath = path.join(directory, "reports");
    let captures;
    try {
      captures = await captureApplication(config, reportsPath, launchTest);
    } finally {
      if (old === undefined) delete process.env.CBT_INGEST_KEY;
      else process.env.CBT_INGEST_KEY = old;
    }
    assert.deepEqual(captures.failures, []);
    assert.equal(captures.captures.length, 1);
    assert.equal(
      JSON.parse(await readFile(path.join(directory, "env.json"), "utf8")).key,
      null,
    );
    assert.equal(
      await readFile(path.join(directory, "built.txt"), "utf8"),
      "yes",
    );
    await assert.rejects(fetch(config.url));
    const zip = new AdmZip(
      await readFile(path.join(reportsPath, captures.captures[0].filename)),
    );
    assert.ok(zip.getEntry("config.json"));
    assert.ok(zip.getEntry("result.json"));
    assert.ok(zip.getEntry("pageload.har"));
    const { options } = JSON.parse(zip.readAsText("config.json"));
    assert.equal(options.traceContext, true);
    const { traceId } = JSON.parse(zip.readAsText("result.json"));
    assert.match(traceId, /^[0-9a-f]{32}$/);
    const { log } = JSON.parse(zip.readAsText("pageload.har"));
    const { request } = log.entries.find(
      (entry) => entry.request.url === config.url,
    );
    const headers = Object.fromEntries(
      request.headers.map(({ name, value }) => [name.toLowerCase(), value]),
    );
    assert.match(
      headers.traceparent,
      new RegExp(`^00-${traceId}-[a-f0-9]{16}-01$`),
    );
    assert.equal(headers.tracestate, "corridora=cbt");
    assert.ok(zip.getEntry("index.html"));
    assert.ok(zip.getEntry("browser-timings.json"));
    assert.ok(zip.getEntry("security-audit.json"));
    assert.match(zip.readAsText("index.html"), /Native browser timings/);
    assert.equal(zip.getEntry("playwright-trace.zip"), null);
    assert.equal(zip.readAsText("config.json").includes(noKey), false);
    const received = [];
    const ingest = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      received.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ verified: true, testId: id, organizationId }));
    });
    ingest.listen(0, "127.0.0.1");
    await once(ingest, "listening");
    t.after(() => new Promise((resolve) => ingest.close(resolve)));
    const reports = await uploadCaptures(reportsPath, {
      key: "synthetic-ingest-key",
      organizationId,
      repository: "fixture/application",
      commit: "a".repeat(40),
      url: `http://127.0.0.1:${ingest.address().port}/v1/cbt/captures`,
      allowLoopback: true,
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].headers.traceparent, undefined);
    assert.equal(received[0].headers.tracestate, undefined);
    assert.equal(
      received[0].headers["x-corridora-ci-repository"],
      "fixture/application",
    );
    assert.equal(received[0].headers["x-corridora-ci-commit"], "a".repeat(40));
    assert.equal(
      received[0].headers["x-corridora-key"],
      "synthetic-ingest-key",
    );
    assert.equal(received[0].headers["x-corridora-tenant-id"], organizationId);
    assert.ok(new AdmZip(received[0].body).getEntry("result.json"));
    assert.equal(
      reports[0].resultUrl,
      `https://corridora.ai/cbt/results/${id}?workspace=${organizationId}`,
    );
    assert.equal(
      JSON.parse(
        await readFile(path.join(reportsPath, "receipts.json"), "utf8"),
      ).length,
      1,
    );
  },
);

test("upload retries identical bytes but rejects redirects and unverified or wrong-workspace receipts", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "cbt-action-retry-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, `${id}.zip`), "native-fixture");
  await writeFile(
    path.join(directory, "captures.json"),
    JSON.stringify({
      version: 1,
      captures: [{ browser: "chrome", filename: `${id}.zip` }],
    }),
  );
  const options = {
    key: "synthetic-ingest-key",
    organizationId,
    repository: "fixture/application",
    commit: "a".repeat(40),
    wait: async () => {},
  };
  const attempts = [];
  const reports = await uploadCaptures(directory, {
    ...options,
    perform: async (_url, request) => {
      attempts.push(request);
      return attempts.length === 1
        ? new Response("", { status: 503 })
        : Response.json({ verified: true, testId: id, organizationId });
    },
  });
  assert.equal(reports.length, 1);
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0].body.equals(attempts[1].body));
  assert.equal(attempts[0].redirect, "error");
  for (const response of [
    Response.redirect("https://untrusted.example/upload"),
    Response.json({ verified: false }),
    Response.json({
      verified: true,
      testId: id,
      organizationId: "00000000-0000-4000-8000-000000000999",
    }),
  ]) {
    await assert.rejects(
      uploadCaptures(directory, { ...options, perform: async () => response }),
    );
  }
  await writeFile(
    path.join(directory, "captures.json"),
    JSON.stringify({ version: 1, captures: [{ filename: "../secret.zip" }] }),
  );
  await assert.rejects(uploadCaptures(directory, options), /archive path/);
});
