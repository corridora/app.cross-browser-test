import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { endpoint, escapeCommand, INGEST_URL } from "./config.mjs";
import { readCaptures } from "./capture.mjs";

/** Upload only to the configured endpoint, reject redirects, and accept verified receipts only. */
export async function uploadCaptures(
  directory,
  {
    key,
    organizationId = "",
    url = INGEST_URL,
    repository,
    commit,
    allowLoopback = false,
    perform = fetch,
    wait = delay,
  },
) {
  if (!key || key.length > 256 || /\s/.test(key))
    throw new Error("Set CORRIDORA_INGEST_KEY as a GitHub Actions secret.");
  console.log(`::add-mask::${escapeCommand(key)}`);
  if (
    organizationId &&
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(organizationId)
  )
    throw new Error("Invalid organization-id.");
  const target = endpoint(url, allowLoopback);
  const manifest = await readCaptures(directory);
  const reports = [];
  for (const capture of manifest.captures) {
    const body = await readFile(path.join(directory, capture.filename));
    if (body.length > 32 * 1024 * 1024)
      throw new Error("Capture ZIP exceeds the 32 MiB upload limit.");
    let verified;
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try {
        response = await perform(target, {
          method: "POST",
          redirect: "error",
          credentials: "omit",
          headers: {
            "content-type": "application/zip",
            "x-corridora-key": key,
            ...(repository && commit
              ? {
                  "x-corridora-ci-repository": repository,
                  "x-corridora-ci-commit": commit,
                }
              : {}),
            ...(organizationId
              ? { "x-corridora-tenant-id": organizationId }
              : {}),
          },
          body,
          signal: AbortSignal.timeout(120_000),
        });
      } catch {
        if (attempt === 2)
          throw new Error(
            "Could not confirm CBT ingestion. Report ZIPs remain in report-path.",
          );
        await wait(1000 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        const retry = response.status === 429 || response.status >= 500;
        await response.body?.cancel();
        if (!retry || attempt === 2)
          throw new Error(
            `CBT ingestion rejected the capture (HTTP ${response.status}). Check the ingest key, organization and upload limits.`,
          );
        const retryAfter = Number(response.headers.get("retry-after"));
        await wait(
          Math.min(
            30,
            Math.max(1, Number.isFinite(retryAfter) ? retryAfter : attempt + 1),
          ) * 1000,
        );
        continue;
      }
      let receipt;
      try {
        receipt = await response.json();
      } catch {
        throw new Error("CBT returned an invalid upload receipt.");
      }
      if (
        receipt.verified !== true ||
        typeof receipt.testId !== "string" ||
        !/^\d{4}(?:_\d{2}){5}_[a-f0-9-]{36}$/.test(receipt.testId) ||
        typeof receipt.organizationId !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
          receipt.organizationId,
        ) ||
        (organizationId &&
          receipt.organizationId.toLowerCase() !== organizationId.toLowerCase())
      )
        throw new Error(
          "CBT did not confirm a verified report in the expected organization.",
        );
      // Derive links from verified identifiers; do not trust arbitrary URLs in a response.
      const workspace = `?workspace=${receipt.organizationId.toLowerCase()}`;
      verified = {
        browser: capture.browser,
        testId: receipt.testId,
        organizationId: receipt.organizationId,
        resultUrl: `https://corridora.ai/cbt/results/${receipt.testId}${workspace}`,
        resultsUrl: `https://corridora.ai/cbt/results${workspace}`,
      };
      break;
    }
    if (!verified)
      throw new Error("CBT ingestion did not return a verified receipt.");
    reports.push(verified);
    await writeFile(
      path.join(directory, "receipts.json"),
      JSON.stringify(reports),
      { mode: 0o600 },
    );
  }
  return reports;
}
