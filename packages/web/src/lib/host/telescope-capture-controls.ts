import type { DestinationHeaderRow } from '@corridora/design-system';
import { parseTelescopeCaptureOptions, type TelescopeCustomMetric } from './telescope-capture-options.ts';

export interface TelescopeCaptureDraft {
  device: string; connectionType: string; frameRate: number | undefined; debug: boolean; disableJS: boolean;
  headers: DestinationHeaderRow[]; cookies: string; flags: string; blockDomains: string; block: string; delay: string;
  captureRequestBodies: boolean; captureResponseBodies: boolean;
  delayUsing: string; firefoxPrefs: string; overrideHost: string; userAgent: string; agentExtra: string;
  authEnabled: boolean; username: string; password: string; authOrigin: string;
  parameters: { name: string; type: 'string' | 'number' | 'boolean'; value: string; secret: boolean }[];
  metricsEnabled: boolean; customMetrics: TelescopeCustomMetric[];
}
export function createTelescopeCaptureDraft(): TelescopeCaptureDraft {
  return { device: '', connectionType: '', frameRate: 1, debug: false, disableJS: false,
    headers: [], cookies: '', captureRequestBodies: false, captureResponseBodies: false,
    flags: '', blockDomains: '', block: '', delay: '', delayUsing: 'continue',
    firefoxPrefs: '', overrideHost: '', userAgent: '', agentExtra: '', authEnabled: false,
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
      captureRequestBodies: draft.captureRequestBodies, captureResponseBodies: draft.captureResponseBodies });
    if (draft.authEnabled) values.auth = { username: draft.username, password: draft.password, ...(draft.authOrigin ? { origin: draft.authOrigin } : {}) };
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
