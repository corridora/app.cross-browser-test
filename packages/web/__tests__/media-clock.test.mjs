import assert from 'node:assert/strict';
import { test } from 'node:test';
import { harMediaAxis } from '@corridora/design-system/har-media';
import { captureMediaHar, captureOriginEpoch } from '../(app)/product/telescope/report/data.ts';

const epoch = Date.parse('2026-12-20T00:00:00Z');
const iso = (ms) => new Date(epoch + ms).toISOString();

function calibratedCapture() {
  // The video starts at navigation, 1500 ms after Playwright created the page.
  const page = {
    id: 'main',
    startedDateTime: iso(0),
    pageTimings: { onContentLoad: 1650, onLoad: 1750, _lcp: 225 },
  };
  return {
    visualProgress: { origin: 'navigation' },
    metrics: { navigationTiming: { domContentLoadedEventStart: 150.2, loadEventStart: 249.9 } },
    har: {
      log: {
        pages: [page],
        entries: [{ pageref: 'main', startedDateTime: iso(1505), time: 2000 }],
      },
    },
  };
}

test('calibrated filmstrip, request positions and runtime diagnostics use the same origin', () => {
  const capture = calibratedCapture();
  const original = structuredClone(capture.har);
  const view = captureMediaHar(capture);
  assert.equal(captureOriginEpoch(capture), epoch + 1500);
  assert.deepEqual(harMediaAxis(view), { offsetMs: 5, durationMs: 2000 });
  // Chart events are measured from request one, which started 5 ms into the clip.
  assert.deepEqual(view.log.pages[0].pageTimings, { onContentLoad: 145, onLoad: 245, _lcp: 220 });
  assert.equal(view.log.entries, capture.har.log.entries);
  assert.deepEqual(capture.har, original);
});

test('skip calibration recovery for other clocks or conflicting evidence', () => {
  const capture = calibratedCapture();
  for (const override of [
    { sample: true },
    { step: {} },
    { importedMedia: {} },
    { visualProgress: { origin: 'recording' } },
    { metrics: null },
  ])
    assert.equal(captureMediaHar({ ...capture, ...override }), capture.har);
  const page = capture.har.log.pages[0];
  page.pageTimings.onLoad += 20;
  assert.equal(captureMediaHar(capture), capture.har);
  page.pageTimings.onLoad -= 20;
  page._mediaStartEpochMs = epoch;
  assert.equal(captureOriginEpoch(capture), epoch);
  delete page._mediaStartEpochMs;
  capture.har.log.entries[0]._stepStartOffsetMs = 325;
  assert.equal(harMediaAxis(captureMediaHar(capture)).offsetMs, 325);
  assert.equal(captureMediaHar(capture), capture.har);
});

test('a short delay before navigation is preserved with and without agent annotations', () => {
  const capture = calibratedCapture();
  const page = capture.har.log.pages[0];
  page.startedDateTime = iso(1400);
  page.pageTimings = { onContentLoad: 250, onLoad: 350 };
  for (const annotated of [false, true]) {
    if (annotated) page._mediaStartEpochMs = epoch + 1400;
    const view = captureMediaHar(capture);
    assert.equal(captureOriginEpoch(capture), epoch + 1400);
    assert.equal(harMediaAxis(view).offsetMs, 105);
    assert.equal(view.log.pages[0].pageTimings.onLoad, 245);
    assert.equal(page.pageTimings.onLoad, 350);
  }
});

test('a trimmed journey uses step time even when the HAR omits per-request offsets', () => {
  const capture = calibratedCapture();
  capture.scenario = { startedAt: iso(0) };
  capture.step = {
    kind: 'navigation',
    startOffsetMs: 1400,
    documentTimeOrigin: epoch + 1500,
    media: { alignment: { videoStartMs: 2200, uncertaintyMs: 42 } },
  };
  capture.metrics.navigationTiming.domContentLoadedEventEnd = 160;
  capture.metrics.navigationTiming.loadEventEnd = 265;
  capture.metrics.largestContentfulPaint = [{ startTime: 225 }];

  const original = structuredClone(capture.har);
  const view = captureMediaHar(capture);
  assert.equal(captureOriginEpoch(capture), epoch + 1400);
  assert.equal(harMediaAxis(view).offsetMs, 105);
  assert.deepEqual(view.log.pages[0].pageTimings, { onContentLoad: 155, onLoad: 260, _lcp: 220 });
  assert.deepEqual(capture.har, original);

  for (const offset of [0, -5, 103]) {
    capture.har.log.entries[0]._stepStartOffsetMs = offset;
    const measured = captureMediaHar(capture);
    assert.equal(harMediaAxis(measured).offsetMs, offset);
    assert.equal(measured.log.pages[0].pageTimings._lcp + offset, 325);
  }
});

test('interaction clips retain request timing without inventing page events', () => {
  const capture = calibratedCapture();
  capture.har.log.pages[0].pageTimings = {};
  capture.step = { kind: 'interaction', startOffsetMs: 1450, media: { alignment: {} } };
  assert.equal(captureMediaHar(capture), capture.har);
  capture.scenario = { startedAt: iso(0) };
  const view = captureMediaHar(capture);
  assert.equal(harMediaAxis(view).offsetMs, 55);
  assert.equal(view.log.pages, capture.har.log.pages);
  delete capture.step.media.alignment;
  assert.equal(captureMediaHar(capture), capture.har);
});
