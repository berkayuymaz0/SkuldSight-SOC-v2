// Options ayar formları — VT ve AbuseIPDB API anahtarları.

import { sendMessage } from '@/messaging/protocol';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import { storageSet } from '@/shared/storage-gateway';
import { isApiKeyExpired } from '@/shared/core';

import { dom } from '../state';
import {
  finalizeAbuseTestResult,
  finalizeVtTestResult,
} from '../integration-status';
import { notifySetupChecklistRefresh } from '../onboarding';
import { setButtonBusy, showToast, t } from './shared';

/** VT ve Abuse API anahtarlarını storage'dan forma yükler; süresi dolmuşları temizler. */
export async function loadStoredApiKeys(data: Record<string, unknown>): Promise<void> {
  if (data[VT_API_KEY] && !isApiKeyExpired(data[VT_API_KEY_SAVED_AT])) {
    if (dom.apiKey) {
      dom.apiKey.value = String(data[VT_API_KEY]);
    }
  } else if (data[VT_API_KEY] && isApiKeyExpired(data[VT_API_KEY_SAVED_AT])) {
    await storageSet({ [VT_API_KEY]: '', [VT_API_KEY_SAVED_AT]: 0 });
  }

  if (dom.abuseApiKey) {
    if (data[ABUSE_API_KEY] && !isApiKeyExpired(data[ABUSE_API_KEY_SAVED_AT])) {
      dom.abuseApiKey.value = String(data[ABUSE_API_KEY]);
    } else if (data[ABUSE_API_KEY] && isApiKeyExpired(data[ABUSE_API_KEY_SAVED_AT])) {
      await storageSet({ [ABUSE_API_KEY]: '', [ABUSE_API_KEY_SAVED_AT]: 0 });
    }
  }
}
/** VT API anahtarını test eder; başarıda kota bilgisini toast ile gösterir. */
export async function testVtConnection(apiKey: string): Promise<void> {
  setButtonBusy(dom.btnTestApi, true);
  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'vt', apiKey });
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
        const q = await sendMessage('GET_VT_QUOTAS', { apiKey });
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
      await finalizeVtTestResult(apiKey, res);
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
    await finalizeVtTestResult(apiKey, res);
    notifySetupChecklistRefresh();
  } catch (err) {
    showToast(`${t('toastTestFail')}: ${String(err)}`);
    await finalizeVtTestResult(apiKey, null);
  } finally {
    setButtonBusy(dom.btnTestApi, false);
  }
}
/** AbuseIPDB API anahtarını test isteği ile doğrular. */
export async function testAbuseConnection(apiKey: string): Promise<void> {
  setButtonBusy(dom.btnTestAbuseApi, true);
  try {
    const res = await sendMessage('TEST_INTEGRATION_CONNECTION', { integrationId: 'abuse', apiKey });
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
