import type { DestinationHeaderRow } from '@corridora/design-system';
import { parseTelescopeCaptureOptions, type TelescopeCustomMetric } from './telescope-capture-options.ts';

const CHROME_FLAG_CHOICES = [
  ['--disable-extensions', 'Disable browser extensions'],
  ['--disable-background-networking', 'Disable background network activity'],
  ['--disable-renderer-backgrounding', 'Keep renderers active in the background'],
  ['--disable-background-timer-throttling', 'Keep background timers unthrottled'],
  ['--disable-backgrounding-occluded-windows', 'Keep covered windows active'],
  ['--hide-scrollbars', 'Hide page scrollbars'],
  ['--force-prefers-reduced-motion', 'Emulate reduced motion preference'],
  ['--force-color-profile=srgb', 'Color profile: sRGB'],
  ['--force-color-profile=display-p3', 'Color profile: Display P3'],
  ['--force-color-profile=color-spin-gamma24', 'Color profile: color spin gamma 2.4'],
  ['--lang=en-US', 'Language: English (United States)'],
  ['--lang=en-GB', 'Language: English (United Kingdom)'],
  ['--lang=de-DE', 'Language: German'],
  ['--lang=es-ES', 'Language: Spanish'],
  ['--lang=fr-FR', 'Language: French'],
  ['--lang=ja-JP', 'Language: Japanese'],
] as const;
const CUSTOM_CHROME_LANGUAGE = /^--lang=[A-Za-z0-9_.-]{1,100}$/;

/** Read both legacy comma-separated drafts and selected flag pills. */
export function telescopeChromeFlags(value: string): string[] {
  return [...new Set(value.split(/[,\n]/).map(flag => flag.trim()).filter(Boolean))];
}

/** Only known switches and bounded managed language values become choices. */
export function telescopeChromeFlagOptions(query: string, current: string) {
  const selected = new Set(telescopeChromeFlags(current));
  const choices: { value: string; label: string; searchText: string; disabled: boolean }[] = CHROME_FLAG_CHOICES.map(([value, description]) => ({
    value, label: value, searchText: description, disabled: selected.has(value),
  }));
  const language = query.trim();
  if (CUSTOM_CHROME_LANGUAGE.test(language) && !choices.some(option => option.value === language)) {
    choices.push({ value: language, label: language, searchText: 'Custom browser language', disabled: selected.has(language) });
  }
  return choices;
}

/** Add a supported flag; language and color profiles each have one active value. */
export function addTelescopeChromeFlag(current: string, choice: string): string {
  if (!CHROME_FLAG_CHOICES.some(([flag]) => flag === choice) && !CUSTOM_CHROME_LANGUAGE.test(choice)) return current;
  const flags = telescopeChromeFlags(current);
  if (flags.includes(choice)) return current;
  const name = choice.split('=', 1)[0];
  const selected = name === '--lang' || name === '--force-color-profile'
    ? flags.filter(flag => flag.split('=', 1)[0] !== name) : flags;
  return [...selected, choice].join('\n');
}

/** Remove one selected flag without changing unrelated choices. */
export function removeTelescopeChromeFlag(current: string, choice: string): string {
  return telescopeChromeFlags(current).filter(flag => flag !== choice).join('\n');
}

export const traceContextHint = 'On Chromium-based browsers, send traceparent and tracestate to the tested origin so you can match requests to server traces. Existing trace headers take precedence.';

