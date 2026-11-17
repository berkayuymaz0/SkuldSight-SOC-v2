// USOM zararlı bağlantılar paylaşılan sabitler birim testleri.

import { describe, expect, it } from 'vitest';

import { usomAddressDetailUrl, usomThreatFromCriticality, usomThreatFromLookup } from './usom-address';

describe('usomAddressDetailUrl', () => {
  it('builds detail page URL for positive ids', () => {
    expect(usomAddressDetailUrl(1135404)).toBe(
      'https://siberguvenlik.gov.tr/zararli-baglantilar/detay/1135404',
    );
  });

  it('returns empty string for invalid ids', () => {
    expect(usomAddressDetailUrl(0)).toBe('');
    expect(usomAddressDetailUrl(-1)).toBe('');
    expect(usomAddressDetailUrl(Number.NaN)).toBe('');
  });
});

describe('usomThreatFromCriticality', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null, undefined, Number.NaN, Infinity, -1, 0, 11])(
    'does not downgrade a listed IOC at criticality %s', level => {
      expect(usomThreatFromCriticality(level)).toBe('malicious');
    },
  );

  it('uses membership alone and keeps unlisted data unknown', () => {
    expect(usomThreatFromLookup({ listed: true })).toBe('malicious');
    expect(usomThreatFromLookup({ listed: false })).toBe('unknown');
  });
});
