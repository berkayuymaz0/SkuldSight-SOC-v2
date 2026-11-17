/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from 'vitest';
import { trimPayloadForHistory } from '@/shared/scan/history-trim';
import { applyPresentationToFlatPayload } from '@/shared/scan/presentation';
import { renderOtxBlock, shouldShowOtxCard, otxCardRenderer } from './render-otx';
import { clearMountedPeers, mountPeerSlots, openPeerSlot } from './peer-shell';
import { ensurePeerCardRenderersRegistered, renderPeerThreatCards } from './cards';
import { dom, type ScanResultPayload } from '@/ui/popup/state';

const detail = { ok: true, found: true, pulseCount: 1, indicator: 'example.com', validation: ['Whitelisted domain'],
  reportUrl: 'https://otx.alienvault.com/indicator/domain/example.com', pulses: [{
    id: '63d10e46581edfe9bba0da3f', name: '<img src=x onerror=alert(1)>', author: 'researcher', active: false,
    description: 'Research context', reportUrl: 'https://otx.alienvault.com/pulse/63d10e46581edfe9bba0da3f',
  }, { name: 'untrusted link', reportUrl: 'https://evil.com/' }] };

describe('OTX result cards', () => {
  beforeEach(() => { clearMountedPeers(); document.body.replaceChildren(); });
  it.each(['ok', 'pending', 'error', 'disabled', 'skipped'] as const)('handles %s visibility', status => {
    const payload: ScanResultPayload = { ok: true, iocKind: 'domain', peerSlots: { otx: { status, detail } } };
    expect(shouldShowOtxCard(payload)).toBe(status !== 'disabled' && status !== 'skipped');
    expect(otxCardRenderer.chipLevel!(payload)).toBe('neutral');
    expect(otxCardRenderer.isHostile!(payload)).toBe(false);
  });
  it('renders context as text and restricts links to OTX reports', () => {
    const host = document.createElement('div');
    renderOtxBlock({ ok: true, peerSlots: { otx: { status: 'ok', detail } } }, host);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('<img src=x');
    expect(host.textContent).toContain('Whitelisted domain');
    expect(host.querySelectorAll('a')).toHaveLength(2);
    for (const link of host.querySelectorAll('a')) expect(link.rel).toContain('noopener');
  });
  it('renders pending, rate-limit and empty states without stale pulse details', () => {
    const host = document.createElement('div');
    for (const status of ['pending', 'error'] as const) {
      renderOtxBlock({ ok: true, peerSlots: { otx: { status, detail, errorKey: 'errorOtxRateLimit' } } }, host);
      expect(host.textContent).not.toContain('researcher');
      if (status === 'error') expect(host.textContent).toContain('429');
    }
    renderOtxBlock({ ok: true, peerSlots: { otx: { status: 'ok', detail: { ok: true, found: false, pulses: [] } } } }, host);
    expect(host.textContent).not.toBe('');
    expect(host.querySelector('a')).toBeNull();
  });
  it('keeps OTX visible and neutral after history serialization/side panel hydration', () => {
    const host = document.createElement('div'); document.body.appendChild(host); dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    const stored = trimPayloadForHistory({ ok: true, ioc: 'example.com', iocKind: 'domain', presentation: {
      ok: true, ioc: 'example.com', iocKind: 'domain', cards: [{ id: 'otx', status: 'ok', signals: { threatLevel: 'unknown' }, detail }],
    } });
    const reopened: ScanResultPayload = JSON.parse(JSON.stringify(stored));
    applyPresentationToFlatPayload(reopened as Record<string, unknown>, reopened.presentation);
    mountPeerSlots(reopened); renderPeerThreatCards(reopened); openPeerSlot('otx');
    const body = host.querySelector<HTMLElement>('#result-peer-otx')!;
    expect(body.hidden).toBe(false); expect(body.textContent).toContain('researcher');
    expect(body.querySelectorAll('a')).toHaveLength(2);
    const cell = host.querySelector('#result-peer-cell-otx')!;
    expect(cell.classList.contains('is-sev-clean')).toBe(false);
    expect(cell.classList.contains('is-clean-bucket')).toBe(false);
    expect(cell.classList.contains('is-sev-malicious')).toBe(false);
    expect(cell.classList.contains('is-context')).toBe(true);
    expect(body.querySelector('.result-otx-context')).toBeTruthy();
  });

  it('clears informational tint when context becomes empty, pending or failed', () => {
    const host = document.createElement('div'); document.body.appendChild(host); dom.resultPeerSlots = host;
    ensurePeerCardRenderersRegistered();
    for (const status of ['ok', 'pending', 'error', 'ok'] as const) {
      const data = status === 'ok' && host.querySelector('#result-peer-cell-otx')
        ? { ok: true, found: false, pulseCount: 0, pulses: [] } : detail;
      const payload: ScanResultPayload = { ok: true, ioc: 'example.com', iocKind: 'domain',
        peerSlots: { otx: { status, detail: data } } };
      mountPeerSlots(payload); renderPeerThreatCards(payload); openPeerSlot('otx');
      const cell = host.querySelector('#result-peer-cell-otx')!;
      expect(cell.classList.contains('is-context')).toBe(status === 'ok' && data.found);
      expect(cell.classList.contains('is-sev-malicious')).toBe(false);
      expect(cell.classList.contains('is-sev-clean')).toBe(false);
    }
  });
});
