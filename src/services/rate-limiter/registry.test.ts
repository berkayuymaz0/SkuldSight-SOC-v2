// Rate limiter registry davranışını doğrulayan Vitest birim testleri.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/storage', () => ({
  storageGet: vi.fn(),
}));

vi.mock('@/background/notifications', () => ({
  maybeNotifyIntegrationQueued: vi.fn(),
}));

import {
  applyRateLimitConfig,
  getTotalQueueDepth,
  queueDepth,
  resetRateLimiterForTests,
  throttle,
} from './registry';

describe('rate-limiter registry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetRateLimiterForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('passes through immediately when throttling is disabled', async () => {
    applyRateLimitConfig({
      vt: { enabled: false, intervalMs: 16_000, intervalCap: 1 },
      abuse: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
    });

    const fn = vi.fn(async () => 'ok');
    const result = await throttle('vt', fn);

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(queueDepth('vt')).toBe(0);
    expect(getTotalQueueDepth()).toBe(0);
  });

  it('throttles vt calls to one per intervalMs', async () => {
    applyRateLimitConfig({
      vt: { enabled: true, intervalMs: 16_000, intervalCap: 1 },
      abuse: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
    });

    const order: number[] = [];
    const first = vi.fn(async () => {
      order.push(1);
      return 1;
    });
    const second = vi.fn(async () => {
      order.push(2);
      return 2;
    });

    const firstPromise = throttle('vt', first);
    await vi.runOnlyPendingTimersAsync();
    await firstPromise;

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    const secondPromise = throttle('vt', second);
    expect(queueDepth('vt')).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(16_000);
    await vi.runOnlyPendingTimersAsync();
    await secondPromise;

    expect(second).toHaveBeenCalledTimes(1);
    expect(order).toEqual([1, 2]);
    expect(queueDepth('vt')).toBe(0);
  });

  it('uses strict sliding window for vt to prevent boundary bursts', async () => {
    vi.setSystemTime(new Date(0));

    applyRateLimitConfig({
      vt: { enabled: true, intervalMs: 1_000, intervalCap: 1 },
      abuse: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
    });

    const order: string[] = [];
    const first = throttle('vt', async () => {
      order.push('first');
    });
    await vi.runOnlyPendingTimersAsync();
    await first;
    expect(order).toEqual(['first']);

    const second = throttle('vt', async () => {
      order.push('second');
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(order).toEqual(['first']);

    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    await second;
    expect(order).toEqual(['first', 'second']);
  });

  it('reports queue depth across integrations', async () => {
    applyRateLimitConfig({
      vt: { enabled: true, intervalMs: 10_000, intervalCap: 1 },
      abuse: { enabled: true, intervalMs: 10_000, intervalCap: 1 },
    });

    let releaseVt!: () => void;
    const vtGate = new Promise<void>((resolve) => {
      releaseVt = resolve;
    });
    let releaseAbuse!: () => void;
    const abuseGate = new Promise<void>((resolve) => {
      releaseAbuse = resolve;
    });

    const vtPromise = throttle('vt', async () => {
      await vtGate;
      return 'vt';
    });
    const abusePromise = throttle('abuse', async () => {
      await abuseGate;
      return 'abuse';
    });

    await vi.runOnlyPendingTimersAsync();

    const vtQueued = throttle('vt', async () => 'vt-2');
    const abuseQueued = throttle('abuse', async () => 'abuse-2');

    await vi.runOnlyPendingTimersAsync();

    expect(queueDepth('vt')).toBeGreaterThanOrEqual(1);
    expect(queueDepth('abuse')).toBeGreaterThanOrEqual(1);
    expect(getTotalQueueDepth()).toBe(queueDepth('vt') + queueDepth('abuse'));

    releaseVt();
    releaseAbuse();
    await vtPromise;
    await abusePromise;
    await vtQueued;
    await abuseQueued;
    await vi.runOnlyPendingTimersAsync();
  });
});
