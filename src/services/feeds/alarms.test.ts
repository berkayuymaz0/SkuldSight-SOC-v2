// Alarm yenilemesi TTL içindeyse network atlar.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};
const getNewsPayload = vi.fn();
const notifyNewNewsItems = vi.fn();

vi.mock('@/services/storage', () => ({
  localStorage: {
    getItem: vi.fn(async (key: string) => (key in store ? store[key] : null)),
    setItem: vi.fn(async (key: string, value: unknown) => {
      store[key] = value;
    }),
  },
}));

vi.mock('./rss', async () => {
  const actual = await vi.importActual<typeof import('./rss')>('./rss');
  return {
    ...actual,
    getNewsPayload: (...args: unknown[]) => getNewsPayload(...args),
    notifyNewNewsItems: (...args: unknown[]) => notifyNewNewsItems(...args),
  };
});

describe('refreshNewsWithOptionalNotification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(store)) {
      delete store[key];
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('skips network when autoRefresh and cache is still within the hourly window', async () => {
    const { NEWS_CACHE_AT_KEY, NEWS_CACHE_KEY } = await import('./rss');
    store[NEWS_CACHE_KEY] = [
      {
        title: 'Cached',
        link: 'https://example.com/1',
        pubDate: '2026-01-01',
        source: 'Test',
      },
    ];
    store[NEWS_CACHE_AT_KEY] = Date.now();

    const { refreshNewsWithOptionalNotification } = await import('./alarms');
    const payload = await refreshNewsWithOptionalNotification(true);

    expect(getNewsPayload).not.toHaveBeenCalled();
    expect(payload.cached).toBe(true);
    expect(payload.items).toHaveLength(1);
  });

  it('throttles news notifications to at most once per hour', async () => {
    const { NEWS_CACHE_AT_KEY, NEWS_CACHE_KEY } = await import('./rss');
    const oldItem = {
      title: 'Old',
      link: 'https://example.com/old',
      pubDate: '2026-01-01',
      source: 'Test',
    };
    const newItem = {
      title: 'New',
      link: 'https://example.com/new',
      pubDate: '2026-01-02',
      source: 'Test',
    };
    store[NEWS_CACHE_KEY] = [oldItem];
    store[NEWS_CACHE_AT_KEY] = Date.now() - 2 * 60 * 60 * 1000;
    getNewsPayload.mockResolvedValue({
      ok: true,
      items: [oldItem, newItem],
      fetchedAt: Date.now(),
      cached: false,
    });

    const {
      refreshNewsWithOptionalNotification,
      NEWS_LAST_NOTIFY_AT_KEY,
    } = await import('./alarms');

    await refreshNewsWithOptionalNotification(true);
    expect(notifyNewNewsItems).toHaveBeenCalledTimes(1);
    expect(store[NEWS_LAST_NOTIFY_AT_KEY]).toEqual(expect.any(Number));

    store[NEWS_CACHE_AT_KEY] = Date.now() - 2 * 60 * 60 * 1000;
    await refreshNewsWithOptionalNotification(true);
    expect(notifyNewNewsItems).toHaveBeenCalledTimes(1);
  });

  it('does not notify when auto refresh finds zero new items', async () => {
    const { NEWS_CACHE_AT_KEY, NEWS_CACHE_KEY } = await import('./rss');
    const item = {
      title: 'Same',
      link: 'https://example.com/same',
      pubDate: '2026-01-01',
      source: 'Test',
    };
    store[NEWS_CACHE_KEY] = [item];
    store[NEWS_CACHE_AT_KEY] = Date.now() - 2 * 60 * 60 * 1000;
    getNewsPayload.mockResolvedValue({
      ok: true,
      items: [item],
      fetchedAt: Date.now(),
      cached: false,
    });

    const { refreshNewsWithOptionalNotification } = await import('./alarms');
    await refreshNewsWithOptionalNotification(true);

    expect(getNewsPayload).toHaveBeenCalledWith(true);
    expect(notifyNewNewsItems).not.toHaveBeenCalled();
  });

  it('force-refreshes when autoRefresh is false', async () => {
    getNewsPayload.mockResolvedValue({
      ok: true,
      items: [],
      fetchedAt: Date.now(),
      cached: false,
    });
    const { refreshNewsWithOptionalNotification } = await import('./alarms');
    await refreshNewsWithOptionalNotification(false);
    expect(getNewsPayload).toHaveBeenCalledWith(true);
  });

  it('schedules automatic news refreshes once per hour', async () => {
    const create = vi.fn();
    vi.stubGlobal('chrome', { alarms: { create, get: vi.fn().mockResolvedValue(undefined) } });

    const {
      ensureNewsAutoRefreshAlarm,
      NEWS_AUTO_REFRESH_ALARM,
      NEWS_AUTO_REFRESH_INTERVAL_MINUTES,
    } = await import('./alarms');
    await ensureNewsAutoRefreshAlarm();

    expect(NEWS_AUTO_REFRESH_INTERVAL_MINUTES).toBe(60);
    expect(create).toHaveBeenCalledWith(NEWS_AUTO_REFRESH_ALARM, {
      periodInMinutes: 60,
    });
  });

  it('preserves the next tick when the service worker wakes with an existing hourly alarm', async () => {
    const create = vi.fn();
    vi.stubGlobal('chrome', { alarms: {
      create, get: vi.fn().mockResolvedValue({ periodInMinutes: 60, scheduledTime: Date.now() + 1000 }),
    } });
    const { ensureNewsAutoRefreshAlarm } = await import('./alarms');
    await ensureNewsAutoRefreshAlarm();
    await ensureNewsAutoRefreshAlarm();
    expect(create).not.toHaveBeenCalled();
  });

  it('updates an old alarm interval to one hour', async () => {
    const create = vi.fn();
    vi.stubGlobal('chrome', { alarms: { create, get: vi.fn().mockResolvedValue({ periodInMinutes: 5 }) } });
    const { ensureNewsAutoRefreshAlarm, NEWS_AUTO_REFRESH_ALARM } = await import('./alarms');
    await ensureNewsAutoRefreshAlarm();
    expect(create).toHaveBeenCalledExactlyOnceWith(NEWS_AUTO_REFRESH_ALARM, { periodInMinutes: 60 });
  });

  it('refreshes on every hourly tick even though fetchedAt is stamped after the tick', async () => {
    vi.useFakeTimers();
    try {
      const { NEWS_CACHE_AT_KEY, NEWS_CACHE_KEY } = await import('./rss');
      const base = { title: 'base', link: 'https://e.com/b', pubDate: '', source: 'S' };
      let n = 0;
      getNewsPayload.mockImplementation(async () => {
        // Gerçek fetch, fetchedAt'i alarm tetiklendikten birkaç ms sonra yazar.
        const fetchedAt = Date.now() + 50;
        const items = [{ title: `t${++n}`, link: `https://e.com/${n}`, pubDate: '', source: 'S' }, base];
        store[NEWS_CACHE_KEY] = items;
        store[NEWS_CACHE_AT_KEY] = fetchedAt;
        return { ok: true, items, fetchedAt, cached: false };
      });
      store[NEWS_CACHE_KEY] = [base];
      store[NEWS_CACHE_AT_KEY] = 1;
      const { refreshNewsWithOptionalNotification } = await import('./alarms');
      const t0 = Date.UTC(2026, 0, 1);
      const ticks: string[] = [];
      for (let tick = 0; tick < 4; tick++) {
        vi.setSystemTime(t0 + tick * 60 * 60 * 1000);
        ticks.push((await refreshNewsWithOptionalNotification(true)).cached ? 'skip' : 'fetch');
      }
      expect(ticks).toEqual(['fetch', 'fetch', 'fetch', 'fetch']);
      expect(notifyNewNewsItems).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
