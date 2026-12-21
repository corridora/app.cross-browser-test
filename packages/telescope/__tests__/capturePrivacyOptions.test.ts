import { describe, expect, test } from 'vitest';
import {
  parseTelescopeCaptureOptions,
  TELESCOPE_OPTIONS_VERSION,
} from '../src/managedOptions.js';

describe('capture privacy options', () => {
  test('advertises the trace-report-aware contract version', () => {
    expect(TELESCOPE_OPTIONS_VERSION).toBe(5);
  });

  test('requires an explicit boolean opt-in for each body direction', () => {
    expect(parseTelescopeCaptureOptions({})).toEqual({});
    expect(
      parseTelescopeCaptureOptions({
        captureRequestBodies: false,
        captureResponseBodies: false,
      }),
    ).toEqual({});
    expect(
      parseTelescopeCaptureOptions({
        captureRequestBodies: true,
        captureResponseBodies: false,
      }),
    ).toEqual({ captureRequestBodies: true });
    expect(
      parseTelescopeCaptureOptions({ captureResponseBodies: true }),
    ).toEqual({ captureResponseBodies: true });
    for (const key of ['captureRequestBodies', 'captureResponseBodies']) {
      for (const value of ['false', 'true', 0, 1, {}, []]) {
        expect(() => parseTelescopeCaptureOptions({ [key]: value })).toThrow();
      }
    }
  });

  test('preserves execution header values with a case-insensitive storage exclusion list', () => {
    const headers = {
      Authorization: 'Bearer fixture',
      'X-Test': 'public fixture',
    };
    expect(
      parseTelescopeCaptureOptions({
        headers,
        sensitiveHeaders: [
          'AUTHORIZATION',
          'authorization',
          'Set-Cookie',
          'X-Server-Secret',
        ],
      }),
    ).toEqual({
      headers,
      sensitiveHeaders: ['authorization', 'set-cookie', 'x-server-secret'],
    });
    expect(parseTelescopeCaptureOptions({ sensitiveHeaders: [] })).toEqual({});
    for (const sensitiveHeaders of [
      'Authorization',
      [''],
      ['X-Test\r\nAuthorization'],
      ['X-Test: value'],
      ['x'.repeat(129)],
      Array.from({ length: 51 }, (_, index) => `X-Secret-${index}`),
    ]) {
      expect(() =>
        parseTelescopeCaptureOptions({ sensitiveHeaders }),
      ).toThrow();
    }
  });
});
