/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), render: vi.fn() }));
vi.mock('@/ui/popup/helpers', () => ({
  isScanBusy: () => false, sendToBackground: mocks.send, hideError: vi.fn(),
  setLoading: vi.fn(), appendFragment: vi.fn(), clearElement: vi.fn(), showCopyToast: vi.fn() }));
vi.mock('@/ui/popup/result', () => ({ renderResult: mocks.render, leaveBatchLineDetail: vi.fn(), stopQueuePoll: vi.fn(),
  threatLabelFromLevel: (value: string) => value }));

import { popupState } from '@/ui/popup/state';

import { openRecentEntry } from './batch-history';
import { ageSince, refreshRelativeTimes, setRelativeTime } from './recent-time';

const DAY = 86_400_000;

beforeEach(() => {
  vi.clearAllMocks();
  popupState.singleScanPort = null;
  popupState.batchPort = null;
  popupState.lastResultPayload = null;
  popupState.activeTab = 'scan';
});

it('shows a saved IP at once and asks no provider, even without AbuseIPDB data', () => {
  openRecentEntry({ ioc: '8.8.4.4', kind: 'ip', threatLevel: 'clean', stats: { harmless: 60 } });
  expect(mocks.render).toHaveBeenCalledOnce();
  expect(mocks.send).not.toHaveBeenCalled();
});

it('counts the report age from today, not from the day the row was saved', () => {
  const ts = Date.now() - 20 * DAY - 1000;
  openRecentEntry({ ioc: 'a.example', kind: 'domain', ts, analysisFreshness: { days: 0, stale: false } });
  expect(mocks.render).toHaveBeenCalledWith(
    expect.objectContaining({ savedAt: ts, analysisFreshness: { days: 20, stale: false } }),
  );
});

it('turns an ageing report stale and leaves an unknown age alone', () => {
  const now = 200 * DAY;
  expect(ageSince({ days: 80, stale: false }, now - 11 * DAY, now)).toEqual({ days: 91, stale: true });
  expect(ageSince(undefined, now, now)).toBeUndefined();
  expect(ageSince({ days: 3, stale: false }, undefined, now)).toEqual({ days: 3, stale: false });
});

it('keeps relative times moving while the list stays on screen', () => {
  vi.useFakeTimers();
  try {
    const el = document.createElement('span');
    document.body.appendChild(el);
    setRelativeTime(el, Date.now());
    const first = el.textContent;
    vi.advanceTimersByTime(5 * 60_000);
    refreshRelativeTimes();
    expect(el.textContent).not.toBe(first);
    expect(el.textContent).toContain('5');
  } finally {
    vi.useRealTimers();
  }
});
