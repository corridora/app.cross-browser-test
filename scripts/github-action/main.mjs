import { createRequire } from "node:module";
import { cp, mkdir, mkdtemp, readFile, appendFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  browsers,
  browserInstallArguments,
  settings,
  escapeCommand,
} from "./config.mjs";
import { command, captureApplication } from "./capture.mjs";
import { uploadCaptures } from "./upload.mjs";

const env = process.env;
const output = async (name, value) => {
  if (env.GITHUB_OUTPUT)
    await appendFile(env.GITHUB_OUTPUT, `${name}=${value}\n`);
};
async function main() {
  if (
    process.platform !== "linux" ||
    Number(process.versions.node.split(".")[0]) < 24
  )
    throw new Error("Use an Ubuntu runner with Node.js 24 or newer.");
  const phase = process.argv[2];
  if (phase === "prepare") {
    const selected = browsers(env.CBT_BROWSERS);
    const root = await mkdtemp(path.join(env.RUNNER_TEMP, "corridora-cbt-"));
    const tools = path.join(root, "tools"),
      reports = path.join(root, "reports");
    await mkdir(tools, { mode: 0o700 });
    await mkdir(reports, { mode: 0o700 });
    const action = env.CBT_ACTION_PATH;
    for (const filename of [
      "package.json",
      "package-lock.json",
      "packages/telescope",
      "packages/waterfall",
    ])
      await cp(path.join(action, filename), path.join(tools, filename), {
        recursive: true,
        filter: (source) =>
          !["node_modules", "dist", "results", ".telescope"].includes(
            path.basename(source),
          ),
      });
    await command(
      "npm",
      [
        "ci",
        "--ignore-scripts",
        "--workspace",
        "packages/telescope",
        "--workspace",
        "packages/waterfall",
        "--include-workspace-root",
      ],
      { cwd: tools },
    );
    await command("npm", ["run", "build", "-w", "packages/telescope"], {
      cwd: tools,
    });
    const require = createRequire(
      path.join(tools, "packages/telescope/package.json"),
    );
    const playwright = path.join(
      path.dirname(require.resolve("playwright/package.json")),
      "cli.js",
    );
    await command(
      process.execPath,
      [playwright, ...browserInstallArguments(selected)],
      { cwd: tools },
    );
    await command(
      process.getuid?.() === 0 ? "apt-get" : "sudo",
      process.getuid?.() === 0
        ? ["install", "-y", "ffmpeg"]
        : ["apt-get", "install", "-y", "ffmpeg"],
    );
    await output("tool-root", tools);
    await output("report-path", reports);
  } else if (phase === "capture") {
    if (!env.CBT_REPORT_PATH || !env.CBT_TOOL_ROOT)
      throw new Error("Telescope tools were not prepared.");
    const { launchTest } = await import(
      pathToFileURL(
        path.join(env.CBT_TOOL_ROOT, "packages/telescope/dist/src/index.js"),
      ).href
    );
    let result;
    try {
      result = await captureApplication(
        settings(),
        env.CBT_REPORT_PATH,
        launchTest,
      );
    } finally {
      try {
        const manifest = JSON.parse(
          await readFile(
            path.join(env.CBT_REPORT_PATH, "captures.json"),
            "utf8",
          ),
        );
        if (manifest.captures.length)
          await output("report-path", env.CBT_REPORT_PATH);
      } catch {
        /* no partial artifacts */
      }
    }
    if (result.failures.length)
      throw new Error(
        "One or more Telescope captures failed. Available reports are still uploaded.",
      );
  } else if (phase === "upload") {
    const reports = await uploadCaptures(env.CBT_REPORT_PATH, {
      key: env.CBT_INGEST_KEY,
      organizationId: env.CBT_ORGANIZATION_ID,
      url: env.CBT_INGEST_URL,
      repository: env.GITHUB_REPOSITORY,
      commit: env.GITHUB_SHA,
    });
    await output("result-url", reports[0].resultUrl);
    await output("results-url", reports[0].resultsUrl);
    await output("reports", JSON.stringify(reports));
    if (env.GITHUB_STEP_SUMMARY)
      await appendFile(
        env.GITHUB_STEP_SUMMARY,
        `### Corridora CBT\n\n${reports.map((report) => `- **${report.browser}**: [View private report](${report.resultUrl})`).join("\n")}\n\n[Organization results](${reports[0].resultsUrl})\n`,
      );
  } else throw new Error("Expected prepare, capture or upload phase.");
}
main().catch((error) => {
  console.error(`::error::${escapeCommand(error.message)}`);
  process.exitCode = 1;
});
