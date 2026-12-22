/** Versioned provider snapshots. Separate from immutable browser observations and lab summaries. */
export type InsightStatus =
  | "pending"
  | "ready"
  | "partial"
  | "no-record"
  | "unavailable"
  | "disabled";
export type InsightSource = "crux" | "beacon" | "technologies";
export interface InsightMetric {
  p75: number | null;
  p90?: number | null;
  samples?: number;
  histogram?: { start: number; end?: number; density: number }[];
}
export interface InsightSnapshot {
  source: InsightSource;
  status: InsightStatus;
  revision: number;
  producerRevision: string;
  reason?:
    | "not-configured"
    | "not-scheduled"
    | "not-eligible"
    | "no-coverage"
    | "provider-error"
    | "quota"
    | "invalid-response"
    | "capture-unavailable"
    | "no-prior-catalog"
    | "sparse"
    | "budget"
    | "unsupported";
  attribution?: { name: string; url: string; license: string; processing: string };
  retrievedAt?: string;
  period?: { first: string; last: string };
  metrics?: Partial<Record<"lcp" | "inp" | "cls", InsightMetric>>;
  origin?: string;
  formFactor?: "ALL" | "PHONE" | "DESKTOP" | "TABLET";
  cohorts?: {
    id: string;
    device: "All" | "Mobile" | "Desktop" | "Tablet";
    engine: "All" | "Blink" | "WebKit" | "Gecko";
    status: "ready" | "sparse" | "unavailable";
    period: { first: string; last: string };
    retrievedAt: string;
    metrics: Partial<Record<"lcp" | "inp" | "cls", InsightMetric>>;
  }[];
  technologies?: {
    name: string;
    slug: string;
    confidence: number;
    categories: string[];
    version?: string;
    evidence: string[];
  }[];
  coverage?: {
    headers: boolean;
    resourceNames: boolean;
    dom: false;
    javascript: false;
    truncated: boolean;
  };
}
export interface TelescopeEnrichments {
  schemaVersion: 1;
  crux?: InsightSnapshot;
  beacon?: InsightSnapshot;
  technologies?: InsightSnapshot;
}
export const INSIGHT_NOTICES = {
  crux: {
    name: "Chrome UX Report (CrUX)",
    url: "https://developer.chrome.com/docs/crux",
    license: "Google APIs terms; Chrome for Developers data terms",
    processing:
      "Origin-level 28-day aggregated Chrome field observations; provider p75 and histogram.",
  },
  beacon: {
    name: "Cloudflare BEACON / RUM Archive",
    url: "https://rumarchive.com/datasets/#cloudflare-beacon-dataset",
    license: "CC BY-SA 4.0 — https://creativecommons.org/licenses/by-sa/4.0/",
    processing:
      "Adapted: merged page-view histograms across 28 complete source days; approximate p75/p90; source CLS divided by 1000. Retain attribution and ShareAlike terms when redistributing adapted data.",
  },
  technologies: {
    name: "HTTP Archive Wappalyzer fork",
    url: "https://github.com/HTTPArchive/wappalyzer",
    license: "GPL-3.0; worker corresponding source and notices accompany its distribution",
    processing:
      "Passive retained header/resource-name inference; confidence is a fingerprint heuristic, not proof.",
  },
} as const;
export const INSIGHT_SOURCES = ["crux", "beacon", "technologies"] as const;
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const number = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= Number.MAX_SAFE_INTEGER;
const label = (x: unknown, max = 120): x is string =>
  typeof x === "string" && x.length <= max && ![...x].some((c) => c < " " || c === "\x7f");
const date = (x: unknown): x is string =>
  typeof x === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
const instant = (x: unknown): x is string =>
  typeof x === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(x) &&
  Number.isFinite(Date.parse(x)) &&
  x.length <= 32;
