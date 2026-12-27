import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearProviderDegraded,
  clearProviderHealthForTests,
  getProviderDegradeReason,
  isProviderDegraded,
  markProviderDegraded,
  markProviderDegradedFromHttpStatus,
  recordProviderFailure,
  recordProviderResponse,
} from './provider-health';

describe('provider-health', () => {
  beforeEach(() => {
    clearProviderHealthForTests();
    vi.useFakeTimers();
  });

  afterEach(() => {
    clearProviderHealthForTests();
    vi.useRealTimers();
  });

  it('marks and expires after TTL', () => {
    markProviderDegraded('vt', 'timeout', 60_000);
    expect(isProviderDegraded('vt')).toBe(true);
    expect(getProviderDegradeReason('vt')).toBe('timeout');
    vi.advanceTimersByTime(60_001);
    expect(isProviderDegraded('vt')).toBe(false);
    expect(getProviderDegradeReason('vt')).toBeUndefined();
  });

  it('marks 429 and 5xx with distinct reasons', () => {
    markProviderDegradedFromHttpStatus('abuse', 429, 30);
    expect(isProviderDegraded('abuse')).toBe(true);
    expect(getProviderDegradeReason('abuse')).toBe('http-429');
    clearProviderHealthForTests();
    for (let i = 0; i < 3; i++) markProviderDegradedFromHttpStatus('usom', 503);
    expect(getProviderDegradeReason('usom')).toBe('http-5xx');
  });

  it('ignores non-degrade HTTP statuses', () => {
    markProviderDegradedFromHttpStatus('vt', 404);
    expect(isProviderDegraded('vt')).toBe(false);
  });

  it('skips a source only after three failures in a row, whatever their kind', () => {
    recordProviderFailure('vt', 'timeout');
    recordProviderFailure('vt', 'network');
    expect(isProviderDegraded('vt')).toBe(false);
    recordProviderFailure('vt', 'timeout');
    expect(getProviderDegradeReason('vt')).toBe('timeout');
  });

  it('an answer resets the streak, and so does a long quiet time', () => {
    recordProviderFailure('abuse', 'timeout');
    recordProviderFailure('abuse', 'timeout');
    recordProviderResponse('abuse');
    recordProviderFailure('abuse', 'timeout');
    recordProviderFailure('abuse', 'timeout');
    vi.advanceTimersByTime(11 * 60_000);
    recordProviderFailure('abuse', 'timeout');
    expect(isProviderDegraded('abuse')).toBe(false);
  });

  it('tries again after 30 s and skips longer while the source keeps failing', () => {
    for (let i = 0; i < 3; i++) recordProviderFailure('otx', 'network');
    for (const [ttl, next] of [[30_000, 60_000], [60_000, 120_000], [120_000, 120_000]] as const) {
      recordProviderFailure('otx', 'network'); // still in flight when the skip began: changes nothing
      vi.advanceTimersByTime(ttl - 1);
      expect(isProviderDegraded('otx')).toBe(true);
      vi.advanceTimersByTime(2);
      expect(isProviderDegraded('otx')).toBe(false);
      recordProviderFailure('otx', 'network');
      expect(isProviderDegraded('otx'), `skipped again for ${next}`).toBe(true);
    }
  });

  it('clearProviderDegraded removes one id for user retry', () => {
    markProviderDegraded('abuse', 'timeout');
    markProviderDegraded('usom', 'http-5xx');
    clearProviderDegraded('abuse');
    expect(isProviderDegraded('abuse')).toBe(false);
    expect(isProviderDegraded('usom')).toBe(true);
  });
});
