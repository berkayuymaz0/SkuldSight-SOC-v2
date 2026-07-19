// Options — entegrasyon bağlantı durumu, kota ve sekme uyarı rozeti.

import { sendMessage } from '@/messaging/protocol';
import { isApiKeyExpired } from '@/shared/core';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import { storageGet } from '@/shared/storage-gateway';

import { dom } from './state';
import { t } from './settings';

export type IntegrationHealth = 'not_configured' | 'expired' | 'checking' | 'ok' | 'bad';

interface IntegrationSnapshot {
  health: IntegrationHealth;
  detail?: string;
}

let vtSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let abuseSnapshot: IntegrationSnapshot = { health: 'not_configured' };

function applyStatusEl(
  el: HTMLElement | null,
  health: IntegrationHealth,
  text: string,
): void {
  if (!el) {
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.className = 'conn-status';
  if (health === 'checking') {
    el.classList.add('conn-status-checking');
  } else if (health === 'ok') {
    el.classList.add('conn-status-ok');
  } else if (health === 'expired') {
    el.classList.add('conn-status-warn');
  } else if (health === 'bad') {
    el.classList.add('conn-status-bad');
  } else {
    el.classList.add('conn-status-muted');
  }
}

function applyQuotaHint(text: string, low = false): void {
  if (!dom.vtQuotaHint) {
    return;
  }
  if (!text) {
    dom.vtQuotaHint.hidden = true;
    dom.vtQuotaHint.textContent = '';
    dom.vtQuotaHint.classList.remove('is-quota-low');
    return;
  }
  dom.vtQuotaHint.hidden = false;
  dom.vtQuotaHint.textContent = text;
  dom.vtQuotaHint.classList.toggle('is-quota-low', low);
  if (low) {
    dom.vtQuotaHint.title = t('vtQuotaLowWarning');
  } else {
    dom.vtQuotaHint.removeAttribute('title');
  }
}

/** Entegrasyonlar sekmesindeki uyarı rozetini günceller. */
export function updateIntegrationTabBadge(): void {
  const btn = dom.tabIntegrations;
  if (!btn) {
    return;
  }
  const vtNeeds =
    vtSnapshot.health === 'not_configured' ||
    vtSnapshot.health === 'expired' ||
    vtSnapshot.health === 'bad';
  const abuseNeeds =
    abuseSnapshot.health === 'expired' || abuseSnapshot.health === 'bad';
  btn.classList.toggle('has-tab-alert', vtNeeds || abuseNeeds);
}

export function getVtIntegrationHealth(): IntegrationHealth {
  return vtSnapshot.health;
}

export function getAbuseIntegrationHealth(): IntegrationHealth {
  return abuseSnapshot.health;
}

export function isVtConnectionOk(): boolean {
  return vtSnapshot.health === 'ok';
}

/** VirusTotal entegrasyon durumunu kontrol eder ve UI'ya yazar. */
export async function refreshVtIntegrationStatus(apiKeyOverride?: string): Promise<void> {
  const data = await storageGet([VT_API_KEY, VT_API_KEY_SAVED_AT]);
  const storedKey = String(data[VT_API_KEY] || '').trim();
  const apiKey = (apiKeyOverride ?? dom.apiKey?.value ?? storedKey).trim();

  if (!apiKey) {
    vtSnapshot = { health: 'not_configured' };
    applyStatusEl(dom.vtIntegrationStatus, 'not_configured', t('optStatusNotConfigured'));
    applyQuotaHint('');
    updateIntegrationTabBadge();
    return;
  }

  if (isApiKeyExpired(data[VT_API_KEY_SAVED_AT]) && apiKey === storedKey) {
    vtSnapshot = { health: 'expired' };
    applyStatusEl(dom.vtIntegrationStatus, 'expired', t('optStatusKeyExpired'));
    applyQuotaHint('');
    updateIntegrationTabBadge();
    return;
  }

  vtSnapshot = { health: 'checking' };
  applyStatusEl(dom.vtIntegrationStatus, 'checking', t('popupConnChecking'));
  applyQuotaHint('');

  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'vt', apiKey });
    if (!res?.ok) {
      vtSnapshot = { health: 'bad', detail: res?.detail };
      const msg =
        res?.error === 'unauthorized'
          ? t('optTestErrUnauthorized')
          : res?.detail
            ? String(res.detail).slice(0, 120)
            : t('popupConnFail');
      applyStatusEl(dom.vtIntegrationStatus, 'bad', msg);
      updateIntegrationTabBadge();
      return;
    }

    vtSnapshot = { health: 'ok' };
    let statusText = t('popupConnOk');
    if (res.username) {
      statusText += ` · ${res.username}`;
    }
    applyStatusEl(dom.vtIntegrationStatus, 'ok', statusText);

    try {
      const q = await sendMessage('GET_VT_QUOTAS', { apiKey });
      if (q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
        const remaining = q.daily.remaining ?? 0;
        const allowed = q.daily.allowed ?? 0;
        applyQuotaHint(t('vtQuotaDaily', { remaining, allowed }), remaining <= Math.max(1, Math.floor(allowed * 0.1)));
      }
    } catch {
      // optional
    }
  } catch {
    vtSnapshot = { health: 'bad' };
    applyStatusEl(dom.vtIntegrationStatus, 'bad', t('popupConnFail'));
  }

  updateIntegrationTabBadge();
}

