// Geçmiş temizleme: genel temizlik sabitlenen son sonucu (IOC) da siler.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
const clearLog = vi.fn(async (_keep?: (e: { source: string }) => boolean) => {});

vi.mock('@/services/analytics', () => ({
  appendBatchHistoryAndRecent: vi.fn(),
  enqueueLocalDataWrite: (fn: () => Promise<void>) => fn(),
}));
vi.mock('@/services/scan-events', () => ({
  clearScanEventLogInChain: (keep?: (e: { source: string }) => boolean) => clearLog(keep),
}));
vi.mock('@/services/storage', () => ({
  BATCH_HISTORY_KEY: 'vtBatchHistory',
  RECENT_HISTORY_KEY: 'vtRecentHistory',
  storageGet: async (keys: string[]) => Object.fromEntries(keys.filter((k) => store.has(k)).map((k) => [k, store.get(k)])),
  storageSet: async (values: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(values)) store.set(k, v);
  },
  storageRemove: async (keys: string | string[]) => {
    for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
  },
}));

import { registerHistoryMessageHandlers } from './history-message-handlers';
import { STORAGE_KEYS } from '@/shared/storage-keys';

type Handler = (data: unknown) => Promise<unknown>;
const handlers = new Map<string, Handler>();
registerHistoryMessageHandlers(((type: string, fn: Handler) => handlers.set(type, fn)) as never);

describe('CLEAR_HISTORY_SECTION', () => {
  beforeEach(() => {
    store.clear();
    clearLog.mockClear();
    store.set('vtRecentHistory', [{ ioc: 'evil.example', ts: 1 }, { type: 'batch-summary', id: 'b1', ts: 2 }]);
    store.set('vtBatchHistory', [{ id: 'b1' }]);
    store.set(STORAGE_KEYS.analytics, { totalScans: 9 });
    store.set(STORAGE_KEYS.contextScanResult, { ioc: 'evil.example', ts: 1, payload: { ok: true } });
  });

  it('general: clears recent, the pinned last result and the whole event log', async () => {
    await handlers.get('CLEAR_HISTORY_SECTION')!({ section: 'general' });
    expect(store.get('vtRecentHistory')).toEqual([]);
    expect(store.has(STORAGE_KEYS.contextScanResult)).toBe(false);
    expect(store.has(STORAGE_KEYS.analytics)).toBe(false);
    expect(store.get('vtBatchHistory')).toEqual([{ id: 'b1' }]);
    expect(clearLog).toHaveBeenCalledWith(undefined);
  });

  it('batch: keeps single-scan history and the pinned result, drops batch rows and batch events', async () => {
    await handlers.get('CLEAR_HISTORY_SECTION')!({ section: 'batch' });
    expect(store.get('vtRecentHistory')).toEqual([{ ioc: 'evil.example', ts: 1 }]);
    expect(store.get('vtBatchHistory')).toEqual([]);
    expect(store.has(STORAGE_KEYS.contextScanResult)).toBe(true);
    expect(store.has(STORAGE_KEYS.analytics)).toBe(true);
    const keep = clearLog.mock.calls[0]![0]!;
    expect(keep({ source: 'batch' })).toBe(false);
    expect(keep({ source: 'popup' })).toBe(true);
  });
});
