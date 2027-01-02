// VirusTotal kota ve bağlantı testi sonuçları için popup açılış önbelleği.
// ADR-012: raw API key asla storageGet ile okunmaz — yalnızca HAS_API_KEY presence.

import { t } from '@/i18n';
import { KEY_EXPIRY_WARNING_DAYS, KEY_OWNERS, keyDaysLeft } from '@/shared/integrations/key-owners';
import { DEFAULT_API_KEY_TTL_DAYS, normalizeApiKeyTtlDays } from '@/shared/core';
import { API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';
import { storageGet } from '@/shared/storage-gateway';
import { isVtQuotaLow } from '@/shared/vt-quota';
import { dom, popupState } from '@/ui/popup/state';

import { logPopupError } from './safe-log';
import { sendToBackground } from './messaging';
import { clearVtQuotaHintParts, setVtQuotaHintParts } from './quota-hint-combine';

export const VT_STATUS_CACHE_TTL_MS = 5 * 60 * 1000;

/** Numbers, not text: the hint is worded on display, in the language of the moment. */
interface VtQuotaSnapshot {
  daily?: { allowed: number; remaining: number };
  monthly?: { allowed: number; remaining: number };
}

interface VtStatusCache {
  hasKey: boolean;
  fetchedAt: number;
  connOk: boolean;
  /** Error code of the failed test. */
  error?: string;
  quota: VtQuotaSnapshot | null;
}

let vtStatusCache: VtStatusCache | null = null;

export function invalidateVtStatusCache(): void {
  vtStatusCache = null;
}

/** VT key presence is informational; independent providers may still scan. */
export function syncScanButtonKeyGate(): void {
  if (!dom.btnScan) {
    return;
  }
  if (dom.btnScan.getAttribute('aria-busy') === 'true') {
    return;
  }
  dom.btnScan.disabled = false;
  if (dom.btnScan.getAttribute('aria-describedby') === 'no-key-hint') {
    dom.btnScan.removeAttribute('aria-describedby');
  }
  dom.btnScan.removeAttribute('title');
}

function applyVtQuotaToDom(quota: VtQuotaSnapshot | null): void {
  if (!quota) {
    clearVtQuotaHintParts();
    return;
  }
  const parts: string[] = [];
  if (quota.daily) {
    parts.push(
      t('vtQuotaDaily', { remaining: quota.daily.remaining, allowed: quota.daily.allowed }),
    );
  }
  if (quota.monthly) {
    parts.push(
      t('vtQuotaMonthly', { remaining: quota.monthly.remaining, allowed: quota.monthly.allowed }),
    );
  }
  setVtQuotaHintParts(
    parts,
    !!quota.daily && isVtQuotaLow(quota.daily.remaining, quota.daily.allowed),
  );
}

/** A refused key needs a new key; anything else is a matter of the network or the service. */
const connFailKey = (error?: string): string =>
  error === 'unauthorized' ? 'popupConnRejected' : error === 'http_429' ? 'popupConnLimited' : 'popupConnFail';

function applyConnStatusToDom(connOk: boolean | 'checking', error?: string): void {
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
    dom.connStatus.dataset.failKey = connFailKey(error);
    dom.connStatus.textContent = t(connFailKey(error));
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
  const daily = res.daily && res.daily.allowed > 0 ? res.daily : undefined;
  const monthly = res.monthly && res.monthly.allowed > 0 ? res.monthly : undefined;
  return daily || monthly ? { daily, monthly } : null;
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
    logPopupError('popup:hasApiKey', err);
    // Unknown — do not pretend "no key" (applyNoKeyHint would show a false config error).
    return { hasKey: true, expired: false };
  }
}

