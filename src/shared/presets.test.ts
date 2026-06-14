// Scan preset storage normalizasyonunun birim testleri.
// v3 sarmalayıcı, varsayılan profiller ve round-trip davranışını doğrular.

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SCAN_PRESETS,
  SCAN_PRESETS_VERSION,
  getDefaultScanPresetsMap,
  normalizeScanPresetsStorage,
  storagePayloadFromPresets,
} from '@/shared/presets';

describe('normalizeScanPresetsStorage', () => {
  it('returns defaults for null, undefined, and non-object input', () => {
    const defaults = getDefaultScanPresetsMap();
    expect(normalizeScanPresetsStorage(null)).toEqual(defaults);
    expect(normalizeScanPresetsStorage(undefined)).toEqual(defaults);
    expect(normalizeScanPresetsStorage('legacy')).toEqual(defaults);
  });

  it('returns defaults when version or presets wrapper is missing', () => {
    const defaults = getDefaultScanPresetsMap();
    expect(normalizeScanPresetsStorage({ version: 2, presets: {} })).toEqual(defaults);
    expect(normalizeScanPresetsStorage({ version: SCAN_PRESETS_VERSION })).toEqual(defaults);
  });

  it('normalizes v3 wrapped storage payload', () => {
    const wrapped = storagePayloadFromPresets({
      quick: {
        ip: { relMode: 'primary', labels: 'extended', mitre: true },
      },
    });

    const map = normalizeScanPresetsStorage(wrapped);
    expect(map.quick.ip).toMatchObject({
      relMode: 'primary',
      labels: 'extended',
      mitre: true,
    });
    expect(map.detailed.domain.relMode).toBe(DEFAULT_SCAN_PRESETS.detailed.domain.relMode);
  });

  it('round-trips through storagePayloadFromPresets', () => {
    const map = getDefaultScanPresetsMap();
    const payload = storagePayloadFromPresets(map);
    expect(payload.version).toBe(SCAN_PRESETS_VERSION);
    expect(normalizeScanPresetsStorage(payload)).toEqual(map);
  });
});
