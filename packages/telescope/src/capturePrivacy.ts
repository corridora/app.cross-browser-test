import type { LaunchOptions } from './types.js';

const headerNames = (options: LaunchOptions): Set<string> =>
  new Set(
    [
      ...(options.sensitiveHeaders ?? []),
      ...(options.loginRequest
        ? [
            'authentication',
            'authorization',
            ...options.loginRequest.excludeHeaders,
          ]
        : []),
    ].map(name => name.toLowerCase()),
  );

/** Rejects credential-bearing target URLs before private execution can be persisted. */
export function assertSensitiveAuthorizationUrl(options: LaunchOptions): void {
  if (!headerNames(options).has('authorization')) return;
  const target = new URL(options.url);
  if (target.username || target.password)
    throw new Error(
      'Use the auth option instead of URL credentials when Authorization is marked sensitive.',
    );
}

/** Removes explicitly sensitive headers from persisted configuration. */
export function capturedOptions(options: LaunchOptions): LaunchOptions {
  const safe = { ...options };
  const sensitive = headerNames(options);
  delete safe.loginRequest;
  if (safe.headers) {
    safe.headers = Object.fromEntries(
      Object.entries(safe.headers).filter(
        ([name]) => !sensitive.has(name.toLowerCase()),
      ),
    );
  }
  if (sensitive.has('authorization')) delete safe.auth;
  if (sensitive.has('cookie') || options.loginRequest?.excludeCookies.length)
    delete safe.cookies;
  // A command line can contain the original JSON header map in either flag form.
  if (sensitive.size) delete safe.command;
  if (safe.parameters) {
    safe.parameters = Object.fromEntries(
      Object.entries(safe.parameters).filter(([, parameter]) => !parameter.secret),
    );
    if (!Object.keys(safe.parameters).length) delete safe.parameters;
  }
  if (Object.values(options.parameters ?? {}).some(parameter => parameter.secret))
    delete safe.command;
  delete safe.allowedHosts;
  delete safe.signal;
  delete safe.onProgress;
  return safe;
}

function suppliedSensitiveValues(options: LaunchOptions): string[] {
  const sensitive = headerNames(options);
  const values = Object.entries(options.headers ?? {})
    .filter(([name]) => sensitive.has(name.toLowerCase()))
    .map(([, item]) => item);
  for (const parameter of Object.values(options.parameters ?? {})) {
    if (parameter.secret) {
      const value = String(parameter.value);
      values.push(
        value,
        encodeURIComponent(value),
        new URLSearchParams({ value }).toString().slice(6),
      );
    }
  }
  if (sensitive.has('authorization') && options.auth) {
    const { username, password } = options.auth;
    const basic = Buffer.from(`${username}:${password}`).toString('base64');
    values.push(username, password, basic, `Basic ${basic}`);
  }
  if (sensitive.has('cookie') && options.cookies) {
    const cookies = Array.isArray(options.cookies)
      ? options.cookies
      : [options.cookies];
    for (const cookie of cookies)
      values.push(cookie.value, `${cookie.name}=${cookie.value}`);
  }
  if (options.loginRequest) {
    for (const value of [
      options.loginRequest.username,
      options.loginRequest.password,
    ])
      values.push(
        value,
        encodeURIComponent(value),
        new URLSearchParams({ value }).toString().slice(6),
      );
  }
  return [...new Set(values.filter(value => value.length > 0))].sort(
    (left, right) => right.length - left.length,
  );
}

/** Masks copies of supplied sensitive header values in text diagnostics. */
export function redactSensitiveHeaderValues<T>(
  value: T,
  options: LaunchOptions,
): T {
  return redactValues(value, suppliedSensitiveValues(options));
}

function redactValues<T>(value: T, values: string[]): T {
  if (!values.length) return value;
  if (typeof value === 'string') {
    const pattern = values
      .map(item => item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    return value.replace(new RegExp(pattern, 'g'), '[redacted]') as T;
  }
  if (Array.isArray(value))
    return value.map(item => redactValues(item, values)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      redactValues(key, values),
      redactValues(item, values),
    ]),
  ) as T;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Capture privacy filtering failed: invalid HAR');
  return value as Record<string, unknown>;
}

