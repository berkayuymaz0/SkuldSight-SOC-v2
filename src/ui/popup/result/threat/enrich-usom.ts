// USOM zenginleştirmesini tarama sonrası asenkron çalıştırır; VT sonuçları hemen gösterilir.

import type { EnrichUsomResponse } from '@/core/schemas/scan-result';
import { backfillCustomVerdictOnPayload } from '@/shared/heimdall';

import { sendToBackground } from '@/ui/popup/helpers/messaging';
import { dom, popupState } from '@/ui/popup/state';
import type { ScanResultPayload } from '@/ui/popup/state';

import { renderThreatDashboard } from './render-context';
import { isUsomApplicablePayload } from './render-usom';

const USOM_LOOKUP_MAX_ATTEMPTS = 3;
const USOM_LOOKUP_RETRY_DELAY_MS = 900;

// Oturum boyunca yalnızca başarılı USOM sonuçlarını tutar.
const usomSessionCache = new Map<string, EnrichUsomResponse>();
/** Aynı IOC için eşzamanlı enrich IIFE'lerini engeller. */
const usomInFlightKeys = new Set<string>();

function usomCacheKey(payload: ScanResultPayload): string {
  return `${payload.iocKind}:${String(payload.ioc || '').trim().toLowerCase()}`;
}

function payloadMatchesCurrent(
  payload: ScanResultPayload,
  current: ScanResultPayload | null | undefined,
  sessionAtStart: number,
): boolean {
  return !!(
    sessionAtStart === popupState.scanSessionId &&
    current &&
    current.ok === true &&
    current.ioc === payload.ioc &&
    current.iocKind === payload.iocKind
  );
}

function isSuccessfulUsomResponse(res: EnrichUsomResponse): boolean {
  return !!(res.ok && res.usom && res.usom.ok === true);
}

function currentHasSuccessfulUsom(current: ScanResultPayload | null | undefined): boolean {
  return !!(current?.usom && current.usom.ok === true);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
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
  } else if (current.customVerdict && current.usom?.ok === true && current.usom?.listed === true) {
    // Heimdall zaten açıktı; USOM listed geldikten sonra verdict'i yenile.
    delete current.customVerdict;
    backfillCustomVerdictOnPayload(current);
  }
}

function applyFailedUsomState(current: ScanResultPayload, error: string): void {
  // Başarılı USOM sonucunu fail ile ezme.
  if (currentHasSuccessfulUsom(current)) {
    return;
  }
  current.usom = {
    ok: false,
    applicable: true,
    listed: false,
    error,
  };
  renderThreatDashboard(current);
}

/** Yeni tarama başlarken eski USOM oturum cache'ini temizler (tekrar Search / fail retry). */
export function clearUsomSessionCache(): void {
  usomSessionCache.clear();
  usomInFlightKeys.clear();
}

async function requestUsomEnrich(
  requestPayload: Record<string, unknown>,
): Promise<EnrichUsomResponse> {
  return sendToBackground<EnrichUsomResponse>('ENRICH_USOM_FOR_IOC', requestPayload);
}

function isUsomLookupFailure(res: EnrichUsomResponse): boolean {
  if (!res.ok && !res.usom) {
    return true;
  }
  if (res.usom && res.usom.ok === false) {
    return true;
  }
  return false;
}

function paintUsomResult(current: ScanResultPayload, res: EnrichUsomResponse): void {
  applyUsomEnrichPatch(current, res);
  dom.resultCard?.setAttribute('data-level', current.threatLevel || 'neutral');
  renderThreatDashboard(current);
}

// Tek tarama sonucu için USOM lookup'ını arka planda tetikler; fail olursa birkaç kez yeniden dener.
export function maybeEnrichScanWithUsom(payload: ScanResultPayload): void {
  if (!payload.ok || !isUsomApplicablePayload(payload)) {
    return;
  }
  // Yalnızca başarılı USOM sonucu varsa skip; fail varsa tekrar dene.
  if (payload.usom && payload.usom.ok === true) {
    return;
  }

  const sessionAtStart = popupState.scanSessionId;
  const cacheKey = usomCacheKey(payload);
  const cached = usomSessionCache.get(cacheKey);
  if (cached && isSuccessfulUsomResponse(cached)) {
    applyUsomEnrichPatch(payload, cached);
    dom.resultCard?.setAttribute('data-level', payload.threatLevel || 'neutral');
    renderThreatDashboard(payload);
    return;
  }

  if (usomInFlightKeys.has(cacheKey)) {
    return;
  }
  usomInFlightKeys.add(cacheKey);

  const requestPayload = {
    ioc: String(payload.ioc || ''),
    iocKind: payload.iocKind as 'ip' | 'domain' | 'url',
    threatLevel: payload.threatLevel,
    threatLevelVt: payload.threatLevelVt,
    stats: payload.stats,
    abuseipdb: payload.abuseipdb,
  };

  void (async () => {
    let lastRes: EnrichUsomResponse | null = null;
    let lastError = 'lookup_failed';

    try {
      for (let attempt = 0; attempt < USOM_LOOKUP_MAX_ATTEMPTS; attempt++) {
        if (!payloadMatchesCurrent(payload, popupState.lastResultPayload, sessionAtStart)) {
          return;
        }
        if (currentHasSuccessfulUsom(popupState.lastResultPayload)) {
          return;
        }
        try {
          const res = await requestUsomEnrich(requestPayload);
          lastRes = res;
          if (isSuccessfulUsomResponse(res)) {
            usomSessionCache.set(cacheKey, res);
            const current = popupState.lastResultPayload;
            if (!payloadMatchesCurrent(payload, current, sessionAtStart)) {
              return;
            }
            paintUsomResult(current!, res);
            return;
          }
          if (!isUsomLookupFailure(res)) {
            const current = popupState.lastResultPayload;
            if (!payloadMatchesCurrent(payload, current, sessionAtStart)) {
              return;
            }
            if (currentHasSuccessfulUsom(current)) {
              return;
            }
            paintUsomResult(current!, res);
            return;
          }
          lastError =
            (res.usom && typeof res.usom.error === 'string' && res.usom.error) ||
            res.error ||
            'lookup_failed';
        } catch {
          lastError = 'lookup_failed';
        }

        if (attempt + 1 < USOM_LOOKUP_MAX_ATTEMPTS) {
          await sleep(USOM_LOOKUP_RETRY_DELAY_MS * (attempt + 1));
        }
      }

      const current = popupState.lastResultPayload;
      if (!payloadMatchesCurrent(payload, current, sessionAtStart)) {
        return;
      }
      if (currentHasSuccessfulUsom(current)) {
        return;
      }
      if (lastRes) {
        paintUsomResult(current!, lastRes);
        return;
      }
      applyFailedUsomState(current!, lastError);
    } finally {
      usomInFlightKeys.delete(cacheKey);
    }
  })();
}
