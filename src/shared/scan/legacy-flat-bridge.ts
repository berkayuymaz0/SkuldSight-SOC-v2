// Runtime wire flat-bridge flag (ADR-010). Default false — presentation + meta only.

export type LegacyFlatBridgeReader = () => boolean;

/**
 * When true, `toRunResult` spreads `presentation.legacy` onto the wire (pre-B1).
 * Rollback: set `LEGACY_FLAT_BRIDGE=1` at build time (`process.env`).
 *
 * Do not use `typeof import.meta` here: Vite rewrites it to an object that
 * evaluates `document.baseURI`, which crashes the MV3 service worker.
 *
 * Reader is call-time (not frozen once at import) so tests can inject both branches.
 */
function envLegacyFlatBridgeReader(): boolean {
  return typeof process !== 'undefined' && process.env?.LEGACY_FLAT_BRIDGE === '1';
}

let bridgeReader: LegacyFlatBridgeReader = envLegacyFlatBridgeReader;

export function isLegacyFlatBridgeEnabled(): boolean {
  return bridgeReader();
}

/** Replace the env reader (tests). Pass `null` to restore the default env reader. */
export function setLegacyFlatBridgeReaderForTests(
  reader: LegacyFlatBridgeReader | null,
): void {
  bridgeReader = reader ?? envLegacyFlatBridgeReader;
}
