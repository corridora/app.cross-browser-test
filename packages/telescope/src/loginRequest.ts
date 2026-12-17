import type { Page } from 'playwright';
import type { TelescopeLoginRequest } from './types.js';

/** Submits credentials using the browser context's session and network proxy. */
export async function submitLoginRequest(
  page: Page,
  login: TelescopeLoginRequest,
  capture = false,
): Promise<void> {
  const form = {
    [login.usernameField]: login.username,
    [login.passwordField]: login.password,
  };
  try {
    if (!capture) {
      const response = await page.context().request.fetch(login.endpoint, {
        method: login.method,
        form,
        maxRedirects: 0,
      });
      const status = response.status();
      await response.dispose();
      if (status >= 400) throw new Error('Login rejected');
      return;
    }
    await page.route(
      login.endpoint,
      async route => {
        await route.continue({
          method: login.method,
          postData: new URLSearchParams(form).toString(),
          headers: {
            ...route.request().headers(),
            'content-type': 'application/x-www-form-urlencoded',
          },
        });
      },
      { times: 1 },
    );
    const response = await page.goto(login.endpoint, {
      waitUntil: 'networkidle',
    });
    if (!response || response.status() >= 400)
      throw new Error('Login rejected');
  } catch {
    // Network errors may contain request payloads; expose a fixed message only.
    throw new Error(
      'Authentication request failed. Check the login endpoint and credentials.',
    );
  }
}
