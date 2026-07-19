// Abuse kart görünürlük kuralları.

import { describe, expect, it } from 'vitest';

import { shouldShowAbuseCard } from './render-abuse';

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
