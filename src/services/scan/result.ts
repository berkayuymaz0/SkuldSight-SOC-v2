// Entegrasyon-nötr tarama sonucu ve peer lookup çıktıları.

import type { IntegrationLookupResult } from '@/core/integrations';

export type { IntegrationLookupResult, IntegrationLookupStatus } from '@/core/integrations';
export type { PeerLookupData, PeerSignals } from '@/core/integrations';
export { peerData, unwrapPeerData } from '@/core/integrations';

/**
 * Peer fan-out sonrası birleşik sonuç (canonical wire tipi).
 */
export interface ScanResult {
  /** En az bir peer `ok` ise true (partial success politikası). */
  ok: boolean;
  ioc: string;
  iocKind: string;
  ts?: number;
  byIntegration: Record<string, IntegrationLookupResult>;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

/** Partial success: herhangi bir peer status===ok ise tarama başarılı sayılır. */
export function mergeIntegrationLookups(
  ioc: string,
  iocKind: string,
  lookups: IntegrationLookupResult[],
): ScanResult {
  const byIntegration: Record<string, IntegrationLookupResult> = {};
  for (const row of lookups) {
    byIntegration[row.integrationId] = row;
  }
  const anyOk = lookups.some((r) => r.status === 'ok');
  const allDisabledOrSkipped =
    lookups.length > 0 &&
    lookups.every((r) => r.status === 'disabled' || r.status === 'skipped');
  return {
    ok: anyOk,
    ioc,
    iocKind,
    ts: Date.now(),
    byIntegration,
    ...(anyOk || allDisabledOrSkipped
      ? {}
      : {
          errorKey: 'errorNoProvider',
          error: 'No integration returned a result.',
        }),
  };
}

/** İkinci faz (async) sonuçlarını mevcut ScanResult ile birleştirir. */
export function mergeScanResults(base: ScanResult, extra: ScanResult): ScanResult {
  const lookups = [
    ...Object.values(base.byIntegration),
    ...Object.values(extra.byIntegration),
  ];
  // Later phase overwrites same id
  const byId = new Map<string, IntegrationLookupResult>();
  for (const row of lookups) {
    byId.set(row.integrationId, row);
  }
  return mergeIntegrationLookups(base.ioc, base.iocKind, [...byId.values()]);
}
