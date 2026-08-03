// Chrome-free entegrasyon lookup durumu ve sonucu.

import type { PeerLookupData } from './peer-data';

/**
 * Status sözlüğü:
 * - ok: kullanılabilir sonuç (corpus'ta yok / listed:false dahil — HTTP 404 ≠ error)
 * - skipped: kind / applicable değil (beklenen)
 * - disabled: kullanıcı kapalı veya API key yok
 * - error: çağrı/parse başarısız (auth, rate-limit, timeout, 5xx); mümkünse data.detail partial
 */
export type IntegrationLookupStatus = 'ok' | 'skipped' | 'error' | 'disabled';

export interface IntegrationLookupResult {
  integrationId: string;
  status: IntegrationLookupStatus;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  /** Standart envelope: `{ signals?, detail }`. */
  data?: PeerLookupData;
}
