// Scan, bağlantı testi ve UI modu mesaj handler kayıtları.

import type { GetReturnType } from '@webext-core/messaging';

import type { ProtocolMap } from '@/messaging/protocol';
import '@/services/integrations/register-all';
import { getPlugin } from '@/services/integrations/registry';
import { detectIoc } from '@/core/ioc/detect';
import { fetchVtQuotas } from '@/services/integrations/vt';
import { readEnabledMap } from '@/services/scan/fan-out';
import { requestVtReanalysis, type VtReanalyzeMessage } from '@/services/scan/reanalyze';
import { clearScanCache } from '@/services/scan/scan-cache';
import { broadcastScanCacheCleared } from '@/messaging/broadcast';
import { applyUiMode } from '@/services/settings/uimode';

import type { MessageHandlerRegistrar } from './message-handler-registry';

const INTEGRATION_LOOKUP_TIMEOUT_MS = 45_000;

export function registerScanMessageHandlers(register: MessageHandlerRegistrar): void {
  register('VT_REANALYZE', async (data) => {
    try {
      return (await requestVtReanalysis(data as VtReanalyzeMessage)) as GetReturnType<
        ProtocolMap['VT_REANALYZE']
      >;
    } catch (err) {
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
      const e = err as Error;
      return {
        ok: false,
        error: 'exception',
        detail: e?.message ? String(e.message) : 'Test failed',
      };
    }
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

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), INTEGRATION_LOOKUP_TIMEOUT_MS);
    try {
      // HTTP katmanı zaten throttle ediyor — dış throttle çift kuyruk oluşturur.
      const lookup = await plugin.lookup({
        detected: { kind: detected.kind, value: detected.value },
        signal: ac.signal,
      });

      return {
        ok: lookup.status === 'ok',
        integrationId: id,
        status: lookup.status,
        data: lookup.data,
        error: lookup.error,
        errorKey: lookup.errorKey,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    } catch (err) {
      if (ac.signal.aborted) {
        return {
          ok: false,
          error: 'aborted',
          integrationId: id,
        } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
      }
      const e = err as Error;
      return {
        ok: false,
        error: e?.message ? String(e.message) : 'lookup_failed',
        integrationId: id,
      } as GetReturnType<ProtocolMap['RUN_INTEGRATION_LOOKUP']>;
    } finally {
      clearTimeout(timer);
    }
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
}
