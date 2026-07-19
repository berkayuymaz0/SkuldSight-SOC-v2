import { afterEach, describe, expect, it } from 'vitest';

import {
  enqueueBatchScan,
  enqueueScan,
  queueDepth,
  resetScanQueueForTests,
} from '@/services/rate-limiter/scan-queue';

describe('scan-queue', () => {
  afterEach(() => {
    resetScanQueueForTests();
  });

  it('runs enqueued tasks and returns their results', async () => {
    const result = await enqueueScan(async () => 'scan-ok');
    expect(result).toBe('scan-ok');
  });

  it('processes single-scan tasks sequentially', async () => {
    const order: number[] = [];
    const firstGate = createGate();
    const first = enqueueScan(async () => {
      order.push(1);
      await firstGate.promise;
      return 1;
    });
    const second = enqueueScan(async () => {
      order.push(2);
      return 2;
    });
    expect(queueDepth()).toBeGreaterThan(0);
    firstGate.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual([1, 2]);
    expect(queueDepth()).toBe(0);
  });

  it('allows two batch tasks to run concurrently', async () => {
    const started: number[] = [];
    const gate = createGate();
    const a = enqueueBatchScan(async () => {
      started.push(1);
      await gate.promise;
      return 1;
    });
    const b = enqueueBatchScan(async () => {
      started.push(2);
      await gate.promise;
      return 2;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(started.sort()).toEqual([1, 2]);
    gate.resolve();
    await Promise.all([a, b]);
  });

  it('skips pending work when aborted before start', async () => {
    const firstGate = createGate();
    const order: number[] = [];
    const first = enqueueScan(async () => {
      order.push(1);
      await firstGate.promise;
      return 1;
    });
    const controller = new AbortController();
    const second = enqueueScan(async () => {
      order.push(2);
      return 2;
    }, { signal: controller.signal });
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    firstGate.resolve();
    await first;
    expect(order).toEqual([1]);
  });

  it('resetScanQueueForTests is safe on idle queue', () => {
    resetScanQueueForTests();
    expect(queueDepth()).toBe(0);
  });
});

function createGate(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
