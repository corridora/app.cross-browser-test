import { redactSensitiveHeaderValues } from './capturePrivacy.js';
import type { LaunchOptions } from './types.js';

export type LocalSensitiveOptions = Pick<
  LaunchOptions,
  'headers' | 'sensitiveHeaders' | 'auth' | 'cookies'
>;

/** Selects only explicitly marked custom headers for transient execution. */
export function localSensitiveHeaders(
  options: LocalSensitiveOptions,
): Record<string, string> {
  const names = new Set(
    options.sensitiveHeaders?.map(name => name.toLowerCase()),
  );
  return Object.fromEntries(
    Object.entries(options.headers ?? {}).filter(([name]) =>
      names.has(name.toLowerCase()),
    ),
  );
}

/** Selects credentials and cookies that generate explicitly sensitive headers. */
export function localSensitiveOptions(
  options: LocalSensitiveOptions,
): LocalSensitiveOptions {
  const names = new Set(
    options.sensitiveHeaders?.map(name => name.toLowerCase()),
  );
  const headers = localSensitiveHeaders(options);
  return {
    sensitiveHeaders: options.sensitiveHeaders,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(names.has('authorization') && options.auth
      ? { auth: options.auth }
      : {}),
    ...(names.has('cookie') && options.cookies
      ? { cookies: options.cookies }
      : {}),
  };
}

/** Tracks supplied values separately from names marking generated response headers. */
export function localSensitiveHeaderNames(
  options: LocalSensitiveOptions,
): string[] {
  const values = localSensitiveOptions(options);
  return [
    ...new Set([
      ...Object.keys(values.headers ?? {}).map(name => name.toLowerCase()),
      ...(values.auth ? ['authorization'] : []),
      ...(values.cookies ? ['cookie'] : []),
    ]),
  ];
}

/** Removes marked header values before writing controller records to disk. */
export function withoutLocalSensitiveHeaders<T extends LocalSensitiveOptions>(
  options: T,
): T {
  const sensitive = new Set(
    options.sensitiveHeaders?.map(name => name.toLowerCase()),
  );
  if (!sensitive.size) return options;
  const headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).filter(
      ([name]) => !sensitive.has(name.toLowerCase()),
    ),
  );
  const safe = { ...options };
  if (Object.keys(headers).length) safe.headers = headers;
  else delete safe.headers;
  if (sensitive.has('authorization')) delete safe.auth;
  if (sensitive.has('cookie')) delete safe.cookies;
  return safe;
}

/** Prevents known transient header values from entering saved error metadata. */
export function redactLocalHeaderText(
  text: string | undefined,
  options: LocalSensitiveOptions,
): string | undefined {
  return redactSensitiveHeaderValues(text, { url: '', ...options });
}
