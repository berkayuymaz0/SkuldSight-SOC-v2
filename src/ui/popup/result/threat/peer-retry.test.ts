/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendToBackground = vi.fn();
const renderResult = vi.fn();
let selectedPeerId: string | null = 'abuse';

vi.mock('@/ui/popup/helpers', () => ({
  sendToBackground: (...args: unknown[]) => sendToBackground(...args),
  clearElement: (el: HTMLElement | null) => {
    if (el) el.replaceChildren();
  },
}));

vi.mock('../render-card', () => ({
  renderResult: (...args: unknown[]) => renderResult(...args),
}));

vi.mock('./peer-shell', () => ({
  getSelectedPeerId: () => selectedPeerId,
  getMountedPeerIds: () => ['abuse', 'usom'],
}));

vi.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

import { popupState } from '@/ui/popup/state';
import {
  canRetryPeer,
  ensurePeerRetryButton,
  resetPeerRetryForTests,
  retryPeerLookup,
  syncPeerRetryButtons,
} from './peer-retry';

function mountDetailActions(): { actions: HTMLElement; retryHost: HTMLElement } {
  const actions = document.createElement('div');
  actions.id = 'result-peer-detail-actions';
  const retryHost = document.createElement('div');
  retryHost.id = 'result-peer-detail-retry';
  retryHost.className = 'result-peer-detail-retry';
  actions.appendChild(retryHost);
  document.body.appendChild(actions);
  return { actions, retryHost };
}

describe('peer-retry', () => {
  beforeEach(() => {
    resetPeerRetryForTests();
    sendToBackground.mockReset();
    renderResult.mockReset();
    selectedPeerId = 'abuse';
    document.body.replaceChildren();
    popupState.lastResultPayload = {
      ok: true,
      ioc: '1.2.3.4',
      iocKind: 'ip',
      peerSlots: {
        abuse: { status: 'error', errorKey: 'errorPeerTimeout' },
        usom: { status: 'ok', detail: { listed: false } },
      },
      presentation: {
        ioc: '1.2.3.4',
        iocKind: 'ip',
        ok: true,
        cards: [
          { id: 'abuse', status: 'error', detail: null, errorKey: 'errorPeerTimeout' },
          { id: 'usom', status: 'ok', detail: { listed: false } },
        ],
      },
    };
    popupState.scanSessionId = 1;
  });

  it('canRetryPeer only for error slots with ioc', () => {
    expect(canRetryPeer(popupState.lastResultPayload, 'abuse')).toBe(true);
    expect(canRetryPeer(popupState.lastResultPayload, 'usom')).toBe(false);
    expect(canRetryPeer({ ioc: '', iocKind: 'ip', peerSlots: { abuse: { status: 'error' } } }, 'abuse')).toBe(
      false,
    );
  });

  it('retryPeerLookup stamps pending, applies ok, and re-renders', async () => {
    sendToBackground.mockResolvedValue({
      ok: true,
      integrationId: 'abuse',
      status: 'ok',
      data: {
        detail: { abuseipdb: { ok: true, score: 12 } },
        signals: { score: 12, threatLevel: 'clean' },
      },
    });

    await retryPeerLookup('abuse');

    expect(sendToBackground).toHaveBeenCalledWith('RUN_INTEGRATION_LOOKUP', {
      integrationId: 'abuse',
      ioc: '1.2.3.4',
      iocKind: 'ip',
    });
    expect(renderResult).toHaveBeenCalled();
    expect(popupState.lastResultPayload?.peerSlots?.abuse?.status).toBe('ok');
  });

  it('ignores apply when scan session drifts', async () => {
    sendToBackground.mockImplementation(async () => {
      popupState.scanSessionId = 99;
      return {
        ok: true,
        integrationId: 'abuse',
        status: 'ok',
        data: { detail: { abuseipdb: { ok: true, score: 1 } }, signals: { score: 1 } },
      };
    });

    await retryPeerLookup('abuse');
    expect(popupState.lastResultPayload?.peerSlots?.abuse?.status).toBe('pending');
  });

  it('syncPeerRetryButtons mounts button in detail-actions for selected error peer', () => {
    const { retryHost } = mountDetailActions();

    syncPeerRetryButtons(popupState.lastResultPayload!);
    expect(retryHost.querySelector('.btn-peer-retry')).toBeTruthy();
    expect(retryHost.hidden).toBe(false);

    selectedPeerId = 'usom';
    syncPeerRetryButtons(popupState.lastResultPayload!);
    expect(retryHost.querySelector('.btn-peer-retry')).toBeNull();
    expect(retryHost.hidden).toBe(true);

    selectedPeerId = 'abuse';
    ensurePeerRetryButton(retryHost, 'abuse');
    expect(retryHost.querySelectorAll('.btn-peer-retry')).toHaveLength(1);
  });

  it('withholds "clean" while the peer is asked again', async () => {
    const payload = popupState.lastResultPayload!;
    payload.threatLevel = 'clean';
    payload.presentation!.cards[1]!.signals = { threatLevel: 'clean' };
    let during: string | undefined;
    sendToBackground.mockImplementation(async () => {
      during = popupState.lastResultPayload?.threatLevel;
      return { ok: false, integrationId: 'abuse', status: 'error', errorKey: 'errorPeerTimeout' };
    });
    await retryPeerLookup('abuse');
    expect(during).toBe('unknown');
    expect(popupState.lastResultPayload?.threatLevel).toBe('clean');
  });

  it('a retry still running for another IOC does not block this one', async () => {
    let release!: (value: unknown) => void;
    sendToBackground.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    const first = retryPeerLookup('abuse');
    await vi.waitFor(() => expect(sendToBackground).toHaveBeenCalledTimes(1));

    const other = { ok: true, ioc: '9.9.9.9', iocKind: 'ip', peerSlots: { abuse: { status: 'ok' } } };
    popupState.lastResultPayload = other;
    expect(canRetryPeer(other, 'abuse')).toBe(false);
    other.peerSlots.abuse.status = 'error';
    sendToBackground.mockResolvedValueOnce({ ok: false, integrationId: 'abuse', status: 'error' });
    await retryPeerLookup('abuse');
    expect(sendToBackground).toHaveBeenCalledTimes(2);

    release({ ok: true, integrationId: 'abuse', status: 'ok' });
    await first;
    expect(popupState.lastResultPayload?.ioc).toBe('9.9.9.9');
    expect(popupState.lastResultPayload?.peerSlots?.abuse?.status).toBe('error');
  });
});
