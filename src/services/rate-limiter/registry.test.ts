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

  it('moves waiting jobs to the rebuilt queue and keeps the old spacing', async () => {
    applyRateLimitConfig({ vt: { enabled: true, intervalMs: 5_000, intervalCap: 1 } });
    const starts: Array<[string, number]> = [];
    const t0 = Date.now();
    const job = (name: string) => throttle('vt', async () => {
      starts.push([name, Date.now() - t0]);
      return name;
    });
    const first = job('first');
    const waiting = job('waiting');
    await vi.advanceTimersByTimeAsync(100);

    // Settings change while `waiting` is queued: it must not fail, and the new
    // queue must not start before the last request's window (4 s) has passed.
    applyRateLimitConfig({ vt: { enabled: true, intervalMs: 4_000, intervalCap: 1 } });
    const late = job('late');
    await vi.advanceTimersByTimeAsync(20_000);

    await expect(Promise.all([first, waiting, late])).resolves.toEqual(['first', 'waiting', 'late']);
    expect(starts).toEqual([['first', 0], ['waiting', 4_000], ['late', 8_000]]);
  });

  it('runs waiting jobs directly when throttling is disabled', async () => {
    applyRateLimitConfig({ vt: { enabled: true, intervalMs: 1_000, intervalCap: 1 } });
    await throttle('vt', async () => 'first');
    const fn = vi.fn(async () => 'ran');
    const waiting = [throttle('vt', fn), throttle('vt', fn)];
    applyRateLimitConfig({ vt: { enabled: false, intervalMs: 1_000, intervalCap: 1 } });
    await expect(Promise.all(waiting)).resolves.toEqual(['ran', 'ran']);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('waits for an in-progress storage config load before queueing', async () => {
    const { storageGet } = await import('@/services/storage');
    let resolveLoad!: (value: Record<string, unknown>) => void;
    vi.mocked(storageGet).mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve; }));
    const { applyStorageConfig } = await import('./registry');
    const load = applyStorageConfig();
    const fn = vi.fn(async () => 'ok');
    const pending = throttle('vt', fn);
    await vi.advanceTimersByTimeAsync(0);
    expect(fn).not.toHaveBeenCalled();
    resolveLoad({ integrationRateLimits: { vt: { enabled: false, intervalMs: 1_000, intervalCap: 1 } } });
    await load;
    await expect(pending).resolves.toBe('ok');
  });

  it('keeps external cancellation working for a queued job', async () => {
    applyRateLimitConfig({ vt: { enabled: true, intervalMs: 1_000, intervalCap: 1 } });
    await throttle('vt', async () => 'first');
    const controller = new AbortController();
    const fn = vi.fn(async () => 'cancelled');
    const waiting = throttle('vt', fn, { signal: controller.signal });
    const reason = Object.assign(new Error('Cancelled by caller'), { name: 'AbortError' });
    const rejected = expect(waiting).rejects.toBe(reason);
    controller.abort(reason);
    await rejected;
    expect(fn).not.toHaveBeenCalled();
    expect(queueDepth('vt')).toBe(0);
  });

  it('retains queued work when only another provider configuration changes', async () => {
    const vt = { enabled: true, intervalMs: 1_000, intervalCap: 1 };
    applyRateLimitConfig({ vt });
    await throttle('vt', async () => 'first');
    const fn = vi.fn(async () => 'second');
    const waiting = throttle('vt', fn);
    applyRateLimitConfig({ vt, abuse: { enabled: true, intervalMs: 2_000, intervalCap: 1 } });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(waiting).resolves.toBe('second');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('runs higher-priority waiters before lower-priority ones', async () => {
    applyRateLimitConfig({
      abuse: { enabled: true, intervalMs: 1_000, intervalCap: 1 },
    });

    let release!: (value: string) => void;
    const blocker = throttle(
      'abuse',
      () => new Promise<string>((resolve) => {
        release = resolve;
      }),
    );
    await Promise.resolve();

    const order: string[] = [];
    const low = throttle(
      'abuse',
      async () => {
        order.push('low');
        return 'low';
      },
      { priority: 0 },
    );
    const high = throttle(
      'abuse',
      async () => {
        order.push('high');
        return 'high';
      },
      { priority: 10 },
    );

    release('go');
    await blocker;
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.runOnlyPendingTimersAsync();
    await Promise.all([low, high]);
    expect(order).toEqual(['high', 'low']);
  });
});
