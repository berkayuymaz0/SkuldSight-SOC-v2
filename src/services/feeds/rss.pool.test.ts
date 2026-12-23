// settleWithConcurrency: sıra korunur, eşzamanlılık sınırlı, yavaş iş diğerlerini bekletmez.

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/storage', () => ({ storageSet: vi.fn(), localStorage: { getItem: vi.fn(), setItem: vi.fn() } }));
vi.mock('@/services/notifications', () => ({ APP_NAME: 'Test', showNotification: vi.fn() }));

import { settleWithConcurrency } from './rss';

describe('settleWithConcurrency', () => {
  it('keeps input order, reports rejections and never exceeds the limit', async () => {
    let active = 0;
    let peak = 0;
    const results = await settleWithConcurrency([30, 5, 20, 1, 10], 2, async (ms) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, ms));
      active--;
      if (ms === 20) throw new Error('boom');
      return ms;
    });
    expect(peak).toBe(2);
    expect(results.map(r => (r.status === 'fulfilled' ? r.value : 'x'))).toEqual([30, 5, 'x', 1, 10]);
  });

  it('starts the next source as soon as a slot frees up (no wave barrier)', async () => {
    vi.useFakeTimers();
    try {
      const started: number[] = [];
      const done = settleWithConcurrency([0, 1, 2, 3], 3, async (i) => {
        started.push(i);
        await new Promise(r => setTimeout(r, i === 0 ? 12_000 : 100));
        return i;
      });
      await vi.advanceTimersByTimeAsync(150);
      // Dalga modelinde 3 numaralı kaynak 12 sn'lik 0'ı beklerdi.
      expect(started).toEqual([0, 1, 2, 3]);
      await vi.advanceTimersByTimeAsync(12_000);
      expect((await done).length).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles empty input', async () => {
    expect(await settleWithConcurrency([], 3, async () => 1)).toEqual([]);
  });
});
