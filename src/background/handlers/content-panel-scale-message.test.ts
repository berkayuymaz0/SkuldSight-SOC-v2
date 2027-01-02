import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (data: Record<string, unknown>, sender?: { url?: string }) => Promise<unknown>>();
const storageSet = vi.fn();
const getContentSettings = vi.fn();

vi.mock('@/services/storage', () => ({
  getContentSettings: () => getContentSettings(),
  storageSet: (...args: unknown[]) => storageSet(...args),
}));
vi.mock('@/services/rate-limiter', () => ({
  waitingScanCount: vi.fn(() => 0),
}));
vi.mock('./feed-message-handlers', () => ({ registerFeedMessageHandlers: vi.fn() }));
vi.mock('./history-message-handlers', () => ({ registerHistoryMessageHandlers: vi.fn() }));
vi.mock('./scan-message-handlers', () => ({ registerScanMessageHandlers: vi.fn() }));
vi.mock('./message-handler-registry', () => ({
  registerMessageHandler: (name: string, handler: (data: Record<string, unknown>) => Promise<unknown>) => {
    handlers.set(name, handler);
  },
}));

import { registerMessageHandlers } from './messages';
import { CONTENT_PANEL_SCALE_KEY } from '@/shared/storage-keys';

describe('SET_CONTENT_PANEL_SCALE handler', () => {
  beforeEach(() => {
    handlers.clear();
    storageSet.mockReset();
    storageSet.mockResolvedValue(undefined);
    registerMessageHandlers();
  });

  it('persists the validated content scorecard scale', async () => {
    await expect(handlers.get('SET_CONTENT_PANEL_SCALE')!({ scale: 1.45 })).resolves.toEqual({
      ok: true,
    });
    expect(storageSet).toHaveBeenCalledWith({ [CONTENT_PANEL_SCALE_KEY]: 1.45 });
  });
});

describe('EXCLUDE_THIS_SITE handler', () => {
  beforeEach(() => {
    handlers.clear();
    storageSet.mockReset();
    storageSet.mockResolvedValue(undefined);
    registerMessageHandlers();
  });
  const ask = (url: string) => handlers.get('EXCLUDE_THIS_SITE')!({ host: 'other.example' }, { url });

  it('lists the sending page, never a host from the message', async () => {
    getContentSettings.mockResolvedValue({ vtDomainBadgeBlacklist: 'mail.example' });
    await expect(ask('https://wiki.example/a')).resolves.toEqual({ ok: true });
    expect(storageSet).toHaveBeenCalledWith({ vtDomainBadgeBlacklist: 'mail.example\nwiki.example' });
  });

  it('leaves an allowlist and an address without a host alone', async () => {
    getContentSettings.mockResolvedValue({ vtContentIocListMode: 'whitelist' });
    await expect(ask('https://wiki.example/')).resolves.toEqual({ ok: false });
    getContentSettings.mockResolvedValue({});
    await expect(ask('about:blank')).resolves.toEqual({ ok: false });
    expect(storageSet).not.toHaveBeenCalled();
  });
});
