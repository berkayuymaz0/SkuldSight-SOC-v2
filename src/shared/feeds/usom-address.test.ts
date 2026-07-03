// USOM zararlı bağlantılar paylaşılan sabitler birim testleri.

import { describe, expect, it } from 'vitest';

import { usomAddressDetailUrl, usomThreatFromCriticality } from './usom-address';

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
  it('maps low criticality values to malicious', () => {
    expect(usomThreatFromCriticality(1)).toBe('malicious');
    expect(usomThreatFromCriticality(3)).toBe('malicious');
  });

  it('maps mid criticality values to suspicious', () => {
    expect(usomThreatFromCriticality(4)).toBe('suspicious');
    expect(usomThreatFromCriticality(6)).toBe('suspicious');
  });

  it('maps high criticality values to clean', () => {
    expect(usomThreatFromCriticality(8)).toBe('clean');
  });
});
