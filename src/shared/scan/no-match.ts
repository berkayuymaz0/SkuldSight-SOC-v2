// Corpus / liste eşleşmesi yok — API hatası değil; UI sonuç paneli göstermeli.

import { applyPresentationToFlatPayload, type ScanPresentationView } from '@/shared/scan/presentation';

export type NoMatchScanLike = {
  ok?: boolean;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  ioc?: string;
  iocKind?: string;
  peerSlots?: Record<
    string,
    { status?: string; errorKey?: string; error?: string; detail?: unknown } | undefined
  > | null;
  presentation?: {
    ok?: boolean;
    ioc?: string;
    iocKind?: string;
    errorKey?: string;
    error?: string;
    cards?: Array<{
      id: string;
      status?: string;
      errorKey?: string;
      error?: string;
      detail?: unknown;
      errorVars?: Record<string, string | number>;
    }>;
  } | null;
  [key: string]: unknown;
};

function textLooksLikeNotFound(raw: unknown): boolean {
  const s = String(raw || '').toLowerCase();
  if (!s) {
    return false;
  }
  return (
    s.includes('not found') ||
    s.includes('notfound') ||
    s.includes('bulunamadı') ||
    s.includes('eşleşme yok') ||
    s.includes('no match') ||
    /status code 404\b/.test(s) ||
    /\bhttp\/?\s*\??\s*404\b/.test(s) ||
    /\b404\b/.test(s)
  );
}

/** Top-level veya VT peer slot/card'tan corpus miss sinyali. */
export function isNoMatchScanFailure(result: NoMatchScanLike | null | undefined): boolean {
  if (!result || result.ok === true) {
    return false;
  }
  if (result.errorKey === 'errorVtNotFound') {
    return true;
  }
  if (textLooksLikeNotFound(result.error)) {
    return true;
  }
  const slot = result.peerSlots?.vt;
  if (slot?.errorKey === 'errorVtNotFound' || textLooksLikeNotFound(slot?.error)) {
    return true;
  }
  const card = result.presentation?.cards?.find((c) => c.id === 'vt');
  if (card?.errorKey === 'errorVtNotFound' || textLooksLikeNotFound(card?.error)) {
    return true;
  }
  if (result.presentation?.errorKey === 'errorVtNotFound') {
    return true;
  }
  return false;
}

/**
 * ok:false + VT not-found → sonuç paneli için ok boş payload.
 * Üst banner "Scan failed" göstermemek için kullanılır.
 */
export function promoteNoMatchScanResult<T extends NoMatchScanLike>(result: T): T {
  const kind = String(
    (result.errorVars as { kind?: string } | undefined)?.kind || result.iocKind || '',
  ).trim();
  const detail = {
    vtNotFound: true,
    ...(kind ? { vtNotFoundKind: kind } : {}),
  };
  const cards: ScanPresentationView['cards'] = (result.presentation?.cards || []).map((card) => {
    if (card.id !== 'vt') {
      return {
        id: card.id,
        status: card.status || 'ok',
        detail: card.detail ?? null,
        ...(card.error ? { error: card.error } : {}),
        ...(card.errorKey ? { errorKey: card.errorKey } : {}),
        ...(card.errorVars ? { errorVars: card.errorVars } : {}),
      };
    }
    return {
      id: 'vt',
      status: 'ok',
      detail,
    };
  });
  if (!cards.some((c) => c.id === 'vt')) {
    cards.unshift({
      id: 'vt',
      status: 'ok',
      detail,
    });
  }

  const presentation: ScanPresentationView = {
    ioc: String(result.ioc || result.presentation?.ioc || ''),
    iocKind: String(result.iocKind || result.presentation?.iocKind || ''),
    ok: true,
    cards,
  };

  const out: NoMatchScanLike = {
    ...result,
    ok: true,
    error: undefined,
    errorKey: undefined,
    errorVars: undefined,
    presentation,
  };

  applyPresentationToFlatPayload(out, presentation);
  return out as T;
}
