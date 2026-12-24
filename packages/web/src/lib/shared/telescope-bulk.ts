/** Shared admission, preview and progress contract for deferred URL lists. */
export const CBT_BULK_MAX_URLS = 100;
export const CBT_BULK_INPUT_BYTES = 256 * 1024;
export const CBT_BULK_ALLOWANCE_MESSAGE =
  "This bulk test would exhaust your available runs or incur overages. Reduce the URL count or test settings before submitting.";
export const CBT_BULK_POLICY_MESSAGE =
  "Bulk URLs have lower priority than individual tests. We normally queue at least one twenty-fourth of your URL list per hour, but execution times cannot be guaranteed. Use the API if scheduling is important.";
export type BulkQuota = {
  daily: { limit: string | null; used: number; resetsAt: string };
  monthly: { limit: string | null; used: number; resetsAt: string };
};
export function bulkAllowance(requiredUnits: number, quota: BulkQuota) {
  const validRequired = Number.isSafeInteger(requiredUnits) && requiredUnits > 0;
  const remaining = (window: BulkQuota["daily"]) =>
    window.limit === null
      ? null
      : (BigInt(window.limit) - BigInt(window.used) > 0n
          ? BigInt(window.limit) - BigInt(window.used)
          : 0n
        ).toString();
  const daily = remaining(quota.daily),
    monthly = remaining(quota.monthly);
  const limiting = (["daily", "monthly"] as const).filter((key) => {
    const left = key === "daily" ? daily : monthly;
    return validRequired && left !== null && BigInt(requiredUnits) >= BigInt(left);
  });
  return {
    requiredUnits,
    remainingDailyUnits: daily,
    remainingMonthlyUnits: monthly,
    limiting,
    dailyResetsAt: quota.daily.resetsAt,
    monthlyResetsAt: quota.monthly.resetsAt,
    allowed: validRequired && limiting.length === 0,
  };
}
/** Balanced integer allocation across 24 acceptance-anchored hourly buckets. */
export function bulkBucket(index: number, count: number): number {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= count
  )
    throw new Error("Invalid bulk row");
  return Math.floor((index * 24) / count);
}
export function bulkUrlLines(text: string) {
  const lines = text
    .split(/\r\n?|\n/)
    .map((url, index) => ({ url: url.trim(), line: index + 1 }))
    .filter((row) => row.url);
  const seen = new Set<string>();
  return lines.map((row) => {
    let error = "";
    let key = row.url;
    try {
      const url = new URL(row.url);
      key = url.href;
      if (
        !["http:", "https:"].includes(url.protocol) ||
        !url.hostname ||
        url.username ||
        url.password ||
        row.url.length > 2048 ||
        /[\s\\]/.test(row.url) ||
        /%[A-Za-z_][A-Za-z0-9_]*%/.test(row.url)
      )
        error = "Enter an HTTP(S) URL without credentials.";
    } catch {
      error = "Enter an HTTP(S) URL.";
    }
    const duplicate = seen.has(key);
    seen.add(key);
    return { ...row, error, duplicate };
  });
}
export interface BulkChild {
  id: string;
  ordinal: number;
  url: string;
  bucket: number;
  eligibleAt: string;
  state: "pending" | "blocked" | "admitted" | "cancelled" | "expired";
  reason?: string;
  retryAt?: string;
  admittedId?: string;
  deductedUnits: number;
  run?: {
    id: string;
    status: "scheduled" | "running" | "passed" | "failed" | "cancelled";
    publication?: { status: "pending" | "saved"; resultId?: string; isPublic?: boolean };
    cancelRequested: boolean;
  };
  runs?: NonNullable<BulkChild["run"]>[];
}
export interface BulkProgress {
  bulkId: string;
  createdAt: string;
  expiresAt: string;
  estimatedUnits: number;
  deductedUnits: number;
  cancelled: boolean;
  complete: boolean;
  children: BulkChild[];
}
/** Keep credentials, source configuration and operational error strings out of browser relays. */
export function readBulkProgress(value: unknown): BulkProgress | null {
  if (!value || typeof value !== "object") return null;
  const row = value as BulkProgress;
  const uuid = (id: unknown) =>
    typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
  const time = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
  if (
    !uuid(row.bulkId) ||
    !time(row.createdAt) ||
    !time(row.expiresAt) ||
    typeof row.complete !== "boolean" ||
    typeof row.cancelled !== "boolean" ||
    ![row.estimatedUnits, row.deductedUnits].every(
      (value) => Number.isSafeInteger(value) && value >= 0 && value <= 40000,
    ) ||
    !Array.isArray(row.children) ||
    row.children.length < 1 ||
    row.children.length > 100
  )
    return null;
  const children: BulkChild[] = [];
  const ids = new Set<string>();
  for (const child of row.children) {
    if (
      !child ||
      !uuid(child.id) ||
      ids.has(child.id) ||
      child.ordinal !== children.length + 1 ||
      typeof child.url !== "string" ||
      child.url.length > 2048 ||
      !time(child.eligibleAt) ||
      !Number.isInteger(child.bucket) ||
      child.bucket < 0 ||
      child.bucket > 23 ||
      !["pending", "blocked", "admitted", "cancelled", "expired"].includes(child.state) ||
      !Number.isSafeInteger(child.deductedUnits) ||
      child.deductedUnits < 0 ||
      child.deductedUnits > 400 ||
      (child.admittedId !== undefined && !uuid(child.admittedId)) ||
      (child.retryAt !== undefined && !time(child.retryAt))
    )
      return null;
    ids.add(child.id);
    if (child.runs !== undefined && !Array.isArray(child.runs)) return null;
    const project = (run: NonNullable<BulkChild["run"]>) => {
      if (
        !run ||
        typeof run !== "object" ||
        !uuid(run.id) ||
        !["scheduled", "running", "passed", "failed", "cancelled"].includes(run.status) ||
        typeof run.cancelRequested !== "boolean"
      )
        return null;
      const publication = run.publication;
      if (
        publication &&
        (!["pending", "saved"].includes(publication.status) ||
          (publication.resultId !== undefined &&
            (typeof publication.resultId !== "string" ||
              !/^\d{4}(?:_\d{2}){5}_[a-f0-9-]{36}$/.test(publication.resultId))))
      )
        return null;
      return {
        id: run.id,
        status: run.status,
        cancelRequested: run.cancelRequested,
        ...(publication
          ? {
              publication: {
                status: publication.status,
                ...(publication.resultId ? { resultId: publication.resultId } : {}),
                ...(publication.isPublic === true ? { isPublic: true } : {}),
              },
            }
          : {}),
      };
    };
    const runs = child.runs?.map(project);
    if (runs && (runs.length > 10 || runs.some((run) => !run))) return null;
    const run = child.run ? project(child.run) : undefined;
    if (run === null) return null;
    children.push({
      id: child.id,
      ordinal: child.ordinal,
      url: child.url,
      bucket: child.bucket,
      eligibleAt: child.eligibleAt,
      state: child.state,
      deductedUnits: child.deductedUnits,
      ...(child.admittedId ? { admittedId: child.admittedId } : {}),
      ...(child.retryAt ? { retryAt: child.retryAt } : {}),
      ...(child.reason &&
      [
        "quota",
        "location",
        "capacity",
        "permission",
        "configuration",
        "private-settings",
        "unavailable",
      ].includes(child.reason)
        ? { reason: child.reason }
        : {}),
      ...(run ? { run } : {}),
      ...(runs ? { runs: runs as NonNullable<BulkChild["runs"]> } : {}),
    });
  }
  return {
    bulkId: row.bulkId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    estimatedUnits: row.estimatedUnits,
    deductedUnits: row.deductedUnits,
    cancelled: row.cancelled,
    complete: row.complete,
    children,
  };
}

