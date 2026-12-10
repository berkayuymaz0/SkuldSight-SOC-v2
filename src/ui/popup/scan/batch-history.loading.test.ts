/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dom } from '@/ui/popup/state';
const send = vi.hoisted(() => vi.fn());
vi.mock('@/ui/popup/helpers', async original => ({
  ...await original<typeof import('@/ui/popup/helpers')>(), sendToBackground: send,
}));
import {
  loadRecentList,
  loadBatchHistoryList,
  resetHistoryLoadCoalesceForTests,
} from './batch-history';

function deferred() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
beforeEach(() => {
  send.mockReset();
  resetHistoryLoadCoalesceForTests();
  dom.recentList = document.createElement('ul');
  dom.recentEmpty = document.createElement('div');
  dom.batchHistoryList = document.createElement('ul');
  dom.batchHistoryEmpty = document.createElement('div');
});
describe('history load coalesce', () => {
  it('skips a second recent load within the coalesce window unless forced', async () => {
    send.mockResolvedValue({
      entries: [{ ioc: 'a.example.com', kind: 'domain', threatLevel: 'clean', ts: Date.now() }],
    });
    await loadRecentList({ force: true });
    expect(send).toHaveBeenCalledTimes(1);
    await loadRecentList();
    expect(send).toHaveBeenCalledTimes(1);
    await loadRecentList({ force: true });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('history load ownership', () => {
  it.each(['resolve', 'reject'] as const)('ignores an outdated recent %s after a newer response', async action => {
    const old = deferred();
    send.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ entries: [
      { ioc: 'new.example.com', kind: 'domain', threatLevel: 'clean', ts: Date.now() },
    ] });
    const loading = loadRecentList();
    await loadRecentList();
    if (action === 'resolve') old.resolve({ entries: [] });
    else old.reject(new Error('old request failed'));
    await loading;
    expect(dom.recentList?.textContent).toContain('new.example.com');
    expect(dom.recentEmpty?.hidden).toBe(true);
  });
  it.each(['resolve', 'reject'] as const)('ignores an outdated batch %s after a newer empty response', async action => {
    const old = deferred();
    send.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ entries: [] });
    const loading = loadBatchHistoryList();
    await loadBatchHistoryList();
    const text = dom.batchHistoryEmpty?.textContent;
    if (action === 'resolve') old.resolve({ entries: undefined });
    else old.reject(new Error('old request failed'));
    await loading;
    expect(dom.batchHistoryEmpty?.textContent).toBe(text);
    expect(dom.batchHistoryEmpty?.classList.contains('is-error')).toBe(false);
  });
});
