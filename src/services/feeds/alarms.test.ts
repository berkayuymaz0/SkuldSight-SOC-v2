// Alarm yenilemesi TTL içindeyse network atlar.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};
const getNewsPayload = vi.fn();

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

  it('skips network when autoRefresh and cache is still fresh', async () => {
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
});