/** AbuseIPDB entegrasyon durumunu kontrol eder ve UI'ya yazar. */
export async function refreshAbuseIntegrationStatus(apiKeyOverride?: string): Promise<void> {
  const data = await storageGet([ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT]);
  const storedKey = String(data[ABUSE_API_KEY] || '').trim();
  const apiKey = (apiKeyOverride ?? dom.abuseApiKey?.value ?? storedKey).trim();

  if (!apiKey) {
    abuseSnapshot = { health: 'not_configured' };
    applyStatusEl(dom.abuseIntegrationStatus, 'not_configured', t('optStatusAbuseOptional'));
    updateIntegrationTabBadge();
    return;
  }

  if (isApiKeyExpired(data[ABUSE_API_KEY_SAVED_AT]) && apiKey === storedKey) {
    abuseSnapshot = { health: 'expired' };
    applyStatusEl(dom.abuseIntegrationStatus, 'expired', t('optStatusKeyExpired'));
    updateIntegrationTabBadge();
    return;
  }

  abuseSnapshot = { health: 'checking' };
  applyStatusEl(dom.abuseIntegrationStatus, 'checking', t('popupConnChecking'));

  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'abuse', apiKey });
    if (!res?.ok) {
      abuseSnapshot = { health: 'bad', detail: res?.detail };
      const msg = res?.detail ? String(res.detail).slice(0, 120) : t('toastAbuseTestFail');
      applyStatusEl(dom.abuseIntegrationStatus, 'bad', msg);
      updateIntegrationTabBadge();
      return;
    }
    abuseSnapshot = { health: 'ok' };
    applyStatusEl(dom.abuseIntegrationStatus, 'ok', t('toastAbuseTestOk'));
  } catch {
    abuseSnapshot = { health: 'bad' };
    applyStatusEl(dom.abuseIntegrationStatus, 'bad', t('toastAbuseTestFail'));
  }

  updateIntegrationTabBadge();
}

/** Test sonucunu durum şeridine yansıtır (yeniden test etmez). */
export async function finalizeVtTestResult(
  apiKey: string,
  res: { ok?: boolean; username?: string; detail?: string; error?: string } | null,
): Promise<void> {
  if (!apiKey.trim()) {
    await refreshVtIntegrationStatus();
    return;
  }
  if (!res?.ok) {
    vtSnapshot = { health: 'bad', detail: res?.detail };
    const msg =
      res?.error === 'unauthorized'
        ? t('optTestErrUnauthorized')
        : res?.detail
          ? String(res.detail).slice(0, 120)
          : t('popupConnFail');
    applyStatusEl(dom.vtIntegrationStatus, 'bad', msg);
    applyQuotaHint('');
    updateIntegrationTabBadge();
    return;
  }
  vtSnapshot = { health: 'ok' };
  let statusText = t('popupConnOk');
  if (res.username) {
    statusText += ` · ${res.username}`;
  }
  applyStatusEl(dom.vtIntegrationStatus, 'ok', statusText);
  try {
    const q = await sendMessage('GET_VT_QUOTAS', { apiKey });
    if (q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
      const remaining = q.daily.remaining ?? 0;
      const allowed = q.daily.allowed ?? 0;
      applyQuotaHint(t('vtQuotaDaily', { remaining, allowed }), remaining <= Math.max(1, Math.floor(allowed * 0.1)));
    }
  } catch {
    // optional
  }
  updateIntegrationTabBadge();
}

export function finalizeAbuseTestResult(
  res: { ok?: boolean; detail?: string } | null,
): void {
  if (!res?.ok) {
    abuseSnapshot = { health: 'bad', detail: res?.detail };
    const msg = res?.detail ? String(res.detail).slice(0, 120) : t('toastAbuseTestFail');
    applyStatusEl(dom.abuseIntegrationStatus, 'bad', msg);
    updateIntegrationTabBadge();
    return;
  }
  abuseSnapshot = { health: 'ok' };
  applyStatusEl(dom.abuseIntegrationStatus, 'ok', t('toastAbuseTestOk'));
  updateIntegrationTabBadge();
}

/** Her iki entegrasyon durumunu yeniler. */
export async function refreshAllIntegrationStatus(): Promise<void> {
  await Promise.all([refreshVtIntegrationStatus(), refreshAbuseIntegrationStatus()]);
}
