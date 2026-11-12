/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from 'vitest';
import { ABUSECH_SOURCES } from '@/shared/integrations/abusech';
import { trimPayloadForHistory } from '@/shared/scan/history-trim';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import { renderAbusechBlock, shouldShowAbusechCard } from './render-abusech';
import { clearMountedPeers, mountPeerSlots, openPeerSlot } from './peer-shell';
import { ensurePeerCardRenderersRegistered, renderPeerThreatCards } from './cards';
import { dom, type ScanResultPayload } from '@/ui/popup/state';

describe('abuse.ch result cards', () => {
  beforeEach(() => {
    clearMountedPeers();
    document.body.replaceChildren();
  });

  it.each(ABUSECH_SOURCES)('shows $id independently for pending, error and data; hides disabled', ({ id, kinds }) => {
    for (const status of ['ok', 'pending', 'error', 'disabled', 'skipped'] as const) {
      expect(shouldShowAbusechCard({ ok: true, iocKind: kinds[0], peerSlots: {
        [id]: { status, detail: status === 'ok' ? { ok: true, found: false, matches: [] } : undefined },
      } }, id)).toBe(status !== 'disabled' && status !== 'skipped');
    }
  });

  it('renders hostile strings as text and rejects external / sample download links', () => {
    const host = document.createElement('div');
    renderAbusechBlock({ ok: true, iocKind: 'domain', peerSlots: { threatfox: {
      status: 'ok', detail: { ok: true, found: true, matches: [
        { indicator: '<img src=x onerror=alert(1)>', malware: 'Bot', reportUrl: 'https://evil.com/' },
        { indicator: 'evil.com', reportUrl: 'https://threatfox.abuse.ch/ioc/123/' },
      ] },
    } } }, 'threatfox', host);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('<img src=x');
    expect(host.querySelectorAll('a')).toHaveLength(1);
    expect(host.querySelector('a')?.href).toBe('https://threatfox.abuse.ch/ioc/123/');
  });

  it('mounts distinct provider cells and keeps no data neutral', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    const payload: ScanResultPayload = { ok: true, ioc: 'evil.com', iocKind: 'domain', peerSlots: {
      threatfox: { status: 'ok', signals: { listed: true, threatLevel: 'malicious' }, detail: { ok: true, found: true, matches: [] } },
      urlhaus: { status: 'ok', signals: { listed: false, threatLevel: 'unknown' }, detail: { ok: true, found: false, matches: [] } },
    } };
    mountPeerSlots(payload);
    expect(host.querySelectorAll('.result-peer-cell')).toHaveLength(2);
    expect(host.querySelector('#result-peer-cell-threatfox')).toBeTruthy();
    const noData = host.querySelector('#result-peer-cell-urlhaus')!;
    expect(noData.classList.contains('is-sev-clean')).toBe(false);
    expect(noData.classList.contains('is-clean-bucket')).toBe(false);
  });

  it.each(ABUSECH_SOURCES)('renders stored $id match details in the side panel', ({ id, kinds }) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    const reportUrl = {
      threatfox: 'https://threatfox.abuse.ch/ioc/123/',
      urlhaus: 'https://urlhaus.abuse.ch/url/123/',
      malwarebazaar: `https://bazaar.abuse.ch/sample/${'a'.repeat(64)}/`,
    }[id];
    const payload = trimPayloadForHistory({
      ok: true, ioc: 'test.example', iocKind: kinds[0], presentation: {
        ok: true, ioc: 'test.example', iocKind: kinds[0], cards: [{
          id, status: 'ok', signals: { listed: true, threatLevel: 'malicious' },
          detail: { ok: true, found: true, matches: [{ indicator: 'test.example', malware: 'TestBot', reportUrl }] },
        }],
      },
    });
    // The side panel receives a serialized context result, then hydrates peer slots.
    const reopened: ScanResultPayload = JSON.parse(JSON.stringify(payload));
    applyPresentationToFlatPayload(reopened as Record<string, unknown>, reopened.presentation);
    mountPeerSlots(reopened);
    renderPeerThreatCards(reopened);
    openPeerSlot(id);
    const body = host.querySelector<HTMLElement>(`#result-peer-${id}`)!;
    expect(host.hidden).toBe(false);
    expect(body.hidden).toBe(false);
    expect(body.textContent).toContain('test.example');
    expect(body.textContent).toContain('TestBot');
    expect(body.querySelector('a')?.href).toBe(reportUrl);
  });
});