export interface TelescopeCaptureDraft {
  device: string; connectionType: string; frameRate: number | undefined; debug: boolean; disableJS: boolean;
  headers: DestinationHeaderRow[]; cookies: string; flags: string; blockDomains: string; block: string; delay: string;
  captureRequestBodies: boolean; captureResponseBodies: boolean; includePlaywrightReport: boolean; traceContext: boolean; browserTelemetry: boolean; visualMetrics: boolean; nativeTimings: boolean; securityChecks: boolean;
  delayUsing: string; firefoxPrefs: string; overrideHost: string; userAgent: string; agentExtra: string;
  loginEndpoint: string; usernameField: string; passwordField: string; loginMethod: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; captureLogin: boolean; excludeHeaders: string[]; excludeCookies: string[];
  authEnabled: boolean; username: string; password: string; authOrigin: string;
  parameters: { name: string; type: 'string' | 'number' | 'boolean'; value: string; secret: boolean }[];
  metricsEnabled: boolean; customMetrics: TelescopeCustomMetric[];
}
export function createTelescopeCaptureDraft(): TelescopeCaptureDraft {
  return { device: '', connectionType: '', frameRate: 1, debug: false, disableJS: false,
    headers: [], cookies: '', captureRequestBodies: false, captureResponseBodies: false, includePlaywrightReport: false, traceContext: false, browserTelemetry: false, visualMetrics: false, nativeTimings: false, securityChecks: false,
    flags: '', blockDomains: '', block: '', delay: '', delayUsing: 'continue',
    firefoxPrefs: '', overrideHost: '', userAgent: '', agentExtra: '', authEnabled: false,
    loginEndpoint: '', usernameField: 'username', passwordField: 'password', loginMethod: 'POST', captureLogin: true, excludeHeaders: [], excludeCookies: [],
    username: '', password: '', authOrigin: '', parameters: [], metricsEnabled: false, customMetrics: [] };
}
/** Drafts containing credentials remain in component memory and are never saved in browser storage. */
export function parseTelescopeCaptureDraft(draft: TelescopeCaptureDraft, browser?: string) {
  try {
    const values: Record<string, unknown> = {};
    const headers: Record<string, string> = Object.create(null);
    const sensitiveHeaders: string[] = [];
    const names = new Set<string>();
    for (const row of draft.headers) {
      const name = row.key.trim();
      if (names.has(name.toLowerCase())) throw new Error('Header names must be unique.');
      if (row.valueMode !== 'replace') throw new Error('Enter a value for every request header.');
      names.add(name.toLowerCase());
      headers[name] = row.value;
      if (row.sensitive) sensitiveHeaders.push(name);
    }
    if (draft.headers.length) values.headers = headers;
    if (sensitiveHeaders.length) values.sensitiveHeaders = sensitiveHeaders;
    for (const key of ['cookies', 'delay', 'firefoxPrefs', 'overrideHost'] as const) {
      if (!draft[key].trim()) continue;
      try { values[key] = JSON.parse(draft[key]); } catch { throw new Error(`Enter valid JSON for ${key}.`); }
    }
    for (const key of ['flags', 'blockDomains', 'block'] as const) if (draft[key].trim()) values[key] = draft[key].split(/[,\n]/).map(value => value.trim()).filter(Boolean);
    for (const key of ['device', 'connectionType', 'userAgent', 'agentExtra'] as const) if (draft[key]) values[key] = draft[key];
    Object.assign(values, { frameRate: draft.frameRate, debug: draft.debug, disableJS: draft.disableJS, delayUsing: draft.delayUsing,
      captureRequestBodies: draft.captureRequestBodies, captureResponseBodies: draft.captureResponseBodies, includePlaywrightReport: draft.includePlaywrightReport, traceContext: draft.traceContext, browserTelemetry: draft.browserTelemetry, visualMetrics: draft.visualMetrics, browserTimings: draft.nativeTimings ? {} : false, securityChecks: draft.securityChecks });
    if (draft.authEnabled) values.loginRequest = { endpoint: draft.loginEndpoint, usernameField: draft.usernameField, username: draft.username, passwordField: draft.passwordField, password: draft.password, method: draft.loginMethod, capture: draft.captureLogin, excludeHeaders: draft.excludeHeaders, excludeCookies: draft.excludeCookies };
    if (draft.parameters.length) {
      const parameters: Record<string, unknown> = Object.create(null);
      for (const row of draft.parameters) {
        if (Object.hasOwn(parameters, row.name)) throw new Error('Parameter names must be unique.');
        if (row.type === 'number' && !row.value.trim()) throw new Error('Enter a parameter number.');
        if (row.type === 'boolean' && !['true', 'false'].includes(row.value)) throw new Error('Boolean parameters must be true or false.');
        parameters[row.name] = { type: row.type, value: row.type === 'number' ? Number(row.value) : row.type === 'boolean' ? row.value === 'true' : row.value, secret: row.secret };
      }
      values.parameters = parameters;
    }
    if (draft.metricsEnabled) {
      if (!draft.customMetrics.length) throw new Error('Add a custom metric or disable custom metrics.');
      values.customMetrics = draft.customMetrics;
    }
    return { options: parseTelescopeCaptureOptions(values, browser), error: '' };
  } catch (error) { return { options: null, error: error instanceof Error ? error.message : 'Check advanced settings.' }; }
}
