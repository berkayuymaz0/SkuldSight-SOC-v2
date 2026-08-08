// Runtime wire flat-bridge flag (ADR-010). Default false — presentation + meta only.

/**
 * When true, `toRunResult` spreads `presentation.legacy` onto the wire (pre-B1).
 * Rollback: set `LEGACY_FLAT_BRIDGE=1` at build time (`process.env`).
 *
 * Do not use `typeof import.meta` here: Vite rewrites it to an object that
 * evaluates `document.baseURI`, which crashes the MV3 service worker.
 */
const enabled =
  typeof process !== 'undefined' && process.env?.LEGACY_FLAT_BRIDGE === '1';

export function isLegacyFlatBridgeEnabled(): boolean {
  return enabled;
}
