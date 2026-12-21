import AdmZip from 'adm-zip';
import { chmodSync } from 'node:fs';
import {
  redactSensitiveHeaderValues,
  sanitizeCapturedHar,
} from './capturePrivacy.js';
import type { LaunchOptions } from './types.js';

/** Retains a native trace with the same payload and credential exclusions as HAR. */
export function retainPlaywrightTrace(
  temporary: string,
  destination: string,
  options: LaunchOptions,
): void {
  const input = new AdmZip(temporary);
  const output = new AdmZip();
  const resources = new Set<string>();
  const secrets = new Set<string>(
    Object.values(options.parameters ?? {})
      .filter(
        parameter => parameter.secret && String(parameter.value).length > 0,
      )
      .map(parameter => String(parameter.value)),
  );
  const headers = new Set(
    [
      ...(options.sensitiveHeaders ?? []),
      ...(options.loginRequest
        ? [
            'authorization',
            'authentication',
            ...options.loginRequest.excludeHeaders,
          ]
        : []),
    ].map(name => name.toLowerCase()),
  );
  const cookies = new Set(options.loginRequest?.excludeCookies ?? []);
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);
  const files = input
    .getEntries()
    .filter(entry => /\.(trace|network|stacks)$/.test(entry.entryName));
  const parsed = files.map(entry => ({
    name: entry.entryName,
    events: entry
      .getData()
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line) as unknown),
  }));
  // Learn excluded response-header/cookie values before filtering other trace events.
  for (const file of parsed)
    for (const event of file.events) {
      if (
        !record(event) ||
        event.type !== 'resource-snapshot' ||
        !record(event.snapshot)
      )
        continue;
      for (const message of [event.snapshot.request, event.snapshot.response]) {
        if (!record(message)) continue;
        if (Array.isArray(message.headers))
          for (const header of message.headers) {
            if (
              !record(header) ||
              typeof header.name !== 'string' ||
              typeof header.value !== 'string'
            )
              continue;
            if (
              headers.has(header.name.toLowerCase()) ||
              (/^(cookie|set-cookie)$/i.test(header.name) && cookies.size)
            ) {
              if (header.value) secrets.add(header.value);
            }
          }
        if (Array.isArray(message.cookies))
          for (const cookie of message.cookies) {
            if (
              record(cookie) &&
              cookies.has(String(cookie.name)) &&
              typeof cookie.value === 'string' &&
              cookie.value
            )
              secrets.add(cookie.value);
          }
      }
    }
  const redact = (value: string): string => {
    let safe = redactSensitiveHeaderValues(value, options);
    for (const secret of [...secrets].sort((a, b) => b.length - a.length))
      safe = safe.split(secret).join('[redacted]');
    return safe;
  };
  const redactValue = (value: unknown): unknown => {
    if (typeof value === 'string') return redact(value);
    if (Array.isArray(value)) return value.map(redactValue);
    if (!record(value)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactValue(item)]),
    );
  };
  const references = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(references);
    else if (record(value))
      for (const [key, item] of Object.entries(value)) {
        if ((key === 'sha1' || key === '_sha1') && typeof item === 'string')
          resources.add(`resources/${item}`);
        else references(item);
      }
  };
  for (const file of parsed) {
    const events = file.events.map(event => {
      if (record(event) && event.type === 'context-options') {
        // Context options can contain HTTP credentials, cookies and private paths.
        const context = record(event.options) ? event.options : {};
        event.options = Object.fromEntries(
          [
            'viewport',
            'deviceScaleFactor',
            'isMobile',
            'hasTouch',
            'userAgent',
          ].flatMap(key =>
            context[key] === undefined ? [] : [[key, context[key]]],
          ),
        );
      }
      if (
        record(event) &&
        event.type === 'resource-snapshot' &&
        record(event.snapshot)
      )
        sanitizeCapturedHar({ log: { entries: [event.snapshot] } }, options);
      const safe = redactValue(event);
      references(safe);
      return JSON.stringify(safe);
    });
    output.addFile(
      file.name,
      Buffer.from(events.length ? `${events.join('\n')}\n` : ''),
    );
  }
  // Only keep blobs referenced after body filtering. Never retain orphaned payloads.
  for (const entry of input.getEntries()) {
    if (!resources.has(entry.entryName)) continue;
    const bytes = entry.getData();
    const text = bytes.toString('utf8');
    output.addFile(
      entry.entryName,
      Buffer.from(text, 'utf8').equals(bytes) && !text.includes('\0')
        ? Buffer.from(redact(text))
        : bytes,
    );
  }
  output.writeZip(destination);
  chmodSync(destination, 0o600);
}
