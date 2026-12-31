import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function command(file, args, options = {}) {
  const child = spawn(file, args, { stdio: "inherit", ...options });
  const [code, signal] = await once(child, "exit");
  if (code !== 0)
    throw new Error(`${path.basename(file)} failed (${signal ?? code}).`);
}
export async function waitForApplication(
  url,
  timeout,
  server,
  perform = fetch,
) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (server && (server.exitCode !== null || server.signalCode !== null))
      throw new Error("Application server exited before it was ready.");
    try {
      const response = await perform(url, {
        signal: AbortSignal.timeout(
          Math.min(2000, Math.max(1, deadline - Date.now())),
        ),
      });
      await response.body?.cancel();
      if (response.status >= 200 && response.status < 400) return;
    } catch {
      /* wait for the server to bind and finish initialization */
    }
    await delay(200);
  }
  throw new Error(
    "Application readiness timed out. Check url and start-command.",
  );
}
async function stopServer(server) {
  if (!server?.pid) return;
  const kill = (signal) => {
    try {
      process.kill(-server.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  kill("SIGTERM");
  await delay(300);
  kill("SIGKILL");
}

/** Application commands and browser captures run before credentials enter the upload step. */
export async function captureApplication(config, reportDirectory, launchTest) {
  const actual = await import("node:fs/promises").then((fs) =>
    fs.realpath(config.directory),
  );
  const root = await import("node:fs/promises").then((fs) =>
    fs.realpath(config.workspace),
  );
  if (actual !== root && !actual.startsWith(`${root}${path.sep}`))
    throw new Error(
      "Working directory escapes the checkout through a symlink.",
    );
  await mkdir(reportDirectory, { recursive: true, mode: 0o700 });
  const manifest = { version: 1, captures: [], failures: [] };
  const applicationEnv = { ...process.env };
  for (const key of [
    "CBT_INGEST_KEY",
    "CORRIDORA_INGEST_KEY",
    "CORRIDORA_API_KEY",
  ])
    delete applicationEnv[key];
  const shell = (script) =>
    script.trim()
      ? command("/bin/bash", ["-e", "-o", "pipefail", "-c", script], {
          cwd: actual,
          env: applicationEnv,
        })
      : Promise.resolve();
  let server;
  const abort = new AbortController();
  const cancel = () => abort.abort();
  process.once("SIGTERM", cancel);
  process.once("SIGINT", cancel);
  try {
    await shell(config.install);
    await shell(config.build);
    if (config.startServer) {
      if (!config.start.trim())
        throw new Error("start-command is required when start-server is true.");
      server = spawn(
        "/bin/bash",
        ["-e", "-o", "pipefail", "-c", config.start],
        { cwd: actual, stdio: "inherit", detached: true, env: applicationEnv },
      );
      server.on("error", cancel);
    }
    await waitForApplication(config.url, config.waitTimeout, server);
    for (const browser of config.browsers) {
      const result = await launchTest({
        url: config.url,
        browser,
        headless: true,
        resultsDir: reportDirectory,
        html: true,
        zip: true,
        uploadUrl: null,
        timeout: config.timeout,
        frameRate: config.frameRate,
        includePlaywrightReport: config.includePlaywrightReport,
        traceContext: config.traceContext,
        browserTimings: config.browserTimings ? {} : false,
        securityChecks: config.securityChecks,
        signal: abort.signal,
      });
      if (result.testId) {
        const filename = `${result.testId}.zip`;
        try {
          const info = await stat(path.join(reportDirectory, filename));
          if (info.isFile())
            manifest.captures.push({
              browser,
              filename,
              captureId: result.testId,
              success: result.success,
            });
        } catch {
          /* A failure before context setup may have no archive. */
        }
      }
      if (!result.success)
        manifest.failures.push({
          browser,
          error: "Telescope capture failed. See the runner diagnostics.",
        });
      if (abort.signal.aborted) break;
    }
  } finally {
    await stopServer(server);
    process.removeListener("SIGTERM", cancel);
    process.removeListener("SIGINT", cancel);
    await writeFile(
      path.join(reportDirectory, "captures.json"),
      JSON.stringify(manifest),
      { mode: 0o600 },
    );
  }
  return manifest;
}

export async function readCaptures(directory) {
  const manifest = JSON.parse(
    await readFile(path.join(directory, "captures.json"), "utf8"),
  );
  if (
    manifest.version !== 1 ||
    !Array.isArray(manifest.captures) ||
    !manifest.captures.length
  )
    throw new Error("No native capture ZIPs are available to upload.");
  for (const capture of manifest.captures)
    if (
      typeof capture.filename !== "string" ||
      !/^\d{4}(?:_\d{2}){5}_[a-f0-9-]{36}\.zip$/.test(capture.filename)
    )
      throw new Error("Invalid capture archive path.");
  return manifest;
}
