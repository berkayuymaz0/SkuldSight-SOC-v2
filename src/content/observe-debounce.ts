import {
  DOMAIN_SCAN_DEBOUNCE_HEAVY_MS,
  DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS,
  DOMAIN_SCAN_DEBOUNCE_MS,
} from '@/content/state';

/** Adaptive debounce: grow under mutation backlog / full viewport pass. */
export function domainScanDebounceMs(
  pendingRoots: number,
  viewportPass: boolean,
): number {
  if (viewportPass || pendingRoots >= DOMAIN_SCAN_DEBOUNCE_HEAVY_ROOTS) {
    return DOMAIN_SCAN_DEBOUNCE_HEAVY_MS;
  }
  return DOMAIN_SCAN_DEBOUNCE_MS;
}
