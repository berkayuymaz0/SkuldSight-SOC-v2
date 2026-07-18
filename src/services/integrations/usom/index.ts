// USOM zararlı bağlantılar entegrasyonu — IOC tarama zenginleştirmesi (keyless address API).

export {
  USOM_ADDRESS_INDEX_URL,
  USOM_ADDRESS_PORTAL_URL,
  normalizeUsomAddress,
  searchUsomAddresses,
  lookupUsomForIoc,
  mergeUsomIntoScanPayload,
  usomThreatFromCriticality,
} from './lookup';
export type {
  UsomAddress,
  UsomAddressType,
  UsomAddressSearchQuery,
  UsomAddressSearchResult,
  UsomLookupResult,
} from './lookup';
