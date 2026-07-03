// USOM zenginleştirmesini tarama sonrası asenkron çalıştırır; VT sonuçları hemen gösterilir.

import type { EnrichUsomResponse } from '@/core/schemas/scan-result';

import { sendToBackground } from '@/ui/popup/helpers/messaging';
import { dom, popupState } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { renderThreatDashboard } from './render-context';
import { isUsomApplicablePayload } from './render-usom';

// Oturum boyunca IOC başına USOM sonucunu tutar; recent/yeniden tarama VT/Abuse gibi anında gösterir.
const usomSessionCache = new Map<string, EnrichUsomResponse>();

function usomCacheKey(payload: ScanResultPayload): string {
  return `${payload.iocKind}:${String(payload.ioc || '').trim().toLowerCase()}`;
}

function payloadMatchesCurrent(
  payload: ScanResultPayload,
  current: ScanResultPayload | null | undefined,
): boolean {
  return !!(
    current &&
    current.ok === true &&
    current.ioc === payload.ioc &&
    current.iocKind === payload.iocKind
  );
}

function applyUsomEnrichPatch(
  current: ScanResultPayload,
  res: EnrichUsomResponse,
): void {
  if (res.usom) {
    current.usom = res.usom as Record<string, unknown>;
  } else if (!res.ok) {
    current.usom = {
      ok: false,
      applicable: true,
      listed: false,
      error: res.error || 'lookup_failed',
    };
  }
  if (res.threatLevel) {
    current.threatLevel = res.threatLevel;
  }
  if (res.threatLevelVt) {
    current.threatLevelVt = res.threatLevelVt;
  }
  if (res.threatLevelUsom) {
    current.threatLevelUsom = res.threatLevelUsom;
  }
  if (res.customVerdict) {
    current.customVerdict = res.customVerdict;
  }
}

// Tek tarama sonucu için USOM lookup'ını arka planda tetikler ve kartı günceller.
export function maybeEnrichScanWithUsom(payload: ScanResultPayload): void {
  if (!payload.ok || !isUsomApplicablePayload(payload) || payload.usom) {
    return;
  }

  const cacheKey = usomCacheKey(payload);
  const cached = usomSessionCache.get(cacheKey);
  if (cached) {
    applyUsomEnrichPatch(payload, cached);
    dom.resultCard?.setAttribute('data-level', payload.threatLevel || 'neutral');
    renderThreatDashboard(payload);
    return;
  }

  const requestPayload = {
    ioc: String(payload.ioc || ''),
    iocKind: payload.iocKind as 'ip' | 'domain' | 'url',
    threatLevel: payload.threatLevel,
    threatLevelVt: payload.threatLevelVt,
    stats: payload.stats,
    abuseipdb: payload.abuseipdb,
  };

  void sendToBackground<EnrichUsomResponse>('ENRICH_USOM_FOR_IOC', requestPayload)
    .then((res) => {
      if (res.ok) {
        usomSessionCache.set(cacheKey, res);
      }
      const current = popupState.lastResultPayload;
      if (!payloadMatchesCurrent(payload, current)) {
        return;
      }
      applyUsomEnrichPatch(current!, res);
      dom.resultCard?.setAttribute('data-level', current!.threatLevel || 'neutral');
      renderThreatDashboard(current!);
    })
    .catch(() => {
      const current = popupState.lastResultPayload;
      if (!payloadMatchesCurrent(payload, current)) {
        return;
      }
      current!.usom = {
        ok: false,
        applicable: true,
        listed: false,
        error: 'lookup_failed',
      };
      renderThreatDashboard(current!);
    });
}
