import { randomBytes } from 'node:crypto';

import type { HarData, LaunchOptions } from './types.js';

export function hasTraceContext(headers: Record<string, string>): boolean {
  return Object.keys(headers).some(name =>
    /^(traceparent|tracestate)$/i.test(name),
  );
}

function nonzeroHex(bytes: number): string {
  let id: string;
  do {
    id = randomBytes(bytes).toString('hex');
  } while (/^0+$/.test(id));
  return id;
}

/** A new application trace for one measured browser session, independent of
 * the controller's own telemetry and of any previous execution of the test. */
export class BrowserTrace {
  private readonly origin: string;
  private readonly id = nonzeroHex(16);
  private readonly login?: string;
  private readonly delays: RegExp[];

  constructor(options: LaunchOptions) {
    this.origin = new URL(options.url).origin;
    if (options.loginRequest?.capture) {
      const login = new URL(options.loginRequest.endpoint);
      login.hash = '';
      this.login = login.href;
    }
    // route.fetch() follows redirects itself. It cannot recheck the destination
    // of each hop before forwarding overridden headers.
    this.delays =
      options.delayUsing === 'fulfill'
        ? Object.keys(options.delay ?? {}).map(
            pattern => new RegExp(pattern, 'i'),
          )
        : [];
  }

  /** Leave an existing application or user-supplied context intact as a pair. */
  headers(url: string, existing: Record<string, string>) {
    if (
      URL.parse(url)?.origin !== this.origin ||
      url === this.login ||
      this.delays.some(pattern => pattern.test(url)) ||
      hasTraceContext(existing)
    )
      return;
    return {
      traceparent: `00-${this.id}-${nonzeroHex(8)}-01`,
      tracestate: 'corridora=cbt',
    };
  }

  owns(traceparent: string | undefined): boolean {
    return traceparent?.startsWith(`00-${this.id}-`) ?? false;
  }

  /** Only associate an agent-generated trace observed in the retained HAR.
   * Custom and privacy-filtered request headers cannot create an association. */
  recordedId(har: HarData): string | undefined {
    return har.log.entries.some(entry =>
      entry.request.headers.some(
        header =>
          header.name.toLowerCase() === 'traceparent' &&
          this.owns(header.value),
      ),
    )
      ? this.id
      : undefined;
  }
}
