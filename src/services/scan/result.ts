// Entegrasyon-nötr tarama sonucu ve peer lookup çıktıları.

import type { IntegrationLookupResult } from '@/core/integrations';
import { peerData } from '@/core/integrations';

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

/** VT corpus miss (404 / errorVtNotFound) → ok boş sonuç; merge savunması. */
function coerceNotFoundLookup(row: IntegrationLookupResult): IntegrationLookupResult {
  if (row.status !== 'error' || row.integrationId !== 'vt') {
    return row;
  }
  const kind = String(row.errorVars?.kind || '').trim();
  const msg = String(row.error || '').toLowerCase();
  const isNotFound =
    row.errorKey === 'errorVtNotFound' ||
    msg.includes('not found') ||
    msg.includes('notfounderror') ||
    /status code 404\b/.test(msg) ||
    /\b404\b/.test(msg);
  if (!isNotFound) {
    return row;
  }
  return {
    integrationId: 'vt',
    status: 'ok',
    data: peerData({
      vtNotFound: true,
      ...(kind ? { vtNotFoundKind: kind } : {}),
    }),
  };
}

/** Partial success: herhangi bir peer status===ok ise tarama başarılı sayılır. */
export function mergeIntegrationLookups(
  ioc: string,
  iocKind: string,
  lookups: IntegrationLookupResult[],
): ScanResult {
  const normalized = lookups.map(coerceNotFoundLookup);
  const byIntegration: Record<string, IntegrationLookupResult> = {};
  for (const row of normalized) {
    byIntegration[row.integrationId] = row;
  }
  const anyOk = normalized.some((r) => r.status === 'ok');
  const allDisabledOrSkipped =
    normalized.length > 0 &&
    normalized.every((r) => r.status === 'disabled' || r.status === 'skipped');
  const base = {
    ok: anyOk,
    ioc,
    iocKind,
    ts: Date.now(),
    byIntegration,
  };
  if (anyOk) {
    return base;
  }
  // Anahtar yok / peer kapalı → errorNoProvider (API hatası değil).
  if (allDisabledOrSkipped || normalized.length === 0) {
    return {
      ...base,
      errorKey: 'errorNoProvider',
      error: 'No integration returned a result.',
    };
  }
  // En az bir peer gerçekten hata verdi → o hatayı yüzeyle (timeout/401/429 vs.).
  const primary =
    normalized.find((r) => r.status === 'error' && r.errorKey) ||
    normalized.find((r) => r.status === 'error');
  return {
    ...base,
    errorKey: primary?.errorKey ?? 'errorScanFailed',
    error: primary?.error ?? 'No integration returned a result.',
    ...(primary?.errorVars ? { errorVars: primary.errorVars } : {}),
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
