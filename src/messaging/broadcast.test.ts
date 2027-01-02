// Ayar yayını: adresi görünmeyen sekmeler de haberdar edilir.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/shared/storage-gateway', () => ({ storageGet: vi.fn(async () => ({ vtUiLang: 'tr' })) }));
import { broadcastContentSettings, broadcastScanCacheCleared } from './broadcast';

const query = vi.fn();
const sendMessage = vi.fn(async (..._args: unknown[]) => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  // Chrome hides `url` for hosts we have no permission for, and a url filter drops those tabs.
  query.mockImplementation(async (filter: { url?: unknown }) =>
    filter.url ? [] : [{ id: 1 }, { id: 2, url: 'chrome-extension://x/options.html' }, { id: 3, url: 'https://urlscan.io/' }]);
  vi.stubGlobal('chrome', { tabs: { query, sendMessage } });
});
afterEach(() => vi.unstubAllGlobals());

it('reaches ordinary pages after a setting changes', async () => {
  broadcastContentSettings({ vtUiLang: { newValue: 'tr' } });
  await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
  expect(sendMessage.mock.calls.map(([id]) => id)).toEqual([1, 3]);
  expect(sendMessage.mock.calls[0]![1]).toEqual({ type: 'CONTENT_SETTINGS_UPDATED', settings: { vtUiLang: 'tr' } });
});

it('stays quiet for unrelated keys and survives tabs without a content script', async () => {
  broadcastContentSettings({ vtRecentHistory: { newValue: [] } });
  expect(query).not.toHaveBeenCalled();
  sendMessage.mockRejectedValue(new Error('Receiving end does not exist.'));
  broadcastScanCacheCleared();
  await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
});
