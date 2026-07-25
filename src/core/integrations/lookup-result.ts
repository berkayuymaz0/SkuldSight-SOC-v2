// Chrome-free entegrasyon lookup durumu ve sonucu.

import type { PeerLookupData } from './peer-data';

/**
 * Status sözlüğü:
 * - ok: kullanılabilir sonuç
 * - skipped: kind / applicable değil (beklenen)
 * - disabled: kullanıcı kapalı veya API key yok
 * - error: çağrı/parse başarısız; mümkünse data.detail partial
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
