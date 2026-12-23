import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearProviderDegraded,
  clearProviderHealthForTests,
  getProviderDegradeReason,
  isProviderDegraded,
  markProviderDegraded,
  markProviderDegradedFromHttpStatus,
  recordProviderResponse,
  recordProviderTimeout,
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
    markProviderDegradedFromHttpStatus('usom', 503);
    expect(getProviderDegradeReason('usom')).toBe('http-5xx');
  });

  it('ignores non-degrade HTTP statuses', () => {
    markProviderDegradedFromHttpStatus('vt', 404);
    expect(isProviderDegraded('vt')).toBe(false);
  });

  it('degrades on consecutive upstream timeouts only', () => {
    recordProviderTimeout('vt');
    expect(isProviderDegraded('vt')).toBe(false);
    recordProviderTimeout('vt');
    expect(isProviderDegraded('vt')).toBe(true);
    expect(getProviderDegradeReason('vt')).toBe('timeout');
  });

  it('a completed response resets the timeout streak', () => {
    recordProviderTimeout('abuse');
    recordProviderResponse('abuse');
    recordProviderTimeout('abuse');
    expect(isProviderDegraded('abuse')).toBe(false);
  });

  it('clearProviderDegraded removes one id for user retry', () => {
    markProviderDegraded('abuse', 'timeout');
    markProviderDegraded('usom', 'http-5xx');
    clearProviderDegraded('abuse');
    expect(isProviderDegraded('abuse')).toBe(false);
    expect(isProviderDegraded('usom')).toBe(true);
  });
});
