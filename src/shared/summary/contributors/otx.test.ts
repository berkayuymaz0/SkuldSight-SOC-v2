import { describe, expect, it } from 'vitest';
import { otxSummaryContributor as source } from './otx';
import { renderCopySummary } from '../render';
import { buildDefaultCopySummaryConfig } from '../profiles';
import type { SummaryPayloadLike } from '../types';

describe('OTX summary contributor', () => {
  it('emits one provider error through the summary engine and omits disabled peers', () => {
    const options = { translate: (key: string) => key, config: buildDefaultCopySummaryConfig(), profile: 'triage' as const };
    const text = renderCopySummary({ iocKind: 'domain', peerSlots: { otx: { status: 'error', errorKey: 'errorOtxRateLimit' } } }, options);
    expect(text.match(/summaryPeerError/g)).toHaveLength(1);
    expect(renderCopySummary({ iocKind: 'domain', peerSlots: { otx: { status: 'disabled' } } }, options)).not.toContain('otxPulseCount');
  });
  it('supports current IOC types and handles independent states', () => {
    for (const kind of ['ip', 'domain', 'url', 'file']) expect(source.applies(kind)).toBe(true);
    expect(source.applies('unknown')).toBe(false);
    for (const status of ['disabled', 'skipped', 'pending', 'error'] as const) {
      const slice = source.contribute({ peerSlots: { otx: { status } } }, { kind: 'domain' });
      expect(slice.status).toBe(status);
      expect(source.renderSection('otx.context', slice, key => key, {}, { profile: 'report' })).toEqual([]);
    }
  });
  it('copies context and only safe report URLs', () => {
    const payload: SummaryPayloadLike = { iocKind: 'domain', peerSlots: { otx: { status: 'ok', detail: {
      ok: true, found: true, pulseCount: 1, pulses: [{ name: 'Research context', reportUrl: 'https://evil.com/' }],
    } } } };
    const slice = source.contribute(payload, { kind: 'domain' });
    const lines = source.renderSection('otx.context', slice, key => key, payload, { profile: 'triage' });
    expect(lines).toContain('OTX — Research context');
    expect(lines).toContain('otxContextHint');
    expect(lines.join('\n')).not.toContain('evil.com');
  });
});