export function readBulkAllowanceDetails(value: unknown): ReturnType<typeof bulkAllowance> | null {
  if (!value || typeof value !== "object") return null;
  const row = value as ReturnType<typeof bulkAllowance>;
  if (
    !Number.isSafeInteger(row.requiredUnits) ||
    row.requiredUnits < 1 ||
    row.requiredUnits > 40000 ||
    ![row.remainingDailyUnits, row.remainingMonthlyUnits].every(
      (value) => value === null || (typeof value === "string" && /^\d{1,30}$/.test(value)),
    ) ||
    ![row.dailyResetsAt, row.monthlyResetsAt].every(
      (value) => typeof value === "string" && Number.isFinite(Date.parse(value)),
    )
  )
    return null;
  const result = bulkAllowance(row.requiredUnits, {
    daily: { limit: row.remainingDailyUnits, used: 0, resetsAt: row.dailyResetsAt },
    monthly: { limit: row.remainingMonthlyUnits, used: 0, resetsAt: row.monthlyResetsAt },
  });
  return result.allowed ? null : result;
}
export interface BulkList {
  submissions: {
    bulkId: string;
    createdAt: string;
    expiresAt: string;
    urlCount: number;
    waiting: number;
    blocked: number;
    deductedUnits: number;
    estimatedUnits: number;
    cancelled: boolean;
  }[];
}
export function readBulkList(value: unknown): BulkList | null {
  if (!value || typeof value !== "object") return null;
  const rows = (value as BulkList).submissions;
  if (!Array.isArray(rows) || rows.length > 25) return null;
  const submissions: BulkList["submissions"] = [];
  for (const row of rows) {
    if (
      !row ||
      typeof row.bulkId !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(row.bulkId) ||
      submissions.some((item) => item.bulkId === row.bulkId) ||
      ![row.createdAt, row.expiresAt].every(
        (value) => typeof value === "string" && Number.isFinite(Date.parse(value)),
      ) ||
      ![row.urlCount, row.waiting, row.blocked].every(
        (value) => Number.isInteger(value) && value >= 0 && value <= 100,
      ) ||
      ![row.deductedUnits, row.estimatedUnits].every(
        (value) => Number.isSafeInteger(value) && value >= 0 && value <= 40000,
      ) ||
      typeof row.cancelled !== "boolean"
    )
      return null;
    submissions.push({
      bulkId: row.bulkId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      urlCount: row.urlCount,
      waiting: row.waiting,
      blocked: row.blocked,
      deductedUnits: row.deductedUnits,
      estimatedUnits: row.estimatedUnits,
      cancelled: row.cancelled,
    });
  }
  return { submissions };
}