function period(value: unknown): InsightSnapshot["period"] {
  return object(value) && date(value.first) && date(value.last) && value.first <= value.last
    ? { first: value.first, last: value.last }
    : undefined;
}
function metrics(value: unknown): InsightSnapshot["metrics"] {
  if (!object(value)) return;
  const result: NonNullable<InsightSnapshot["metrics"]> = {};
  for (const key of ["lcp", "inp", "cls"] as const) {
    const item = value[key];
    if (!object(item)) continue;
    const metric: InsightMetric = { p75: number(item.p75) ? item.p75 : null };
    if (number(item.p90) || item.p90 === null) metric.p90 = item.p90;
    if (number(item.samples) && Number.isSafeInteger(item.samples)) metric.samples = item.samples;
    if (Array.isArray(item.histogram) && item.histogram.length === 3) {
      const bins = item.histogram.flatMap((bin) =>
        object(bin) &&
        number(bin.start) &&
        number(bin.density) &&
        bin.density <= 1 &&
        (bin.end === undefined || (number(bin.end) && bin.end > bin.start))
          ? [
              {
                start: bin.start,
                ...(number(bin.end) ? { end: bin.end } : {}),
                density: bin.density,
              },
            ]
          : [],
      );
      if (
        bins.length === 3 &&
        Math.abs(bins.reduce((sum, b) => sum + b.density, 0) - 1) <= 0.02 &&
        bins[0].start === 0 &&
        bins[0].end === bins[1].start &&
        bins[1].end === bins[2].start &&
        bins[2].end === undefined
      )
        metric.histogram = bins;
    }
    result[key] = metric;
  }
  return result;
}
/** Project known bounded fields; raw policies, URLs, provider messages and versions never leak through public views. */
export function readTelescopeEnrichments(
  value: unknown,
  publicView = false,
): TelescopeEnrichments | undefined {
  if (!object(value) || value.schemaVersion !== 1 || JSON.stringify(value).length > 262144) return;
  const result: TelescopeEnrichments = { schemaVersion: 1 };
  for (const source of INSIGHT_SOURCES) {
    const item = value[source];
    if (
      !object(item) ||
      item.source !== source ||
      !["pending", "ready", "partial", "no-record", "unavailable", "disabled"].includes(
        String(item.status),
      ) ||
      !Number.isSafeInteger(item.revision) ||
      Number(item.revision) < 1 ||
      !label(item.producerRevision)
    )
      continue;
    const snapshot: InsightSnapshot = {
      attribution: INSIGHT_NOTICES[source],
      source,
      status: item.status as InsightStatus,
      revision: Number(item.revision),
      producerRevision: item.producerRevision,
    };
    if (
      [
        "not-configured",
        "not-scheduled",
        "not-eligible",
        "no-coverage",
        "provider-error",
        "quota",
        "invalid-response",
        "capture-unavailable",
        "no-prior-catalog",
        "sparse",
        "budget",
        "unsupported",
      ].includes(String(item.reason))
    )
      snapshot.reason = item.reason as InsightSnapshot["reason"];
    if (instant(item.retrievedAt)) snapshot.retrievedAt = item.retrievedAt;
    snapshot.period = period(item.period);
    if (source === "crux") {
      try {
        const url = new URL(String(item.origin));
        if (
          ["https:", "http:"].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          url.origin === item.origin
        )
          snapshot.origin = url.origin;
      } catch {
        /* Unknown scope remains absent. */
      }
      if (["ALL", "PHONE", "DESKTOP", "TABLET"].includes(String(item.formFactor)))
        snapshot.formFactor = item.formFactor as InsightSnapshot["formFactor"];
      snapshot.metrics = metrics(item.metrics);
    }
    if (source === "beacon" && Array.isArray(item.cohorts))
      snapshot.cohorts = item.cohorts.slice(0, 8).flatMap((cohort) => {
        if (
          !object(cohort) ||
          !label(cohort.id, 64) ||
          !["All", "Mobile", "Desktop", "Tablet"].includes(String(cohort.device)) ||
          !["All", "Blink", "WebKit", "Gecko"].includes(String(cohort.engine)) ||
          !["ready", "sparse", "unavailable"].includes(String(cohort.status)) ||
          !period(cohort.period) ||
          !instant(cohort.retrievedAt)
        )
          return [];
        return [
          {
            id: cohort.id,
            device: cohort.device as "All",
            engine: cohort.engine as "All",
            status: cohort.status as "ready",
            period: period(cohort.period)!,
            retrievedAt: cohort.retrievedAt,
            metrics: metrics(cohort.metrics) ?? {},
          },
        ];
      });
    if (source === "technologies") {
      snapshot.technologies = Array.isArray(item.technologies)
        ? item.technologies
            .slice(0, 100)
            .flatMap((tech) =>
              object(tech) &&
              label(tech.name) &&
              typeof tech.slug === "string" &&
              /^[a-z0-9-]{1,160}$/.test(tech.slug) &&
              number(tech.confidence) &&
              tech.confidence <= 100
                ? [
                    {
                      name: tech.name,
                      slug: tech.slug,
                      confidence: tech.confidence,
                      categories: Array.isArray(tech.categories)
                        ? tech.categories.filter((x) => label(x, 80)).slice(0, 10)
                        : [],
                      ...(!publicView && label(tech.version, 30) ? { version: tech.version } : {}),
                      evidence:
                        !publicView && Array.isArray(tech.evidence)
                          ? tech.evidence
                              .filter((x) =>
                                ["headers", "scriptSrc", "url", "xhr", "implied"].includes(
                                  String(x),
                                ),
                              )
                              .slice(0, 5)
                          : [],
                    },
                  ]
                : [],
            )
        : [];
      if (object(item.coverage))
        snapshot.coverage = {
          headers: item.coverage.headers === true,
          resourceNames: item.coverage.resourceNames === true,
          dom: false,
          javascript: false,
          truncated: item.coverage.truncated === true,
        };
    }
    result[source] = snapshot;
  }
  return result;
}
