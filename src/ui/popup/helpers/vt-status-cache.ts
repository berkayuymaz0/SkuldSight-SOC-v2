// VirusTotal kota ve bağlantı testi sonuçları için popup açılış önbelleği.
// ADR-012: raw API key asla storageGet ile okunmaz — yalnızca HAS_API_KEY presence.

import { t } from '@/i18n';
import { dom } from '@/ui/popup/state';

import { sendToBackground } from './messaging';

export const VT_STATUS_CACHE_TTL_MS = 5 * 60 * 1000;

interface VtQuotaSnapshot {
  parts: string[];
  lowDaily: boolean;
}

interface VtStatusCache {
  hasKey: boolean;
  fetchedAt: number;
  connOk: boolean;
  quota: VtQuotaSnapshot | null;
}

let vtStatusCache: VtStatusCache | null = null;

export function invalidateVtStatusCache(): void {
  vtStatusCache = null;
}

function applyVtQuotaToDom(quota: VtQuotaSnapshot | null): void {
  if (!dom.vtQuotaHint) {
    return;
  }
  if (!quota || !quota.parts.length) {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
    return;
  }
  dom.vtQuotaHint.textContent = quota.parts.join(' · ');
  dom.vtQuotaHint.hidden = false;
  dom.vtQuotaHint.classList.toggle('is-quota-low', quota.lowDaily);
  if (quota.lowDaily) {
    dom.vtQuotaHint.title = t('vtQuotaLowWarning');
  } else {
    dom.vtQuotaHint.removeAttribute('title');
  }
}

function applyConnStatusToDom(connOk: boolean | 'checking'): void {
  if (!dom.connStatus) {
    return;
  }
  if (connOk === 'checking') {
    dom.connStatus.hidden = false;
    dom.connStatus.textContent = t('popupConnChecking');
    dom.connStatus.className = 'conn-status conn-status-checking';
    return;
  }
  dom.connStatus.hidden = false;
  if (connOk) {
    dom.connStatus.textContent = t('popupConnOk');
    dom.connStatus.className = 'conn-status conn-status-ok';
  } else {
    dom.connStatus.textContent = t('popupConnFail');
    dom.connStatus.className = 'conn-status conn-status-bad';
  }
}

function buildQuotaSnapshot(res: {
  ok?: boolean;
  daily?: { allowed: number; remaining: number };
  monthly?: { allowed: number; remaining: number };
}): VtQuotaSnapshot | null {
  if (!res?.ok) {
    return null;
  }
  const parts: string[] = [];
  if (res.daily && res.daily.allowed > 0) {
    parts.push(
      t('vtQuotaDaily', {
        remaining: res.daily.remaining,
        allowed: res.daily.allowed,
      }),
    );
  }
  if (res.monthly && res.monthly.allowed > 0) {
    parts.push(
      t('vtQuotaMonthly', {
        remaining: res.monthly.remaining,
        allowed: res.monthly.allowed,
      }),
    );
  }
  if (!parts.length) {
    return null;
  }
  const lowDaily = !!(res.daily && res.daily.remaining <= 20);
  return { parts, lowDaily };
}

/** Presence DTO only — never returns raw key material. */
export async function loadVtApiKeyState(): Promise<{ hasKey: boolean; expired: boolean }> {
  try {
    const res = await sendToBackground<{ ok?: boolean; hasKey?: boolean; expired?: boolean }>(
      'HAS_API_KEY',
      {
        integrationId: 'vt',
      },
    );
    return { hasKey: !!res?.hasKey, expired: !!res?.expired };
  } catch (err) {
    console.error('[SkuldSight:popup:hasApiKey]', err);
    // Unknown — do not pretend "no key" (applyNoKeyHint would show a false config error).
    return { hasKey: true, expired: false };
  }
}

/** Anahtar yok / süresi dolmuş uyarısını günceller. */
export function applyNoKeyHint(hasKey: boolean, expired = false): void {
  if (!dom.noKeyHint) {
    return;
  }
  const label = dom.noKeyHint.querySelector('[data-i18n]') as HTMLElement | null;
  if (expired) {
    dom.noKeyHint.hidden = false;
    if (label) {
      label.setAttribute('data-i18n', 'errorVtKeyExpired');
      label.textContent = t('errorVtKeyExpired');
    } else {
      dom.noKeyHint.textContent = t('errorVtKeyExpired');
    }
    return;
  }
  if (hasKey) {
    dom.noKeyHint.hidden = true;
    return;
  }
  dom.noKeyHint.hidden = false;
  if (label) {
    label.setAttribute('data-i18n', 'noApiKey');
    label.textContent = t('noApiKey');
  } else {
    dom.noKeyHint.textContent = t('noApiKey');
  }
}

