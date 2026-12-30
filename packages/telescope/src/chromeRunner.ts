import { randomUUID } from 'node:crypto';

import { BrowserTrace, hasTraceContext } from './browserTrace.js';
import { TestRunner } from './testRunner.js';
import { log } from './helpers.js';
import type { PriorityInfo } from './types.js';
import type { BrowserContext, Page, CDPSession } from 'playwright';

const TELESCOPE_ID_HEADER = 'x-telescope-id';

class ChromeRunner extends TestRunner {
  /** Scope trace headers to individual HTTP hops without disabling the warm cache. */
  private async traceRequests(client: CDPSession): Promise<void> {
    const target = new URL(this.testURL);
    if (
      !['http:', 'https:'].includes(target.protocol) ||
      this.options.overrideHost?.[target.host] ||
      hasTraceContext(this.options.headers ?? {})
    )
      return;
    const trace = new BrowserTrace(this.options);
    this.browserTrace = trace;
    const repeat = this.options.repeatView;
    client.on('Fetch.requestPaused', ({ requestId, request, resourceType }) => {
      const context =
        resourceType === 'Preflight'
          ? undefined
          : trace.headers(request.url, request.headers);
      // Playwright routes only the first hop. Give each redirect its own
      // timing ID too, even if the new origin is outside the trace.
      let headers;
      if (context || (!repeat && resourceType !== 'Preflight')) {
        headers = Object.entries({ ...request.headers, ...context })
          .filter(
            ([name]) => repeat || name.toLowerCase() !== TELESCOPE_ID_HEADER,
          )
          .map(([name, value]) => ({ name, value: String(value) }));
        if (!repeat)
          headers.push({ name: TELESCOPE_ID_HEADER, value: randomUUID() });
      }
      // A navigation or a cancelled test can dispose a paused request.
      void client
        .send('Fetch.continueRequest', { requestId, headers })
        .catch(() =>
          client
            .send('Fetch.continueRequest', { requestId })
            .catch(() => undefined),
        );
    });
    await client.send('Fetch.enable', {
      patterns: [
        {
          urlPattern: repeat ? `${target.origin}/*` : 'http*://*',
          requestStage: 'Request',
        },
      ],
    });
  }

  /**
   * Given a browser instance, grab the page and then kick off anything that
   * needs to be attached at the page level
   */
  async createPage(browser: BrowserContext): Promise<Page> {
    const page = browser.pages()[0];
    const client: CDPSession = await page.context().newCDPSession(page);
    await client.send('Network.enable');

    // Just before request is sent
    client.on('Network.requestWillBeSent', (params) => {
      const { requestId, request } = params;

      this.priorities[requestId as keyof PriorityInfo] = {
        initialPriority: request.initialPriority,
      };
    });

    // We want all the headers
    client.on('Network.requestWillBeSentExtraInfo', (params) => {
      const { requestId, headers } = params;

      const telescopeHeader = Object.entries(headers)
        .filter(header => header[0].toLowerCase() === TELESCOPE_ID_HEADER)[0];

      if (telescopeHeader) {
        const telescopeId = telescopeHeader[1];
        this.telescopeIdToRequestId[telescopeId] = requestId;
      }
    });

    client.on('Network.resourceChangedPriority', (params) => {
      const { requestId, newPriority } = params;

      this.newPriorities[requestId] = newPriority;
    });

    if (this.options.cpuThrottle) {
      log('CPU THROTTLE ' + this.options.cpuThrottle);
      await client.send('Emulation.setCPUThrottlingRate', {
        rate: this.options.cpuThrottle,
      });
    }
    await this.preparePage(page);
    if (this.options.traceContext) await this.traceRequests(client);

    return page;
  }
}

export { ChromeRunner };