/** Anahtar yok / süresi dolmuş uyarısını günceller. */
export function applyNoKeyHint(hasKey: boolean, expired = false, ttlDays?: number): void {
  popupState.vtKeyReady = hasKey && !expired;
  syncScanButtonKeyGate();
  if (!dom.noKeyHint) {
    return;
  }
  dom.noKeyHint.dataset.tab = 'vt';
  const label = dom.noKeyHint.querySelector<HTMLElement>('span');
  if (expired) {
    const days = ttlDays ?? DEFAULT_API_KEY_TTL_DAYS;
    const text = t('errorVtKeyExpired', { days });
    dom.noKeyHint.hidden = false;
    if (label) {
      label.setAttribute('data-i18n', 'errorVtKeyExpired');
      label.textContent = text;
    } else {
      dom.noKeyHint.textContent = text;
    }
    return;
  }
  if (hasKey) {
    dom.noKeyHint.hidden = true;
    void warnAboutExpiringKeys();
    return;
  }
  dom.noKeyHint.hidden = false;
  if (label) {
    label.setAttribute('data-i18n', 'noVtApiKey');
    label.textContent = t('noVtApiKey');
  } else {
    dom.noKeyHint.textContent = t('noVtApiKey');
  }
}

/** In the last days a saved key is named here, before scans start to miss that source. */
async function warnAboutExpiringKeys(): Promise<void> {
  const soon = (
    await Promise.all(
      KEY_OWNERS.map(async (owner) => {
        const res = await sendToBackground<{ expiresAt?: number }>('HAS_API_KEY', { integrationId: owner.id }).catch(() => null);
        return { ...owner, days: res?.expiresAt ? keyDaysLeft(res.expiresAt) : Infinity };
      }),
    )
  ).filter(({ days }) => days <= KEY_EXPIRY_WARNING_DAYS);
  const label = dom.noKeyHint?.querySelector<HTMLElement>('span');
  // A missing or expired VirusTotal key found meanwhile matters more.
  if (!soon.length || !dom.noKeyHint || !label || !popupState.vtKeyReady) {
    return;
  }
  // The number belongs to the text, so a language change writes it again through this function.
  label.removeAttribute('data-i18n');
  label.textContent = t('keyExpiresSoon', {
    keys: soon.map(({ nameKey }) => t(nameKey)).join(', '),
    days: Math.min(...soon.map(({ days }) => days)),
  });
  dom.noKeyHint.dataset.tab = soon[0]!.tab;
  dom.noKeyHint.hidden = false;
}

function deriveConnOk(
  connRes: { ok?: boolean } | null | undefined,
  quotaRes: { ok?: boolean } | null | undefined,
): boolean {
  return !!(connRes?.ok || quotaRes?.ok);
}

function applyCachedVtStatus(cache: VtStatusCache): void {
  applyVtQuotaToDom(cache.quota);
  applyConnStatusToDom(cache.connOk, cache.error);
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
  if (!dom.scanQuotaHint) {
    return;
  }
  const { hasKey } = await loadVtApiKeyState();
  if (!hasKey) {
    clearVtQuotaHintParts();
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
    logPopupError('popup:vtQuota', err);
    clearVtQuotaHintParts();
  }
}

/** API anahtarı varsa bağlantı durumunu ve kotayı tek akışta günceller. */
export async function refreshVtConnectionUi(force = false): Promise<void> {
  const [{ hasKey, expired }, ttlData] = await Promise.all([
    loadVtApiKeyState(),
    storageGet([API_KEY_TTL_DAYS_KEY]),
  ]);
  applyNoKeyHint(
    hasKey,
    expired,
    normalizeApiKeyTtlDays(ttlData[API_KEY_TTL_DAYS_KEY]),
  );
  if (!dom.connStatus) {
    return;
  }
  if (!hasKey || expired) {
    dom.connStatus.hidden = true;
    dom.connStatus.textContent = '';
    dom.connStatus.className = 'conn-status';
    clearVtQuotaHintParts();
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
      sendToBackground<{ ok?: boolean; error?: string }>('TEST_INTEGRATION_CONNECTION', {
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
      error: connRes?.error,
      quota,
    };
    applyCachedVtStatus(vtStatusCache);
  } catch (err) {
    logPopupError('popup:vtConn', err);
    applyConnStatusToDom(false);
    clearVtQuotaHintParts();
  }
}