/** Filters the temporary browser HAR before it enters retained results. */
export function sanitizeCapturedHar(
  value: unknown,
  options: LaunchOptions,
): unknown {
  const har = object(value);
  const log = object(har.log);
  if (!Array.isArray(log.entries))
    throw new Error('Capture privacy filtering failed: invalid HAR entries');
  const sensitive = headerNames(options);
  const secretValues: string[] = suppliedSensitiveValues(options);
  const excludedCookies = new Set(options.loginRequest?.excludeCookies ?? []);
  for (const raw of log.entries) {
    const entry = object(raw);
    const request = object(entry.request);
    const response = object(entry.response);
    for (const message of [request, response]) {
      if (!Array.isArray(message.headers))
        throw new Error(
          'Capture privacy filtering failed: invalid HAR headers',
        );
      message.headers = message.headers.filter(rawHeader => {
        const header = object(rawHeader);
        if (typeof header.name !== 'string' || typeof header.value !== 'string')
          throw new Error(
            'Capture privacy filtering failed: invalid HAR header',
          );
        if (
          excludedCookies.size &&
          /^(cookie|set-cookie)$/i.test(header.name)
        ) {
          if (header.name.toLowerCase() === 'set-cookie') {
            if (excludedCookies.has(header.value.split('=', 1)[0].trim())) {
              secretValues.push(String(header.value));
              return false;
            }
          } else {
            header.value = header.value
              .split(';')
              .filter(
                part => !excludedCookies.has(part.trim().split('=', 1)[0]),
              )
              .join(';');
            if (!header.value) return false;
          }
        }
        if (!sensitive.has(header.name.toLowerCase())) return true;
        if (header.value) secretValues.push(String(header.value));
        return false;
      });
    }
    for (const message of [request, response]) {
      if (Array.isArray(message.cookies))
        message.cookies = message.cookies.filter(raw => {
          const cookie = object(raw);
          if (!excludedCookies.has(String(cookie.name))) return true;
          if (typeof cookie.value === 'string') secretValues.push(cookie.value);
          return false;
        });
    }
    if (sensitive.has('cookie')) request.cookies = [];
    if (sensitive.has('set-cookie')) response.cookies = [];
    if (!options.captureRequestBodies) delete request.postData;
    if (
      Object.values(options.parameters ?? {}).some(parameter => parameter.secret) &&
      object(response.content).encoding === 'base64'
    ) {
      // Binary payloads cannot be reliably text-redacted; retain their metadata only.
      for (const key of ['text', 'encoding', '_file', '_sha1'])
        delete object(response.content)[key];
    }
    if (!options.captureResponseBodies) {
      const content = object(response.content);
      for (const key of ['text', 'encoding', '_file', '_sha1'])
        delete content[key];
    }
  }
  // Mask reflected copies in retained payload fields without changing capture IDs,
  // artifact hashes, timing metadata or other structural fields.
  const values = [
    ...new Set([
      ...secretValues,
      ...Object.entries(options.headers ?? {})
        .filter(
          ([name, item]) =>
            sensitive.has(name.toLowerCase()) && item.length > 0,
        )
        .map(([, item]) => item),
    ]),
  ].sort((left, right) => right.length - left.length);
  for (const raw of log.entries) {
    const entry = object(raw);
    const request = object(entry.request);
    const response = object(entry.response);
    if (request.postData)
      request.postData = redactValues(request.postData, values);
    response.content = redactValues(response.content, values);
  }
  if (
    options.loginRequest ||
    Object.values(options.parameters ?? {}).some(parameter => parameter.secret)
  ) {
    for (const raw of log.entries) {
      const entry = object(raw);
      for (const message of [object(entry.request), object(entry.response)]) {
        for (const key of [
          'url',
          'queryString',
          'postData',
          'headers',
          'cookies',
          'content',
          'redirectURL',
        ]) {
          if (message[key] !== undefined)
            message[key] = redactValues(message[key], values);
        }
      }
    }
  }
  return har;
}
