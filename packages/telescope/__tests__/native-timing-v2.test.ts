import { expect, it } from 'vitest';
import reference from './fixtures/native-inp-reference-v1.json';
import {
  readBrowserTimings,
  validObservationArtifact,
} from '../src/captureObservations.js';
import type { BrowserTimings, BrowserTimingRecord } from '../src/types.js';

const record = (
  id: number,
  type: BrowserTimingRecord['entryType'],
  startTime: number,
  values: Record<string, number> = {},
  duration = 0,
  activation = 0,
): BrowserTimingRecord => ({
  id,
  documentId: 'd1',
  activation,
  entryType: type,
  name: type,
  startTime,
  duration,
  values,
});
const fixture = (
  entries: BrowserTimingRecord[],
  interactionCount: number | null = 1,
): BrowserTimings => ({
  schemaVersion: 2,
  collector: 'performance-observer-v2',
  scope: 'selected-contexts',
  status: 'ready',
  startedAtEpochMs: 10000,
  options: {},
  dropped: 0,
  documents: [
    {
      id: 'd1',
      timeOrigin: 10000,
      initialVisibility: 'visible',
      initialPrerendering: false,
      late: false,
      context: 'main-document',
      contextId: 'f1',
      supported: [
        'event',
        'longtask',
        'paint',
        'soft-navigation',
        'interaction-contentful-paint',
      ],
      enabled: [
        'event',
        'longtask',
        'paint',
        'lifecycle',
        'soft-navigation',
        'interaction-contentful-paint',
      ],
      failed: [],
      interactionCount,
      endTime: 100000,
      dropped: 0,
      browserDropped: 0,
      clockMapping: 'bracketed',
      clockOffsetMs: 0,
      clockUncertaintyMs: 1,
      modules: [],
      observerMs: 0,
      callbacks: 0,
    },
  ],
  entries,
  summaries: [],
});

