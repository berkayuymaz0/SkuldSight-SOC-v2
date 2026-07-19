// VirusTotal kota ve bağlantı testi sonuçları için popup açılış önbelleği.

import { t } from '@/i18n';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import { isApiKeyExpired } from '@/shared/core';
import { dom } from '@/ui/popup/state';

import { sendToBackground } from './messaging';

export const VT_STATUS_CACHE_TTL_MS = 5 * 60 * 1000;

interface VtQuotaSnapshot {
  parts: string[];
  lowDaily: boolean;
}

interface VtStatusCache {
  apiKey: string;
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

/** Tek storage okumasıyla API anahtarı durumunu döndürür; süresi dolmuşsa temizler. */
export async function loadVtApiKeyState(): Promise<{ hasKey: boolean; key: string }> {
  const data = await storageGet([VT_API_KEY, VT_API_KEY_SAVED_AT]);
  const key = data[VT_API_KEY] ? String(data[VT_API_KEY]).trim() : '';
  const savedAt = Number(data[VT_API_KEY_SAVED_AT]);
  const expired = !!(key && Number.isFinite(savedAt) && savedAt > 0 && isApiKeyExpired(savedAt));
  if (expired) {
    await storageSet({ [VT_API_KEY]: '', [VT_API_KEY_SAVED_AT]: 0 });
    invalidateVtStatusCache();
    return { hasKey: false, key: '' };
  }
  return { hasKey: !!key, key: key || '' };
}

/** Anahtar yok uyarısını günceller. */
export function applyNoKeyHint(hasKey: boolean): void {
  if (dom.noKeyHint) {
    dom.noKeyHint.hidden = hasKey;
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
  key: string,
  force: boolean,
): cache is VtStatusCache {
  return (
    !force &&
    !!cache &&
    cache.apiKey === key &&
    cache.connOk &&
    Date.now() - cache.fetchedAt < VT_STATUS_CACHE_TTL_MS
  );
}

/** Kota ipucunu günceller; önbellek taze ise ağ çağrısı yapmaz. */
export async function refreshVtQuotaHint(force = false): Promise<void> {
  if (!dom.vtQuotaHint) {
    return;
  }
  const { hasKey, key } = await loadVtApiKeyState();
  if (!hasKey) {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
    return;
  }
  if (
    !force &&
    vtStatusCache &&
    vtStatusCache.apiKey === key &&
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
        apiKey: key,
        fetchedAt: Date.now(),
        connOk: true,
        quota,
      };
    } else if (vtStatusCache && vtStatusCache.apiKey === key) {
      vtStatusCache = { ...vtStatusCache, quota, fetchedAt: Date.now() };
    }
  } catch {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
  }
}

/** API anahtarı varsa bağlantı durumunu ve kotayı tek akışta günceller. */
export async function refreshVtConnectionUi(force = false): Promise<void> {
  const { hasKey, key } = await loadVtApiKeyState();
  applyNoKeyHint(hasKey);
  if (!dom.connStatus) {
    return;
  }
  if (!hasKey) {
    dom.connStatus.hidden = true;
    dom.connStatus.textContent = '';
    dom.connStatus.className = 'conn-status';
    if (dom.vtQuotaHint) {
      dom.vtQuotaHint.hidden = true;
    }
    invalidateVtStatusCache();
    return;
  }
  if (shouldReuseVtStatusCache(vtStatusCache, key, force)) {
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
        apiKey: key,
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
      apiKey: key,
      fetchedAt: Date.now(),
      connOk,
      quota,
    };
    applyCachedVtStatus(vtStatusCache);
  } catch {
    applyConnStatusToDom(false);
    if (dom.vtQuotaHint) {
      dom.vtQuotaHint.hidden = true;
      dom.vtQuotaHint.textContent = '';
    }
  }
}
