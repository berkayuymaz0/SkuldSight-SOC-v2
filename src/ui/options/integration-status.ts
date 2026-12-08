// Options — entegrasyon bağlantı durumu, kota ve sekme uyarı rozeti.
// ADR-012: raw key material UI'da storageGet edilmez — HAS_API_KEY + test mesajları.

import { sendMessage } from '@/messaging/protocol';

import { dom } from './state';
import { t } from './settings';

export type IntegrationHealth = 'not_configured' | 'expired' | 'checking' | 'ok' | 'bad';

interface IntegrationSnapshot {
  health: IntegrationHealth;
  detail?: string;
}

let vtSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let abuseSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let urlscanSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let otxSnapshot: IntegrationSnapshot = { health: 'not_configured' };
let abusechSnapshot: IntegrationSnapshot = { health: 'not_configured' };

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

function peerNeedsAlert(health: IntegrationHealth): boolean {
  return health === 'expired' || health === 'bad';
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
  const abuseNeeds = peerNeedsAlert(abuseSnapshot.health);
  const urlscanNeeds = peerNeedsAlert(urlscanSnapshot.health);
  const otxNeeds = peerNeedsAlert(otxSnapshot.health);
  const abusechNeeds = peerNeedsAlert(abusechSnapshot.health);
  btn.classList.toggle(
    'has-tab-alert',
    vtNeeds || abuseNeeds || urlscanNeeds || otxNeeds || abusechNeeds,
  );
}

/** OTX panel status → Integrations tab badge. */
export function setOtxIntegrationHealth(health: IntegrationHealth): void {
  otxSnapshot = { health };
  updateIntegrationTabBadge();
}

/** abuse.ch panel status → Integrations tab badge (any source tone). */
export function setAbusechIntegrationHealth(health: IntegrationHealth): void {
  abusechSnapshot = { health };
  updateIntegrationTabBadge();
}

export function isVtConnectionOk(): boolean {
  return vtSnapshot.health === 'ok';
}

/** VirusTotal entegrasyon durumunu kontrol eder ve UI'ya yazar. */
export async function refreshVtIntegrationStatus(apiKeyOverride?: string): Promise<void> {
  const override = String(apiKeyOverride || dom.apiKey?.value || '').trim();
  if (!override) {
    const presence = await sendMessage('HAS_API_KEY', { integrationId: 'vt' });
    if (!presence?.hasKey) {
      if (presence?.expired) {
        vtSnapshot = { health: 'expired' };
        applyStatusEl(dom.vtIntegrationStatus, 'expired', t('optStatusKeyExpired'));
      } else {
        vtSnapshot = { health: 'not_configured' };
        applyStatusEl(dom.vtIntegrationStatus, 'not_configured', t('optStatusNotConfigured'));
      }
      applyQuotaHint('');
      updateIntegrationTabBadge();
      return;
    }
  }

  vtSnapshot = { health: 'checking' };
  applyStatusEl(dom.vtIntegrationStatus, 'checking', t('popupConnChecking'));
  applyQuotaHint('');

  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'vt',
      ...(override ? { apiKey: override } : {}),
    });
    if (!res?.ok) {
      vtSnapshot = { health: 'bad', detail: res?.detail };
      const msg =
        res?.error === 'unauthorized'
          ? t('optTestErrUnauthorized')
          : res?.error === 'no_api_key'
            ? t('optStatusNotConfigured')
            : res?.detail
              ? String(res.detail).slice(0, 120)
              : t('popupConnFail');
      if (res?.error === 'no_api_key') {
        vtSnapshot = { health: 'not_configured' };
        applyStatusEl(dom.vtIntegrationStatus, 'not_configured', msg);
      } else {
        applyStatusEl(dom.vtIntegrationStatus, 'bad', msg);
      }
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
      const q = await sendMessage('GET_VT_QUOTAS', override ? { apiKey: override } : undefined);
      if (q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
        const remaining = q.daily.remaining ?? 0;
        const allowed = q.daily.allowed ?? 0;
        applyQuotaHint(
          t('vtQuotaDaily', { remaining, allowed }),
          remaining <= Math.max(1, Math.floor(allowed * 0.1)),
        );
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
  const override = String(apiKeyOverride || dom.abuseApiKey?.value || '').trim();
  if (!override) {
    const presence = await sendMessage('HAS_API_KEY', { integrationId: 'abuse' });
    if (!presence?.hasKey) {
      if (presence?.expired) {
        abuseSnapshot = { health: 'expired' };
        applyStatusEl(dom.abuseIntegrationStatus, 'expired', t('optStatusKeyExpired'));
      } else {
        abuseSnapshot = { health: 'not_configured' };
        applyStatusEl(dom.abuseIntegrationStatus, 'not_configured', t('optStatusAbuseOptional'));
      }
      updateIntegrationTabBadge();
      return;
    }
  }

  abuseSnapshot = { health: 'checking' };
  applyStatusEl(dom.abuseIntegrationStatus, 'checking', t('popupConnChecking'));

  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'abuse',
      ...(override ? { apiKey: override } : {}),
    });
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

/** URLScan.io durumunu presence-only yeniler; yalnız override/explicit test API çağrısı yapar. */
export async function refreshUrlscanIntegrationStatus(apiKeyOverride?: string): Promise<void> {
  const override = String(apiKeyOverride || dom.urlscanApiKey?.value || '').trim();
  if (!override) {
    const presence = await sendMessage('HAS_API_KEY', { integrationId: 'urlscan' });
    if (!presence?.hasKey) {
      if (presence?.expired) {
        urlscanSnapshot = { health: 'expired' };
        applyStatusEl(dom.urlscanIntegrationStatus, 'expired', t('optStatusKeyExpired'));
      } else {
        urlscanSnapshot = { health: 'not_configured' };
        applyStatusEl(
          dom.urlscanIntegrationStatus,
          'not_configured',
          t('optStatusUrlscanOptional'),
        );
      }
      updateIntegrationTabBadge();
      return;
    }
    urlscanSnapshot = { health: 'ok' };
    applyStatusEl(dom.urlscanIntegrationStatus, 'ok', t('optStatusConfiguredTestOnDemand'));
    updateIntegrationTabBadge();
    return;
  }

  urlscanSnapshot = { health: 'checking' };
  applyStatusEl(dom.urlscanIntegrationStatus, 'checking', t('popupConnChecking'));
  try {
    const result = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'urlscan',
      apiKey: override,
    });
    finalizeUrlscanTestResult(result);
  } catch {
    finalizeUrlscanTestResult(null);
  }
}

export function finalizeUrlscanTestResult(
  result: { ok?: boolean; detail?: string } | null,
): void {
  if (!result?.ok) {
    urlscanSnapshot = { health: 'bad', detail: result?.detail };
    const message = result?.detail
      ? String(result.detail).slice(0, 120)
      : t('toastUrlscanTestFail');
    applyStatusEl(dom.urlscanIntegrationStatus, 'bad', message);
    updateIntegrationTabBadge();
    return;
  }
  urlscanSnapshot = { health: 'ok' };
  applyStatusEl(dom.urlscanIntegrationStatus, 'ok', t('toastUrlscanTestOk'));
  updateIntegrationTabBadge();
}

/** Sayfa yüklenince key durumlarını paralel yeniler. */
export async function refreshAllIntegrationStatuses(): Promise<void> {
  await Promise.all([
    refreshVtIntegrationStatus(),
    refreshAbuseIntegrationStatus(),
    refreshUrlscanIntegrationStatus(),
  ]);
}
