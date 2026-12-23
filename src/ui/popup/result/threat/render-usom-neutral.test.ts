/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dom } from '@/ui/popup/state';
import { ensurePeerCardRenderersRegistered, renderPeerThreatCards } from './cards';
import { clearMountedPeers, mountPeerSlots, openPeerSlot } from './peer-shell';

describe('USOM no-match presentation', () => {
  afterEach(async () => {
    // openPeerSlot lazy-loads peer-retry/cards; let them settle before happy-dom teardown.
    await vi.dynamicImportSettled();
    clearMountedPeers();
    document.body.replaceChildren();
  });
  it('shows not-listed details and a neutral provider cell', () => {
    const host = document.createElement('div'); document.body.appendChild(host); dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    const payload = { ok: true, ioc: 'example.com', iocKind: 'domain', peerSlots: {
      usom: { status: 'ok', signals: { listed: false, threatLevel: 'unknown' }, detail: { usom: { ok: true, listed: false } } },
    } };
    mountPeerSlots(payload); renderPeerThreatCards(payload); openPeerSlot('usom');
    expect(host.querySelector('#result-peer-cell-usom')?.getAttribute('data-sev')).toBe('neutral');
    expect(host.querySelector('.result-usom-status')?.classList.contains('is-clean')).toBe(false);
  });

  it.each([2, 5, 8, null])('keeps listed criticality %s consistent despite a retained clean signal', criticality => {
    const host = document.createElement('div'); document.body.appendChild(host); dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    const payload = { ok: true, ioc: 'example.com', iocKind: 'domain', peerSlots: {
      usom: { status: 'ok', signals: { listed: true, threatLevel: 'clean' },
        detail: { usom: { ok: true, listed: true, match: { criticality_level: criticality } } } },
    } };
    mountPeerSlots(payload); renderPeerThreatCards(payload); openPeerSlot('usom');
    expect(host.querySelector('#result-peer-cell-usom')?.getAttribute('data-sev')).toBe('malicious');
    expect(host.querySelector('.result-usom-status')?.classList.contains('is-malicious')).toBe(true);
    expect(host.querySelector('.is-sev-clean')).toBeNull();
  });
});
