import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { launchTest } from '../src/index.js';
import { BrowserConfig } from '../src/browsers.js';
import { DeclarativeScriptStepsSchema } from '../src/managedScenario.js';
import { LocalStore } from '../src/localStore.js';
import type { DeclarativeScriptStep } from '../src/types.js';

let origin = '',
  directory = '';
const submissions: string[] = [];
const server = createServer(async (request, response) => {
  response.setHeader('Content-Type', 'text/html');
  if (request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk;
    submissions.push(body);
    response.setHeader('Set-Cookie', 'authenticated=yes; Path=/; SameSite=Lax');
    const password = new URLSearchParams(body).get('password') ?? '';
    response.end(
      `<!doctype html><h1 id="done">Welcome aboard</h1><img src="/pixel?echo=${encodeURIComponent(password)}"><script>performance.mark(${JSON.stringify(password)});console.log(${JSON.stringify(password)});</script>`,
    );
    return;
  }
  response.end(
    `<!doctype html><form method="post" action="/session"><input id="user" name="user"><input id="password" name="password" type="password"><select id="region" name="region"><option value="">Choose</option><option value="eu">Europe</option></select><input id="terms" name="terms" type="checkbox"><button id="submit">Sign in</button></form><div id="status">Waiting</div><script>setTimeout(()=>document.querySelector('#status').textContent='Ready now',150)</script>`,
  );
});
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'cbt-journeys-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error();
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await rm(directory, { recursive: true, force: true });
});

it('rejects executable/ambiguous actions while preserving empty and quoted field values', () => {
  expect(
    DeclarativeScriptStepsSchema.parse([
      { type: 'fill', selector: '#name', value: '' },
    ]),
  ).toHaveLength(1);
  for (const step of [
    { type: 'fill', selector: '#x', value: 1 },
    { type: 'check', selector: '#x', checked: 'false' },
    { type: 'select', selector: 'div >> text=x', value: 'a' },
    { type: 'assert-text', selector: '#x', value: 'x', source: 'process.env' },
    { type: 'evaluate', value: 'document.cookie' },
  ])
    expect(DeclarativeScriptStepsSchema.safeParse([step]).success).toBe(false);
});

for (const browser of BrowserConfig.getBrowsers()) {
  describe(`richer declarative journeys: ${browser}`, () => {
    it('submits real form controls in first/repeat views and keeps marked secrets out of captures', async () => {
      const secret = 'journey-private-supplied-value';
      const steps: DeclarativeScriptStep[] = [
        { type: 'fill', selector: '#user', value: 'a"b \\ c' },
        { type: 'fill', selector: '#password', value: '%credential%' },
        { type: 'select', selector: '#region', value: '%region%' },
        { type: 'check', selector: '#terms', checked: true },
        { type: 'check', selector: '#terms', checked: false },
        { type: 'check', selector: '#terms', checked: true },
        { type: 'assert-text', selector: '#status', value: 'Ready now' },
        { type: 'click', selector: '#submit' },
        { type: 'assert-visible', selector: '#done' },
        { type: 'assert-text', selector: '#done', value: 'Welcome aboard' },
      ];
      const result = await launchTest({
        url: origin,
        browser,
        resultsDir: directory,
        timeout: 3000,
        repeatView: true,
        html: true,
        captureRequestBodies: true,
        captureResponseBodies: true,
        parameters: {
          credential: { type: 'string', value: secret, secret: true },
          region: { type: 'string', value: 'eu' },
        },
        scriptSteps: steps,
        customMetrics: [
          {
            id: 'credential-echo',
            name: 'Credential echo',
            revision: 1,
            type: 'string',
            kind: 'javascript',
            source: 'return parameters.credential;',
            scope: 'view',
          },
        ],
      });
      expect(result.success, JSON.stringify(result)).toBe(true);
      if (!result.resultsPath) throw new Error('No partial capture');
      expect(
        submissions.some(
          body =>
            new URLSearchParams(body).get('password') === secret &&
            new URLSearchParams(body).get('terms') === 'on' &&
            new URLSearchParams(body).get('region') === 'eu',
        ),
      ).toBe(true);
      const scenario = JSON.parse(
        await readFile(path.join(result.resultsPath, 'scenario.json'), 'utf8'),
      );
      expect(scenario.steps).toHaveLength(22);
      expect(
        scenario.steps.every(
          (step: { status: string }) => step.status === 'passed',
        ),
      ).toBe(true);
      const assertSafe = async (base: string): Promise<void> => {
        for (const file of await readdir(base, { withFileTypes: true })) {
          const absolute = path.join(base, file.name);
          if (file.isDirectory()) await assertSafe(absolute);
          else if (/\.(json|har|html)$/.test(file.name))
            expect(await readFile(absolute, 'utf8'), absolute).not.toContain(
              secret,
            );
        }
      };
      await assertSafe(result.resultsPath);
      const config = JSON.parse(
        await readFile(path.join(result.resultsPath, 'config.json'), 'utf8'),
      );
      expect(config.options.parameters).toEqual({
        region: { type: 'string', value: 'eu' },
      });
    }, 120000);
    it('bounds a failed text assertion, saves partial steps and never continues', async () => {
      const result = await launchTest({
        url: origin,
        browser,
        resultsDir: directory,
        timeout: 3000,
        scriptSteps: [
          {
            type: 'assert-text',
            selector: '#status',
            value: 'PRIVATE_EXPECTATION_NOT_IN_ERROR',
          },
          { type: 'click', selector: '#submit' },
        ],
      });
      expect(result.success).toBe(false);
      expect(result.error).not.toContain('PRIVATE_EXPECTATION_NOT_IN_ERROR');
      if (!result.resultsPath) throw new Error('No partial result');
      const scenario = JSON.parse(
        await readFile(path.join(result.resultsPath, 'scenario.json'), 'utf8'),
      );
      expect(scenario.steps[1].status).toBe('failed');
      expect(scenario.steps[2].status).toBe('skipped');
    }, 60000);
  });
}

it('retains secret parameters only in transient local execution and removes them from presets', () => {
  const store = new LocalStore(path.join(directory, 'workspace'));
  try {
    const options = {
      url: 'https://example.com/',
      parameters: {
        password: {
          type: 'string' as const,
          value: 'LOCAL_ONLY_JOURNEY_SECRET',
          secret: true,
        },
        region: { type: 'string' as const, value: 'eu' },
      },
    };
    const job = store.createJob(options);
    expect(store.job(job.id)?.options.parameters).toEqual(options.parameters);
    expect(
      readFileSync(
        path.join(store.metadataRoot, 'jobs', job.id + '.json'),
        'utf8',
      ),
    ).not.toContain('LOCAL_ONLY_JOURNEY_SECRET');
    const definition = store.saveDefinition({ name: 'Form journey', options });
    expect(JSON.stringify(definition)).not.toContain(
      'LOCAL_ONLY_JOURNEY_SECRET',
    );
    store.saveJob({ ...job, status: 'failed' });
    expect(JSON.stringify(store.job(job.id))).not.toContain(
      'LOCAL_ONLY_JOURNEY_SECRET',
    );
  } finally {
    store.close();
  }
});
