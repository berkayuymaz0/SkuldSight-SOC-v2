// Scan, bağlantı testi ve UI modu mesaj handler kayıtları.

import type { GetReturnType } from '@webext-core/messaging';

import type { ProtocolMap } from '@/messaging/protocol';
import { ensurePluginsRegistered } from '@/services/integrations/register-all';
import { getPlugin } from '@/services/integrations/registry';
import { detectIoc } from '@/core/ioc/detect';
import { fetchVtQuotas } from '@/services/integrations/vt';
import {
  fetchUrlscanScreenshot,
  getUrlscanScanResult,
  submitUrlscanScan,
} from '@/services/integrations/urlscan';
import { readEnabledMap, requestVtReanalysis, clearScanCache, type VtReanalyzeMessage } from '@/services/scan';
import { broadcastScanCacheCleared } from '@/messaging/broadcast';
import { applyUiMode, openSkuldSightUi } from '@/services/settings/uimode';
import { hasStoredApiKey, saveStoredApiKey } from '@/services/storage';
import { toLookupError } from '@/core/integrations/provider-error';
import { logBackgroundError } from '@/shared/log-background-error';

import type { MessageHandlerRegistrar } from './message-handler-registry';
import {
  INTEGRATION_LOOKUP_TIMEOUT_MS,
  VT_PEER_LOOKUP_TIMEOUT_MS,
} from '@/shared/scan/timeouts';

