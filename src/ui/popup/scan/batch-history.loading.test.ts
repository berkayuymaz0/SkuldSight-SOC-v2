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
  toggleRecentExpanded,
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
  dom.recentShowAll = document.createElement('button');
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

describe('recent list collapse', () => {
  const entries = (n: number) => Array.from({ length: n }, (_, i) => (
    { ioc: `h${i}.example.com`, kind: 'domain', threatLevel: 'clean', ts: Date.now() }));
  const shown = () => Array.from(dom.recentList!.children).filter((el) => !(el as HTMLElement).hidden).length;

  it('shows five rows, expands on request and stays expanded after a reload', async () => {
    send.mockResolvedValue({ entries: entries(8) });
    await loadRecentList({ force: true });
    expect(shown()).toBe(5);
    expect(dom.recentShowAll!.hidden).toBe(false);
    expect(dom.recentShowAll!.textContent).toContain('8');
    toggleRecentExpanded();
    expect(shown()).toBe(8);
    await loadRecentList({ force: true });
    expect(shown()).toBe(8);
    expect(dom.recentShowAll!.getAttribute('aria-expanded')).toBe('true');
  });

  it('hides the button for short, emptied and failed lists', async () => {
    send.mockResolvedValue({ entries: entries(5) });
    await loadRecentList({ force: true });
    expect(dom.recentShowAll!.hidden).toBe(true);
    send.mockResolvedValue({ entries: entries(8) });
    await loadRecentList({ force: true });
    send.mockResolvedValue({ entries: [] });
    await loadRecentList({ force: true });
    expect(dom.recentShowAll!.hidden).toBe(true);
  });

  it('keeps a missing VirusTotal answer visible and moves the rest to the tooltip', async () => {
    send.mockResolvedValue({ entries: [{ ...entries(1)[0], vtUnavailable: true, usom: {} }] });
    await loadRecentList({ force: true });
    expect(dom.recentList!.querySelector('.recent-item-stub')).not.toBeNull();
    expect(dom.recentList!.textContent).not.toContain('DOMAIN');
    expect(dom.recentList!.querySelector('button')!.title).toContain('DOMAIN · VirusTotal, USOM');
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
