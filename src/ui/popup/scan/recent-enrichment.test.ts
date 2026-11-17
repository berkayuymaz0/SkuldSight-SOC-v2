/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn(), render: vi.fn() }));
vi.mock('@/ui/popup/helpers', () => ({ sendToBackground: mocks.send, hideError: vi.fn(),
  setLoading: vi.fn(), appendFragment: vi.fn(), clearElement: vi.fn(), showCopyToast: vi.fn() }));
vi.mock('@/ui/popup/result', () => ({ renderResult: mocks.render, stopQueuePoll: vi.fn(),
  threatLabelFromLevel: (value: string) => value }));

import { openRecentEntry } from './batch-history';
import { cancelInFlightScans } from './scan-lifecycle';
import { popupState } from '@/ui/popup/state';

const entry = { ioc: '8.8.8.8', kind: 'ip', presentation: { ioc: '8.8.8.8', iocKind: 'ip', ok: true,
  aggregateThreat: 'clean', cards: [{ id: 'vt', status: 'ok', signals: { threatLevel: 'clean' }, detail: null }] } };
const response = { ok: true, integrationId: 'abuse', status: 'ok',
  data: { signals: { threatLevel: 'malicious', score: 90 }, detail: { abuseipdb: { ok: true, score: 90 } } } };

beforeEach(() => {
  vi.clearAllMocks(); popupState.singleScanPort = null; popupState.batchPort = null;
  popupState.lastResultPayload = null; popupState.activeTab = 'scan';
});

describe('recent history enrichment ownership', () => {
  it('does not reopen a dismissed result after its enrichment resolves', async () => {
    let resolve!: (value: unknown) => void;
    mocks.send.mockImplementation(() => new Promise(done => { resolve = done; }));
    const opening = openRecentEntry(entry);
    expect(mocks.send).toHaveBeenCalledOnce();
    cancelInFlightScans();
    resolve(response); await opening;
    expect(mocks.render).not.toHaveBeenCalled();
  });
  it('does not replace a newer scan result with an old history lookup', async () => {
    let resolve!: (value: unknown) => void;
    mocks.send.mockImplementation(() => new Promise(done => { resolve = done; }));
    const opening = openRecentEntry(entry);
    popupState.scanSessionId++;
    popupState.lastResultPayload = { ok: true, ioc: 'example.com', iocKind: 'domain' };
    resolve(response); await opening;
    expect(mocks.render).not.toHaveBeenCalled();
    expect(popupState.lastResultPayload.ioc).toBe('example.com');
  });
  it('renders enriched history when the owning view is still current', async () => {
    mocks.send.mockResolvedValue(response);
    await openRecentEntry(entry);
    expect(mocks.render).toHaveBeenCalledWith(expect.objectContaining({ threatLevel: 'malicious' }));
  });
});
