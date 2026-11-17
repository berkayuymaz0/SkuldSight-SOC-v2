// Options ayar formları — VT ve AbuseIPDB API anahtarları (SW-only vault via messaging).

import { sendMessage } from '@/messaging/protocol';
import { loadAbusechApiKeys } from '../integrations/abusech';
import { loadOtxApiKey } from '../integrations/otx';
import type { VaultIntegrationId } from '@/shared/integrations/catalog';

import { dom } from '../state';
import {
  finalizeAbuseTestResult,
  finalizeUrlscanTestResult,
  finalizeVtTestResult,
} from '../integration-status';
import { notifySetupChecklistRefresh } from '../onboarding';
import { refreshApiKeyVisibilityToggles } from '../key-visibility';
import { setButtonBusy, showToast, t } from './shared';

/**
 * Presence-only load — raw keys never leave the service worker (ADR-012).
 * Password fields stay empty; placeholder shows when a key is stored.
 */
export async function loadStoredApiKeys(opts?: { preserveDraft?: boolean }): Promise<void> {
  const preserveDraft = opts?.preserveDraft === true;
  const [vt, abuse, urlscan] = await Promise.all([
    sendMessage('HAS_API_KEY', { integrationId: 'vt' }),
    sendMessage('HAS_API_KEY', { integrationId: 'abuse' }),
    sendMessage('HAS_API_KEY', { integrationId: 'urlscan' }),
  ]);
  if (dom.apiKey) {
    if (!preserveDraft || !dom.apiKey.value.trim()) {
      dom.apiKey.value = '';
    }
    dom.apiKey.placeholder = vt?.hasKey
      ? t('optApiKeySavedPlaceholder')
      : t('optApiKeyPlaceholder');
  }
  if (dom.abuseApiKey) {
    if (!preserveDraft || !dom.abuseApiKey.value.trim()) {
      dom.abuseApiKey.value = '';
    }
    dom.abuseApiKey.placeholder = abuse?.hasKey
      ? t('optAbuseApiKeySavedPlaceholder')
      : t('optAbuseApiKeyPlaceholder');
  }
  if (dom.urlscanApiKey) {
    if (!preserveDraft || !dom.urlscanApiKey.value.trim()) {
      dom.urlscanApiKey.value = '';
    }
    dom.urlscanApiKey.placeholder = urlscan?.hasKey
      ? t('optUrlscanApiKeySavedPlaceholder')
      : t('optUrlscanApiKeyPlaceholder');
  }
  refreshApiKeyVisibilityToggles();
  await loadAbusechApiKeys(preserveDraft);
  await loadOtxApiKey(preserveDraft);
}

export type SaveApiKeyResult = 'saved' | 'noop' | 'cleared';

/**
 * Persist VT/Abuse key via SW.
 * Empty submit with an existing vault key is a no-op (does not clear).
 * Use clearApiKeyViaSw / Clear control for revoke.
 */
export async function saveApiKeyViaSw(
  integrationId: VaultIntegrationId,
  apiKey: string,
): Promise<SaveApiKeyResult> {
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) {
    return 'noop';
  }
  await sendMessage('SAVE_API_KEY', { integrationId, apiKey: trimmed });
  return 'saved';
}

export async function clearApiKeyViaSw(integrationId: VaultIntegrationId): Promise<void> {
  await sendMessage('CLEAR_API_KEY', { integrationId });
}

/** VT API anahtarını test eder; başarıda kota bilgisini toast ile gösterir. */
export async function testVtConnection(apiKey: string): Promise<void> {
  setButtonBusy(dom.btnTestApi, true);
  try {
    const override = String(apiKey || '').trim();
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'vt',
      ...(override ? { apiKey: override } : {}),
    });
    if (!res) {
      showToast(t('toastTestFail'));
      return;
    }
    if (res.ok) {
      let okMsg = t('toastTestOk');
      if (res.username) {
        okMsg += `: ${res.username}`;
      }
      try {
        const q = await sendMessage('GET_VT_QUOTAS', override ? { apiKey: override } : undefined);
        if (q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
          okMsg += ` · ${t('vtQuotaDaily', {
            remaining: q.daily.remaining ?? 0,
            allowed: q.daily.allowed ?? 0,
          })}`;
        }
      } catch {
        // quota fetch is optional
      }
      showToast(okMsg);
      await finalizeVtTestResult(override || 'saved', res);
      notifySetupChecklistRefresh();
      return;
    }
    const code = res.error || '';
    if (code === 'no_api_key') {
      showToast(t('optTestErrNoKey'));
    } else if (code === 'unauthorized') {
      showToast(t('optTestErrUnauthorized'));
    } else if (res.detail) {
      showToast(`${t('toastTestFail')}: ${String(res.detail).slice(0, 140)}`);
    } else {
      showToast(t('toastTestFail'));
    }
    await finalizeVtTestResult(override || 'saved', res);
    notifySetupChecklistRefresh();
  } catch (err) {
    showToast(`${t('toastTestFail')}: ${String(err)}`);
    await finalizeVtTestResult('', null);
  } finally {
    setButtonBusy(dom.btnTestApi, false);
  }
}

/** AbuseIPDB API anahtarını test isteği ile doğrular. */
export async function testAbuseConnection(apiKey: string): Promise<void> {
  setButtonBusy(dom.btnTestAbuseApi, true);
  try {
    const override = String(apiKey || '').trim();
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'abuse',
      ...(override ? { apiKey: override } : {}),
    });
    if (!res?.ok) {
      const detail = res?.detail ? `: ${res.detail}` : '';
      showToast(`${t('toastAbuseTestFail')}${detail}`);
      finalizeAbuseTestResult(res);
      notifySetupChecklistRefresh();
      return;
    }
    showToast(t('toastAbuseTestOk'));
    finalizeAbuseTestResult(res);
    notifySetupChecklistRefresh();
  } catch (err) {
    showToast(`${t('toastAbuseTestFail')}: ${String(err)}`);
    finalizeAbuseTestResult(null);
  } finally {
    setButtonBusy(dom.btnTestAbuseApi, false);
  }
}

/** URLScan.io API anahtarını küçük bir tarihsel arama ile doğrular. */
export async function testUrlscanConnection(apiKey: string): Promise<void> {
  setButtonBusy(dom.btnTestUrlscanApi, true);
  try {
    const override = String(apiKey || '').trim();
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
      integrationId: 'urlscan',
      ...(override ? { apiKey: override } : {}),
    });
    if (!res?.ok) {
      const detail = res?.detail ? `: ${String(res.detail).slice(0, 140)}` : '';
      showToast(`${t('toastUrlscanTestFail')}${detail}`);
      finalizeUrlscanTestResult(res);
      return;
    }
    showToast(t('toastUrlscanTestOk'));
    finalizeUrlscanTestResult(res);
  } catch (error) {
    showToast(`${t('toastUrlscanTestFail')}: ${String(error)}`);
    finalizeUrlscanTestResult(null);
  } finally {
    setButtonBusy(dom.btnTestUrlscanApi, false);
  }
}