function deriveConnOk(
  connRes: { ok?: boolean } | null | undefined,
  quotaRes: { ok?: boolean } | null | undefined,
): boolean {
  return !!(connRes?.ok || quotaRes?.ok);
}

function applyCachedVtStatus(cache: VtStatusCache): void {
  applyVtQuotaToDom(cache.quota);
  applyConnStatusToDom(cache.connOk);
}

function shouldReuseVtStatusCache(
  cache: VtStatusCache | null,
  hasKey: boolean,
  force: boolean,
): cache is VtStatusCache {
  return (
    !force &&
    !!cache &&
    cache.hasKey === hasKey &&
    cache.connOk &&
    Date.now() - cache.fetchedAt < VT_STATUS_CACHE_TTL_MS
  );
}

/** Kota ipucunu günceller; önbellek taze ise ağ çağrısı yapmaz. */
export async function refreshVtQuotaHint(force = false): Promise<void> {
  if (!dom.vtQuotaHint) {
    return;
  }
  const { hasKey } = await loadVtApiKeyState();
  if (!hasKey) {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
    return;
  }
  if (
    !force &&
    vtStatusCache &&
    vtStatusCache.hasKey &&
    Date.now() - vtStatusCache.fetchedAt < VT_STATUS_CACHE_TTL_MS
  ) {
    applyVtQuotaToDom(vtStatusCache.quota);
    return;
  }
  try {
    const res = await sendToBackground<{
      ok?: boolean;
      daily?: { allowed: number; remaining: number };
      monthly?: { allowed: number; remaining: number };
    }>('GET_VT_QUOTAS');
    const quota = buildQuotaSnapshot(res);
    applyVtQuotaToDom(quota);
    if (res?.ok) {
      applyConnStatusToDom(true);
      vtStatusCache = {
        hasKey: true,
        fetchedAt: Date.now(),
        connOk: true,
        quota,
      };
    } else if (vtStatusCache?.hasKey) {
      vtStatusCache = { ...vtStatusCache, quota, fetchedAt: Date.now() };
    }
  } catch (err) {
    console.error('[SkuldSight:popup:vtQuota]', err);
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
  }
}

/** API anahtarı varsa bağlantı durumunu ve kotayı tek akışta günceller. */
export async function refreshVtConnectionUi(force = false): Promise<void> {
  const { hasKey, expired } = await loadVtApiKeyState();
  applyNoKeyHint(hasKey, expired);
  if (!dom.connStatus) {
    return;
  }
  if (!hasKey || expired) {
    dom.connStatus.hidden = true;
    dom.connStatus.textContent = '';
    dom.connStatus.className = 'conn-status';
    if (dom.vtQuotaHint) {
      dom.vtQuotaHint.hidden = true;
    }
    invalidateVtStatusCache();
    return;
  }
  if (shouldReuseVtStatusCache(vtStatusCache, hasKey, force)) {
    applyCachedVtStatus(vtStatusCache);
    return;
  }
  applyConnStatusToDom('checking');
  try {
    const [quotaSettled, connSettled] = await Promise.allSettled([
      sendToBackground<{
        ok?: boolean;
        daily?: { allowed: number; remaining: number };
        monthly?: { allowed: number; remaining: number };
      }>('GET_VT_QUOTAS'),
      sendToBackground<{ ok?: boolean }>('TEST_INTEGRATION_CONNECTION', {
        integrationId: 'vt',
      }),
    ]);
    const quotaRes =
      quotaSettled.status === 'fulfilled'
        ? quotaSettled.value
        : null;
    const connRes =
      connSettled.status === 'fulfilled'
        ? connSettled.value
        : null;
    const quota = buildQuotaSnapshot(quotaRes ?? {});
    const connOk = deriveConnOk(connRes, quotaRes);
    vtStatusCache = {
      hasKey: true,
      fetchedAt: Date.now(),
      connOk,
      quota,
    };
    applyCachedVtStatus(vtStatusCache);
  } catch (err) {
    console.error('[SkuldSight:popup:vtConn]', err);
    applyConnStatusToDom(false);
    if (dom.vtQuotaHint) {
      dom.vtQuotaHint.hidden = true;
      dom.vtQuotaHint.textContent = '';
    }
  }
}