it('qualifies percentile boundaries, browser-rounded durations, delayed delivery and unavailable native counts', () => {
  for (const { count, expectedNative, expectedRetained } of reference.cases) {
    const entries = Array.from({ length: count }, (_, index) =>
      record(
        index + 1,
        count === 1 ? 'first-input' : 'event',
        index * 10,
        { interactionId: index + 1 },
        (count - index) * 8,
      ),
    ).filter(
      entry => entry.entryType === 'first-input' || entry.duration >= 16,
    );
    if (count > 1)
      entries.push(
        record(count + 1, 'first-input', 0, { interactionId: 1 }, count * 8),
      );
    expect(
      readBrowserTimings(fixture(entries, count))?.summaries[0].observedInpMs,
    ).toBe(expectedNative);
    const unavailable = readBrowserTimings(fixture(entries, null))
      ?.summaries[0];
    expect(unavailable?.observedInpMs).toBe(expectedRetained);
    expect(unavailable?.status).toBe('partial');
    expect(
      readBrowserTimings(fixture([...entries].reverse(), count))?.summaries[0]
        .observedInpMs,
    ).toBe(expectedNative);
  }
  expect(
    readBrowserTimings(
      fixture([record(1, 'event', 100, { interactionId: 1 }, 128)], 1000),
    )?.summaries[0].observedInpMs,
  ).toBeNull();
});
it('uses per-activation count snapshots and never carries initial FCP/blocking into a restore', () => {
  const paint = record(1, 'paint', 50);
  paint.name = 'first-contentful-paint';
  const entries = [
    paint,
    record(2, 'event', 100, { interactionId: 1 }, 128),
    record(3, 'lifecycle', 1000, { interactionCount: 1 }),
    record(
      4,
      'lifecycle',
      1100,
      { persisted: 1, interactionCount: 1, visible: 1 },
      0,
      1,
    ),
    record(5, 'event', 1200, { interactionId: 2 }, 80, 1),
  ];
  entries[2].name = 'pagehide';
  entries[3].name = 'pageshow';
  const data = fixture(entries, 2);
  data.documents[0].endTime = 1500;
  const summaries = readBrowserTimings(data)!.summaries;
  expect(summaries.map(value => value.interactionCount)).toEqual([1, 1]);
  expect(summaries.map(value => value.observedInpMs)).toEqual([128, 80]);
  expect(summaries[1].blockingMs).toBeNull();
  expect(summaries[1].windowStart).toBeNull();
  data.documents[0].initialPrerendering = true;
  expect(readBrowserTimings(data)?.summaries[0].observedInpMs).toBeNull();
  expect(readBrowserTimings(data)?.summaries[1].observedInpMs).toBe(80);
});
it('links paint-before-URL candidates by matching interaction IDs and preserves complete bounded candidate histories', () => {
  const route = record(1, 'soft-navigation', 100, { interactionId: 7 });
  route.navigationId = 'new';
  route.initialPaint = {
    startTime: 100,
    duration: 40,
    interactionId: 7,
    candidate: { startTime: 140, renderTime: 140, size: 100 },
  };
  const before = record(
    2,
    'interaction-contentful-paint',
    100,
    { interactionId: 7 },
    40,
  );
  before.navigationId = 'old';
  before.paint = route.initialPaint;
  const later = record(
    3,
    'interaction-contentful-paint',
    100,
    { interactionId: 7 },
    180,
  );
  later.paint = {
    startTime: 100,
    duration: 180,
    interactionId: 7,
    candidate: { startTime: 280, renderTime: 280, size: 200 },
  };
  const unrelated = record(
    4,
    'interaction-contentful-paint',
    100,
    { interactionId: 8 },
    300,
  );
  unrelated.navigationId = 'new';
  unrelated.paint = {
    startTime: 100,
    duration: 300,
    interactionId: 8,
    candidate: { startTime: 400, size: 999 },
  };
  const end = record(5, 'lifecycle', 500, { interactionCount: 2 });
  end.name = 'hidden';
  const data = readBrowserTimings(
    fixture([route, before, later, unrelated, end], 2),
  )!;
  expect(data.routes?.[0]).toMatchObject({
    interactionId: 7,
    candidateCount: 2,
    largestPaintTime: 280,
    latencyMs: 180,
    boundary: 'hidden',
    status: 'observed',
  });
  expect(data.routes?.[0].sourceIds).not.toContain(4);
  expect(
    readBrowserTimings(fixture([route, before, later], 1))?.routes?.[0].status,
  ).toBe('partial');
  expect(data.entries[0].initialPaint?.candidate?.size).toBe(100);
});
it('retains bounded signed rectangles/source provenance and opaque resource links without private upload extras', () => {
  const entry = record(1, 'layout-shift', 200);
  entry.sources = [
    {
      element: { id: 'e1', tag: 'div' },
      previousRect: { x: -10, y: 0, width: 100, height: 20 },
      currentRect: { x: 0, y: 20, width: 100, height: 20 },
    },
  ];
  entry.provenance = { sources: 'layout-shift-source' };
  const data = fixture([entry]);
  Object.assign(entry, { PRIVATE_UPLOAD: 'must-not-project' });
  const parsed = readBrowserTimings(data)!;
  expect(parsed.entries[0].sources?.[0].previousRect?.x).toBe(-10);
  expect(JSON.stringify(parsed)).not.toContain('PRIVATE_UPLOAD');
  expect(
    readBrowserTimings({
      ...data,
      entries: [{ ...entry, rect: { x: Infinity, y: 0, width: 1, height: 1 } }],
    }),
  ).toBeNull();
  expect(
    validObservationArtifact('browser-timings.json', { schemaVersion: 2 }),
  ).toBe(false);
  expect(
    validObservationArtifact('browser-timings.json', {
      schemaVersion: 3,
      future: true,
    }),
  ).toBe(true);
});
it('does not aggregate worker/frame observations or accept dangling/cyclic profile references', () => {
  const data = fixture([record(1, 'event', 100, { interactionId: 1 }, 128)]);
  data.documents[0].context = 'worker';
  data.documents[0].contextId = 'w1';
  data.documents[0].late = true;
  expect(readBrowserTimings(data)?.summaries).toEqual([]);
  data.documents[0].context = 'child-frame';
  expect(readBrowserTimings(data)?.summaries).toEqual([]);
  data.entries = [
    {
      ...record(1, 'profile', 0),
      profile: {
        sampleInterval: 20,
        samples: [{ ms: 10, stackId: 0 }],
        stacks: [{ parentId: 0, frameId: 0 }],
        frames: [{}],
        resources: [],
        dropped: 0,
      },
    },
  ];
  expect(readBrowserTimings(data)).toBeNull();
});

it('uses a measured visible prerender activation baseline and withholds hidden restores', () => {
  const activation = record(
    1,
    'lifecycle',
    1100,
    { activationStart: 1000, visible: 1, interactionCount: 0 },
    0,
    1,
  );
  activation.name = 'prerender-activation';
  const data = fixture(
    [activation, record(2, 'event', 1200, { interactionId: 1 }, 80, 1)],
    1,
  );
  data.documents[0].initialPrerendering = true;
  data.documents[0].initialVisibility = 'hidden';
  const parsed = readBrowserTimings(data)!;
  expect(parsed.summaries[0].observedInpMs).toBeNull();
  expect(parsed.summaries[1]).toMatchObject({
    activationStart: 1000,
    observedInpMs: 80,
    blockingMs: null,
    interactionCount: 1,
  });
  activation.values.visible = 0;
  expect(readBrowserTimings(data)?.summaries[1].observedInpMs).toBeNull();
});