export function registerScanMessageHandlers(register: MessageHandlerRegistrar): void {
  ensurePluginsRegistered();
  register('VT_REANALYZE', async (data) => {
    try {
      return (await requestVtReanalysis(data as VtReanalyzeMessage)) as GetReturnType<
        ProtocolMap['VT_REANALYZE']
      >;
    } catch (err) {
      logBackgroundError('messages:VT_REANALYZE', err);
      const e = err as { message?: string; errorKey?: string; errorVars?: Record<string, string> };
      return {
        ok: false,
        errorKey: e?.errorKey || 'errorVtReanalyzeFailed',
        error: e?.message ? String(e.message) : 'Reanalyze request failed',
        errorVars: e?.errorVars ?? {},
      } as GetReturnType<ProtocolMap['VT_REANALYZE']>;
    }
  });

  register('GET_VT_QUOTAS', async (data) => {
    const payload = await fetchVtQuotas(data?.apiKey != null ? String(data.apiKey) : '');
    return payload as GetReturnType<ProtocolMap['GET_VT_QUOTAS']>;
  });

  register('TEST_INTEGRATION_CONNECTION', async (data) => {
    const id = String(data.integrationId ?? '').trim();
    const plugin = getPlugin(id);
    if (!plugin?.testConnection) {
      return {
        ok: false,
        error: 'unknown_integration',
        detail: `No testConnection for ${id || '(empty)'}`,
      };
    }
    try {
      return await plugin.testConnection(data.apiKey != null ? String(data.apiKey) : undefined);
    } catch (err) {
      logBackgroundError('messages:TEST_INTEGRATION_CONNECTION', err);
      const e = err as Error;
      return {
        ok: false,
        error: 'exception',
        detail: e?.message ? String(e.message) : 'Test failed',
      };
    }
  });

  register('SAVE_API_KEY', async (data) => {
    await saveStoredApiKey(String(data.integrationId), String(data.apiKey ?? ''));
    const { bumpVaultEpoch } = await import('@/services/settings/integration-settings');
    await bumpVaultEpoch();
    clearScanCache();
    broadcastScanCacheCleared();
    return { ok: true as const };
  });

  register('CLEAR_API_KEY', async (data) => {
    await saveStoredApiKey(String(data.integrationId), '');
    const { bumpVaultEpoch } = await import('@/services/settings/integration-settings');
    await bumpVaultEpoch();
    clearScanCache();
    broadcastScanCacheCleared();
    return { ok: true as const };
  });

  register('SET_INTEGRATION_SETTINGS', async (data) => {
    const { setIntegrationSettings } = await import('@/services/settings/integration-settings');
    await setIntegrationSettings({
      integrationId: String(data.integrationId),
      rateLimit: data.rateLimit,
      enabled: data.enabled,
      extras: data.extras as Record<string, unknown> | undefined,
    });
    return { ok: true as const };
  });

  register('HAS_API_KEY', async (data) => {
    const { hasKey, expired } = await hasStoredApiKey(String(data.integrationId));
    return { ok: true as const, hasKey, expired };
  });

  register('RUN_INTEGRATION_LOOKUP', async (data) => {
    const id = String(data.integrationId ?? '').trim();
    const plugin = getPlugin(id);
    if (!plugin) {
      return {
        ok: false,
        error: 'unknown_integration',
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    }

    // User-initiated single-peer retry must bypass Wave 9 health TTL.
    const { clearProviderDegraded } = await import('@/services/integrations/provider-health');
    clearProviderDegraded(id);

    const enabled = await readEnabledMap();
    if (enabled[id] === false) {
      return {
        ok: false,
        status: 'disabled',
        error: 'disabled',
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    }

    const ioc = String(data.ioc ?? '').trim();
    if (!ioc) {
      return {
        ok: false,
        error: 'missing_ioc',
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    }

    const detected = detectIoc(ioc);
    if (detected.kind === 'unknown') {
      return {
        ok: false,
        error: 'invalid_ioc',
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    }

    const timeoutMs = id === 'vt' ? VT_PEER_LOOKUP_TIMEOUT_MS : INTEGRATION_LOOKUP_TIMEOUT_MS;
    const ac = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      const timeoutErr = new Error('Peer lookup timed out');
      timeoutErr.name = 'TimeoutError';
      ac.abort(timeoutErr);
    }, timeoutMs);
    try {
      // HTTP katmanı zaten throttle ediyor — dış throttle çift kuyruk oluşturur.
      // Promise.race cuts the await even if the plugin ignores AbortSignal.
      const lookup = await Promise.race([
        plugin.lookup({
          detected: { kind: detected.kind, value: detected.value },
          signal: ac.signal,
        }),
        new Promise<never>((_, reject) => {
          const onAbort = () => {
            const reason = ac.signal.reason ?? new Error('Peer lookup timed out');
            reject(reason instanceof Error ? reason : new Error(String(reason)));
          };
          if (ac.signal.aborted) {
            onAbort();
            return;
          }
          ac.signal.addEventListener('abort', onAbort, { once: true });
        }),
      ]);

      return {
        ok: lookup.status === 'ok',
        integrationId: id,
        status: lookup.status,
        data: lookup.data,
        error: lookup.error,
        errorKey: lookup.errorKey,
        ...(lookup.errorVars ? { errorVars: lookup.errorVars } : {}),
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    } catch (err) {
      if (ac.signal.aborted || timedOut) {
        const mapped = toLookupError(ac.signal.reason ?? err);
        return {
          ok: false,
          error: mapped.error || 'aborted',
          errorKey: mapped.errorKey || 'errorPeerTimeout',
          integrationId: id,
        } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
      }
      logBackgroundError('messages:RUN_INTEGRATION_LOOKUP', err);
      const mapped = toLookupError(err);
      return {
        ok: false,
        error: mapped.error || 'lookup_failed',
        errorKey: mapped.errorKey || 'errorScanFailed',
        ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    } finally {
      clearTimeout(timer);
    }
  });

  register('GET_URLSCAN_SCREENSHOT', async (data) => {
    return fetchUrlscanScreenshot(String(data.uuid)) as Promise<
      GetReturnType<ProtocolMap['GET_URLSCAN_SCREENSHOT']>
    >;
  });

  register('SUBMIT_URLSCAN_SCAN', async (data) => {
    return submitUrlscanScan(String(data.ioc), data.iocKind) as Promise<
      GetReturnType<ProtocolMap['SUBMIT_URLSCAN_SCAN']>
    >;
  });

  register('GET_URLSCAN_SCAN_RESULT', async (data) => {
    const result = await getUrlscanScanResult(String(data.uuid));
    if (result.ok && result.status === 'complete') {
      clearScanCache();
    }
    return result as GetReturnType<ProtocolMap['GET_URLSCAN_SCAN_RESULT']>;
  });

  register('APPLY_UI_MODE', async (data) => {
    const mode = data.mode === 'sidepanel' ? 'sidepanel' : 'popup';
    await applyUiMode(mode);
    return { ok: true, mode };
  });

  register('CLEAR_SCAN_CACHE', async () => {
    clearScanCache();
    broadcastScanCacheCleared();
    return { ok: true as const };
  });

  register('OPEN_UI', async (_data, sender) => {
    return openSkuldSightUi(sender);
  });
}
