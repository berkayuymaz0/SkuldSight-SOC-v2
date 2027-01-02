import { describe, expect, it } from 'vitest';

import {
  DOMAIN_SCAN_DEBOUNCE_HEAVY_MS,
  DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS,
  DOMAIN_SCAN_DEBOUNCE_MS,
} from '@/content/state';
import { domainScanDebounceMs } from '@/content/observe-debounce';

describe('domainScanDebounceMs', () => {
  it('uses the light debounce for small mutation backlogs', () => {
    expect(domainScanDebounceMs(0, false)).toBe(DOMAIN_SCAN_DEBOUNCE_MS);
    expect(domainScanDebounceMs(DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS - 1, false)).toBe(
      DOMAIN_SCAN_DEBOUNCE_MS,
    );
  });

  it('grows debounce under backlog or viewport pass', () => {
    expect(domainScanDebounceMs(DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS, false)).toBe(
      DOMAIN_SCAN_DEBOUNCE_HEAVY_MS,
    );
    expect(domainScanDebounceMs(0, true)).toBe(DOMAIN_SCAN_DEBOUNCE_HEAVY_MS);
    expect(domainScanDebounceMs(500, true)).toBe(DOMAIN_SCAN_DEBOUNCE_HEAVY_MS);
  });
});
