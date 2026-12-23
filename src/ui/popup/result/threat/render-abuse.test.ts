// @vitest-environment happy-dom
// Abuse kart görünürlük kuralları.

import { describe, expect, it } from 'vitest';

import { dom } from '@/ui/popup/state';

import { renderAbuseBlock, shouldShowAbuseCard } from './render-abuse';

describe('shouldShowAbuseCard', () => {
  it('hides when peer slot is disabled', () => {
    expect(
      shouldShowAbuseCard({
        ok: true,
        iocKind: 'ip',
        peerSlots: { abuse: { status: 'disabled' } },
      }),
    ).toBe(false);
  });

  it('hides for non-ip kinds', () => {
    expect(
      shouldShowAbuseCard({
        ok: true,
        iocKind: 'domain',
        abuseipdb: { ok: true, score: 10 },
      }),
    ).toBe(false);
  });

  it('hides on recent/history without abuse data or pending flag', () => {
    expect(
      shouldShowAbuseCard({
        ok: true,
        iocKind: 'ip',
        ioc: '1.1.1.1',
      }),
    ).toBe(false);
  });

  it('shows when abuseipdb payload exists', () => {
    expect(
      shouldShowAbuseCard({
        ok: true,
        iocKind: 'ip',
        abuseipdb: { ok: true, score: 10 },
      }),
    ).toBe(true);
  });
});

describe('renderAbuseBlock', () => {
  it('shows the score with a note when the report breakdown is unavailable', () => {
    const host = document.createElement('div');
    dom.resultAbuseBlock = host;
    renderAbuseBlock({ ok: true, iocKind: 'ip', abuseipdb: { ok: true, score: 100, totalReports: 900, includeReports: true, reportsUnavailable: true } });
    expect(host.querySelector('.abuse-score-value')?.textContent).toBe('100');
    expect(host.textContent).toContain('report breakdown is unavailable');
    expect(host.querySelectorAll('.abuse-stat-cell')).toHaveLength(1);
  });
});
