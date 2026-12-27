// Scan, bağlantı testi ve UI modu mesaj handler kayıtları.

import { cleanApiKey, isSendableKey } from '@/shared/api-key-text';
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
import {
  clearScanCache,
  invalidateScanCacheFor,
  persistRefreshedPeers,
  publishRecentResult,
  readEnabledMap,
  requestVtReanalysis,
  runSinglePeerLookup,
  type ScanRunResult,
  type VtReanalyzeMessage,
  ContextFull,
  handleScanInputStreaming,
  policyToOptions,
} from '@/services/scan';
import { runConnectionCheck } from '@/services/connection-check';
import { broadcastScanCacheCleared } from '@/messaging/broadcast';
import { applyUiMode, openSkuldSightUi } from '@/services/settings/uimode';
import { hasStoredApiKey, saveStoredApiKey } from '@/services/storage';
import { toLookupError } from '@/core/integrations/provider-error';
import { ABUSECH_SOURCES, isAbusechSourceId } from '@/shared/integrations/abusech';
import { getSenderContext } from '@/messaging/sender-guards';
import { logBackgroundError } from '@/shared/log-background-error';

import type { MessageHandlerRegistrar } from './message-handler-registry';

/** Stored copies and caches must not keep serving the result this refresh replaced. */
async function publishRefresh(ioc: string, iocKind: string, result: ScanRunResult): Promise<void> {
  if (!result.ok) return;
  for (const value of new Set([ioc, String(result.ioc ?? '')])) {
    invalidateScanCacheFor(iocKind, value);
  }
  broadcastScanCacheCleared();
  await persistRefreshedPeers(ioc, iocKind, result);
}

/** A new or removed key makes earlier failures meaningless for every source that uses it. */
async function clearKeyOwnersDegraded(integrationId: string): Promise<void> {
  const { clearProviderDegraded } = await import('@/services/integrations/provider-health');
  const owners = isAbusechSourceId(integrationId)
    ? ABUSECH_SOURCES.map((source) => source.id)
    : [integrationId];
  owners.forEach((id) => clearProviderDegraded(id));
}

export function registerScanMessageHandlers(register: MessageHandlerRegistrar): void {
  ensurePluginsRegistered();
  register('VT_REANALYZE', async (data) => {
    try {
      const res = await requestVtReanalysis(data as VtReanalyzeMessage);
      if (res.scan) {
        await publishRefresh(res.ioc, res.iocKind, res.scan);
      }
      return res as GetReturnType<ProtocolMap['VT_REANALYZE']>;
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

  register('RUN_CONNECTION_CHECK', async () => runConnectionCheck(await readEnabledMap()));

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
      return await plugin.testConnection(data.apiKey != null ? cleanApiKey(String(data.apiKey)) : undefined);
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
    const apiKey = cleanApiKey(String(data.apiKey ?? ''));
    if (!isSendableKey(apiKey)) {
      throw new Error('API key contains invalid characters');
    }
    await saveStoredApiKey(String(data.integrationId), apiKey);
    const { bumpVaultEpoch } = await import('@/services/settings/integration-settings');
    await bumpVaultEpoch();
    await clearKeyOwnersDegraded(String(data.integrationId));
    clearScanCache();
    broadcastScanCacheCleared();
    return { ok: true as const };
  });

  register('CLEAR_API_KEY', async (data) => {
    await saveStoredApiKey(String(data.integrationId), '');
    const { bumpVaultEpoch } = await import('@/services/settings/integration-settings');
    await bumpVaultEpoch();
    await clearKeyOwnersDegraded(String(data.integrationId));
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
    return { ok: true as const, ...(await hasStoredApiKey(String(data.integrationId))) };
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

    try {
      const { lookup, result } = await runSinglePeerLookup(detected, plugin);
      await publishRefresh(ioc, detected.kind, result);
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
      logBackgroundError('messages:RUN_INTEGRATION_LOOKUP', err);
      const mapped = toLookupError(err);
      return {
        ok: false,
        error: mapped.error || 'lookup_failed',
        errorKey: mapped.errorKey || 'errorScanFailed',
        ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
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
      // Same contract as the other clear paths: content inline caches drop too.
      broadcastScanCacheCleared();
    }
    return result as GetReturnType<ProtocolMap['GET_URLSCAN_SCAN_RESULT']>;
  });

  register('APPLY_UI_MODE', async (data) => {
    const mode = data.mode === 'sidepanel' ? 'sidepanel' : 'popup';
    await applyUiMode(mode, { closePanel: true });
    return { ok: true, mode };
  });

  register('CLEAR_SCAN_CACHE', async () => {
    clearScanCache();
    broadcastScanCacheCleared();
    return { ok: true as const };
  });

  register('OPEN_UI', async (data, sender) => {
    // The panel opens first: an await before it would cost the click its user gesture.
    const opened = openSkuldSightUi(sender);
    if (data?.rescan && getSenderContext(sender) === 'options') {
      const result = await opened;
      // Without a window the result would go nowhere visible.
      if (result.ok) {
        void handleScanInputStreaming(data.ioc, 'context', policyToOptions(ContextFull)).catch((err) =>
          logBackgroundError('scan:optionsRescan', err),
        );
      }
      return result;
    }
    if (data) {
      await publishRecentResult(data.iocKind, data.ioc).catch((err) =>
        logBackgroundError('scan:openUiResult', err),
      );
    }
    return opened;
  });
}
