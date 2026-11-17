// USOM zararlı bağlantılar paylaşılan sabitler ve threat yardımcıları.

export const USOM_ADDRESS_INDEX_URL = 'https://siberguvenlik.gov.tr/api/address/index';
export const USOM_ADDRESS_PORTAL_URL = 'https://siberguvenlik.gov.tr/zararli-baglantilar';
/** Shared trim limit for USOM description fields (feed + peer lookup). */
export const USOM_DESC_MAX_LEN = 2000;

// USOM zararlı bağlantı kaydı detay sayfası URL'si üretir.
export function usomAddressDetailUrl(id: number): string {
  if (!Number.isFinite(id) || id <= 0) {
    return '';
  }
  return `${USOM_ADDRESS_PORTAL_URL}/detay/${Math.trunc(id)}`;
}

/** @deprecated Use usomThreatFromLookup when the listed state is available. */
export function usomThreatFromCriticality(
  _level: number | null | undefined,
): 'malicious' {
  // Compatibility for existing imports: criticality never downgrades a listed IOC.
  return 'malicious';
}

/** Blocklist membership is a malicious signal regardless of criticality. */
export function usomThreatFromLookup(result: {
  listed?: unknown;
}): 'malicious' | 'unknown' {
  return result.listed === true ? 'malicious' : 'unknown';
}
