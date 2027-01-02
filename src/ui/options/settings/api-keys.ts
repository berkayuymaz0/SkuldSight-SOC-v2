// Options ayar formları — VT ve AbuseIPDB API anahtarları (SW-only vault via messaging).

import { sendMessage } from '@/messaging/protocol';
import { loadAbusechApiKeys } from '../integrations/abusech';
import { loadOtxApiKey } from '../integrations/otx';
import type { VaultIntegrationId } from '@/shared/integrations/catalog';

import { dom } from '../state';
import {
  connectionErrorText,
  showConnectionTestResult,
  vtAccountText,
  type ConnectionTestResult,
} from '../integration-status';
import { refreshApiKeyVisibilityToggles, setKeyPlaceholder } from '../key-visibility';
import { setButtonBusy, showToast, t } from './shared';

/**
 * Presence-only load — raw keys never leave the service worker (ADR-012).
 * Password fields stay empty; placeholder shows when a key is stored.
 */
export async function loadStoredApiKeys(opts?: { preserveDraft?: boolean }): Promise<void> {
  const preserveDraft = opts?.preserveDraft === true;
  const fields = [
    { id: 'vt', el: dom.apiKey, saved: 'optApiKeySavedPlaceholder', none: 'optApiKeyPlaceholder' },
    { id: 'abuse', el: dom.abuseApiKey, saved: 'optAbuseApiKeySavedPlaceholder', none: 'optAbuseApiKeyPlaceholder' },
    { id: 'urlscan', el: dom.urlscanApiKey, saved: 'optUrlscanApiKeySavedPlaceholder', none: 'optUrlscanApiKeyPlaceholder' },
  ] as const;
  await Promise.all(
    fields.map(async ({ id, el, saved, none }) => {
      const presence = await sendMessage('HAS_API_KEY', { integrationId: id });
      if (!el) return;
      if (!preserveDraft || !el.value.trim()) {
        el.value = '';
      }
      setKeyPlaceholder(el, presence?.hasKey ? saved : none);
    }),
  );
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

type TestedId = 'vt' | 'abuse' | 'urlscan';

/** Tests the typed key, or the saved one when the field is empty, and reports the outcome. */
async function testConnection(
  id: TestedId,
  apiKey: string,
  button: HTMLButtonElement | null,
  texts: { ok: string; fail: string },
  okDetail?: (res: ConnectionTestResult, override: string) => Promise<string>,
): Promise<void> {
  const override = String(apiKey || '').trim();
  setButtonBusy(button, true);
  try {
    let res: ConnectionTestResult = null;
    try {
      res = await sendMessage('TEST_INTEGRATION_CONNECTION', {
        integrationId: id,
        ...(override ? { apiKey: override } : {}),
      });
    } catch (err) {
      console.error('[SkuldSight:options:connectionTest]', err instanceof Error ? err.name : 'Error');
    }
    showConnectionTestResult(id, res, !!override);
    if (res?.ok) {
      const detail = (await okDetail?.(res, override)) ?? '';
      if (override) showToast(t('optStatusDraftOk') + detail, 'warn');
      else showToast(t(texts.ok) + detail);
    } else if (res?.error === 'no_api_key') {
      showToast(t('optTestErrNoKey'), 'warn');
    } else {
      const reason = connectionErrorText(id, res);
      const fail = t(texts.fail);
      showToast(reason.startsWith(fail) ? reason : `${fail}: ${reason}`, 'error');
    }
  } finally {
    setButtonBusy(button, false);
  }
}

async function vtOkDetail(res: ConnectionTestResult, override: string): Promise<string> {
  const account = vtAccountText(res);
  let detail = account ? `: ${account}` : '';
  try {
    const q = await sendMessage('GET_VT_QUOTAS', override ? { apiKey: override } : undefined);
    if (q?.ok && q.daily && (q.daily.allowed ?? 0) > 0) {
      detail += ` · ${t('vtQuotaDaily', {
        remaining: q.daily.remaining ?? 0,
        allowed: q.daily.allowed ?? 0,
      })}`;
    }
  } catch {
    // quota fetch is optional
  }
  return detail;
}

/** VT API anahtarını test eder; başarıda kota bilgisini toast ile gösterir. */
export function testVtConnection(apiKey: string): Promise<void> {
  return testConnection('vt', apiKey, dom.btnTestApi, { ok: 'toastTestOk', fail: 'toastTestFail' }, vtOkDetail);
}

/** AbuseIPDB API anahtarını test isteği ile doğrular. */
export function testAbuseConnection(apiKey: string): Promise<void> {
  return testConnection('abuse', apiKey, dom.btnTestAbuseApi, {
    ok: 'toastAbuseTestOk',
    fail: 'toastAbuseTestFail',
  });
}

/** URLScan.io API anahtarını küçük bir tarihsel arama ile doğrular. */
export function testUrlscanConnection(apiKey: string): Promise<void> {
  return testConnection('urlscan', apiKey, dom.btnTestUrlscanApi, {
    ok: 'toastUrlscanTestOk',
    fail: 'toastUrlscanTestFail',
  });
}
