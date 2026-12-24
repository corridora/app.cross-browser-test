import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTelescopeCaptureOptions as parseHost, TELESCOPE_OPTIONS_VERSION as hostVersion } from '../src/lib/host/telescope-capture-options.ts';
import { parseTelescopeCaptureOptions as parseShared, TELESCOPE_OPTIONS_VERSION as sharedVersion } from '../src/lib/shared/telescope-capture-options.ts';
import { managedAgentMetadata } from '../src/lib/server/local-controller.ts';

test('both capture contracts advertise the diagnostics contract version', () => {
  assert.equal(hostVersion, 10);
  assert.equal(sharedVersion, 10);
});

test('local capability discovery accepts only the current diagnostics contract', async () => {
  const environment = {
    TELESCOPE_LOCAL_CONTROLLER_URL: 'http://127.0.0.1:4321',
    TELESCOPE_LOCAL_TOKEN: 'fixture-controller-token-32-chars',
  };
  for (const optionsVersion of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, '2', undefined]) {
    const metadata = await managedAgentMetadata(environment, async () =>
      Response.json({ optionsVersion, agentVersion: '1.2.2', devices: [] }),
    );
    assert.equal(metadata.optionsVersion, optionsVersion === 10 ? 10 : 0);
  }
});

test('Lighthouse capability requires an explicit runner advertisement and fails closed', async () => {
  const environment = {
    TELESCOPE_LOCAL_CONTROLLER_URL: 'http://127.0.0.1:4321',
    TELESCOPE_LOCAL_TOKEN: 'fixture-controller-token-32-chars',
  };
  for (const lighthouse of [true, false, 'true', 1, undefined]) {
    const metadata = await managedAgentMetadata(environment, async () => Response.json({ lighthouse }));
    assert.equal(metadata.lighthouse, lighthouse === true);
  }
  assert.equal((await managedAgentMetadata({})).lighthouse, false);
  assert.equal((await managedAgentMetadata(environment, async () => { throw new Error('offline'); })).lighthouse, false);
});

test('managed UI discovers public loopback capabilities without controller credentials', async () => {
  const metadata = await managedAgentMetadata({
    TELESCOPE_LOCAL_CONTROLLER_URL: 'http://127.0.0.1:4321',
  }, async (url, options) => {
    assert.equal(String(url), 'http://127.0.0.1:4321/health');
    assert.equal(options.headers, undefined);
    return Response.json({ lighthouse: true, optionsVersion: 10 });
  });
  assert.equal(metadata.lighthouse, true);
  assert.equal(metadata.optionsVersion, 10);
  for (const origin of ['https://example.com', 'http://127.0.0.1:4321/private']) {
    assert.equal((await managedAgentMetadata({ TELESCOPE_LOCAL_CONTROLLER_URL: origin }, async () => {
      assert.fail('Invalid controller origins must not be contacted');
    })).lighthouse, false);
  }
});

for (const [name, parse] of [['host', parseHost], ['shared', parseShared]]) {
  test(`${name} capture contract defaults to no bodies and preserves sensitive header metadata`, () => {
    assert.deepEqual(parse({ captureRequestBodies: false, captureResponseBodies: false }), {});
    assert.deepEqual(parse({
      headers: { Authorization: 'Bearer fixture' },
      sensitiveHeaders: ['AUTHORIZATION', 'authorization', 'Set-Cookie'],
      captureRequestBodies: true,
      captureResponseBodies: true,
    }), {
      headers: { Authorization: 'Bearer fixture' },
      sensitiveHeaders: ['authorization', 'set-cookie'],
      captureRequestBodies: true,
      captureResponseBodies: true,
    });
    for (const options of [
      { captureRequestBodies: 'true' },
      { captureResponseBodies: 1 },
      { sensitiveHeaders: ['X-Test\r\nOther'] },
      { sensitiveHeaders: ['X-Test: value'] },
      { sensitiveHeaders: Array.from({ length: 51 }, (_, index) => `X-Secret-${index}`) },
    ]) assert.throws(() => parse(options));
  });
}


for (const [name, parse] of [['host', parseHost], ['shared', parseShared]]) {
  test(`${name} native v2 selections stay explicit and bounded across the transport`, () => {
    const browserTimings = {childFrames:true,workers:true,container:true,selfProfiling:true,detailedAttribution:true,annotations:[{selector:'.hero',kind:'element'}],videoSelectors:['video.preview']};
    assert.deepEqual(parse({browserTimings}),{browserTimings});
    assert.deepEqual(parse({browserTimings:false}),{});
    for (const browserTimings of [{workers:'true'},{flags:['--experimental']},{annotations:[{selector:'.hero',kind:'script'}]},{annotations:Array(17).fill({selector:'.hero',kind:'element'})},{videoSelectors:Array(5).fill('video')},{videoSelectors:['video\nsecret']}]) assert.throws(()=>parse({browserTimings}));
  });
}

for (const [name,parse] of [['host',parseHost],['shared',parseShared]]) {
  test(`${name} passive security modules remain explicit, bounded and separate from scanner execution`,()=>{
    const securityChecks={allowedThirdPartyOrigins:['https://example.test'],sri:true,serviceWorkers:true,storageKeyNames:['token'],suppressRules:['sri-missing']};
    assert.deepEqual(parse({securityChecks}),{securityChecks});assert.deepEqual(parse({securityChecks:true}),{securityChecks:true});assert.deepEqual(parse({securityChecks:false}),{});
    for(const securityChecks of [{sri:'true'},{scanner:true},{allowedThirdPartyOrigins:['https://example.test/']},{allowedThirdPartyOrigins:Array(33).fill('https://example.test')},{storageKeyNames:['token\nsecret']},{suppressRules:['invented']}])assert.throws(()=>parse({securityChecks}));
  });
}
