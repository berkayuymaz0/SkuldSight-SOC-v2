import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (data: Record<string, unknown>) => Promise<unknown>>();
const storageSet = vi.fn();

vi.mock('@/services/storage', () => ({
  getContentSettings: vi.fn(),
  storageSet: (...args: unknown[]) => storageSet(...args),
}));
vi.mock('@/services/rate-limiter', () => ({
  getTotalQueueDepth: vi.fn(() => 0),
  scanQueueDepth: vi.fn(() => 0),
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
