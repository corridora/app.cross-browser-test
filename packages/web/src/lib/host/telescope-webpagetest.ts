export interface WebPageTestMetrics {
  version: 1;
  source: 'webpagetest';
  run: number;
  view: 'first' | 'repeat';
  step: number;
  metrics: { name: string; field: string; value: number; unit: 'ms' | 'bytes' | 'score' | 'count' }[];
  warnings: string[];
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value);
export function readWebPageTestMetrics(value: unknown): WebPageTestMetrics | null {
  if (!object(value) || value.version !== 1 || value.source !== 'webpagetest' || !['first', 'repeat'].includes(String(value.view))
    || ![value.run, value.step].every(n => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 9999)
    || !Array.isArray(value.metrics) || value.metrics.length > 32 || !Array.isArray(value.warnings) || value.warnings.length > 16
    || !value.warnings.every(text) || !value.metrics.every(row => object(row) && text(row.name) && text(row.field)
      && typeof row.value === 'number' && Number.isFinite(row.value) && row.value >= 0 && ['ms', 'bytes', 'score', 'count'].includes(String(row.unit)))) return null;
  const source = value as unknown as WebPageTestMetrics;
  return { version: 1, source: 'webpagetest', run: source.run, view: source.view, step: source.step,
    metrics: source.metrics.map(row => ({ name: row.name, field: row.field, value: row.value, unit: row.unit })), warnings: [...source.warnings] };
}

/** Source-defined imported media, kept separate from native RGB/capture clocks. */
export interface WebPageTestMedia {
  version: 1;
  source: "webpagetest";
  conversionRevision: 2;
  status: "ready" | "partial" | "unavailable";
  clock: "wpt-reported-step" | "wpt-video";
  alignment: "wpt-reported-step" | "unavailable";
  frames: { path: string; ms: number; percent?: number }[];
  video: { path: "wpt-video.mp4"; mime: "video/mp4"; alignment: "unavailable" } | null;
  warnings: string[];
}
export interface WebPageTestTrace {
  version: 1;
  source: "webpagetest";
  conversionRevision: 2;
  status: "partial" | "unavailable";
  clock: "recorded-navigation" | "unavailable";
  dropped: number;
  events: {
    id: number;
    name: "task" | "script" | "layout" | "style" | "paint" | "composite";
    ms: number;
    durationMs: number;
  }[];
  warnings: string[];
}
const wptRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const wptNumber = (value: unknown, max = 3600000): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
const wptWarnings = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= 8 &&
  value.every(
    (item) =>
      typeof item === "string" &&
      item.length <= 512 &&
      !Array.from(item).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
  );
export function readWebPageTestMedia(value: unknown): WebPageTestMedia | null {
  if (
    !wptRecord(value) ||
    value.version !== 1 ||
    value.source !== "webpagetest" ||
    value.conversionRevision !== 2 ||
    !["ready", "partial", "unavailable"].includes(String(value.status)) ||
    !["wpt-reported-step", "wpt-video"].includes(String(value.clock)) ||
    !["wpt-reported-step", "unavailable"].includes(String(value.alignment)) ||
    !wptWarnings(value.warnings) ||
    !Array.isArray(value.frames) ||
    value.frames.length > 512
  )
    return null;
  const frames: WebPageTestMedia["frames"] = [];
  for (const frame of value.frames) {
    if (
      !wptRecord(frame) ||
      typeof frame.path !== "string" ||
      !/^filmstrip\/wpt_[0-9]{4}\.(?:jpg|png)$/.test(frame.path) ||
      !wptNumber(frame.ms) ||
      (frame.percent !== undefined && !wptNumber(frame.percent, 100)) ||
      frames.some((item) => item.path === frame.path || item.ms === frame.ms)
    )
      return null;
    frames.push({
      path: frame.path,
      ms: frame.ms,
      ...(frame.percent !== undefined ? { percent: frame.percent as number } : {}),
    });
  }
  if (
    value.video !== null &&
    (!wptRecord(value.video) ||
      value.video.path !== "wpt-video.mp4" ||
      value.video.mime !== "video/mp4" ||
      value.video.alignment !== "unavailable")
  )
    return null;
  if (value.alignment === "wpt-reported-step" && value.clock !== "wpt-reported-step") return null;
  return {
    version: 1,
    source: "webpagetest",
    conversionRevision: 2,
    status: value.status as WebPageTestMedia["status"],
    clock: value.clock as WebPageTestMedia["clock"],
    alignment: value.alignment as WebPageTestMedia["alignment"],
    frames: frames.sort((a, b) => a.ms - b.ms),
    video:
      value.video === null
        ? null
        : { path: "wpt-video.mp4", mime: "video/mp4", alignment: "unavailable" },
    warnings: [...value.warnings],
  };
}
export function readWebPageTestTrace(value: unknown): WebPageTestTrace | null {
  if (
    !wptRecord(value) ||
    value.version !== 1 ||
    value.source !== "webpagetest" ||
    value.conversionRevision !== 2 ||
    !["partial", "unavailable"].includes(String(value.status)) ||
    !["recorded-navigation", "unavailable"].includes(String(value.clock)) ||
    !Number.isSafeInteger(value.dropped) ||
    !wptNumber(value.dropped, 1e9) ||
    !wptWarnings(value.warnings) ||
    !Array.isArray(value.events) ||
    value.events.length > 2048
  )
    return null;
  const events: WebPageTestTrace["events"] = [];
  for (const event of value.events) {
    if (
      !wptRecord(event) ||
      !Number.isSafeInteger(event.id) ||
      !wptNumber(event.id, 2048) ||
      event.id < 1 ||
      events.some((item) => item.id === event.id) ||
      !["task", "script", "layout", "style", "paint", "composite"].includes(String(event.name)) ||
      !wptNumber(event.ms) ||
      !wptNumber(event.durationMs)
    )
      return null;
    events.push({
      id: event.id,
      name: event.name as WebPageTestTrace["events"][number]["name"],
      ms: event.ms,
      durationMs: event.durationMs,
    });
  }
  if (value.clock === "unavailable" && events.length) return null;
  return {
    version: 1,
    source: "webpagetest",
    conversionRevision: 2,
    status: value.status as WebPageTestTrace["status"],
    clock: value.clock as WebPageTestTrace["clock"],
    dropped: value.dropped as number,
    events,
    warnings: [...value.warnings],
  };
}
