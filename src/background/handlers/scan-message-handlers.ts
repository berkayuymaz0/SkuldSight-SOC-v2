// Scan, bağlantı testi ve UI modu mesaj handler kayıtları.

import type { GetReturnType } from '@webext-core/messaging';

import type { ProtocolMap } from '@/messaging/protocol';
import { lookupUsomForIoc, mergeUsomIntoScanPayload } from '@/services/feeds/usom-address';
import { enrichAbuseForIp, testAbuseApiConnection, type AbuseEnrichmentResult } from '@/services/integrations/abuse';
import {
  abuseThreatFromScore,
  combineIpThreatLevel,
} from '@/services/integrations/abuse/abuse-parse';
import { extractStats, fetchVtQuotas, testVtApiConnection, type ScanPayload, type VtStats } from '@/services/integrations/vt';
import { requestVtReanalysis, type VtReanalyzeMessage } from '@/services/scan/reanalyze';
import { wireCustomVerdict } from '@/services/scan/presets-runtime';
import { clearScanCache } from '@/services/scan/scan-cache';
import { broadcastScanCacheCleared } from '@/messaging/broadcast';
import { isHeimdallEnabled } from '@/services/settings-heimdall';
import { storageGet } from '@/services/storage';
import { STORAGE_KEYS } from '@/shared/core';
import { applyUiMode } from '@/services/settings-uimode';

import type { MessageHandlerRegistrar } from './message-handler-registry';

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

  register('ENRICH_ABUSE_FOR_IP', async (data) => {
    const ip = String(data.ip ?? '').trim();
    if (!ip) {
      return { ok: false, error: 'missing_ip' } as GetReturnType<ProtocolMap['ENRICH_ABUSE_FOR_IP']>;
    }
    const vtLevel = String(data.threatLevelVt ?? 'clean');
    const abuse = await enrichAbuseForIp(ip);
    const abuseipdb = abuse as unknown as Record<string, unknown>;
    let threatLevelVt = vtLevel;
    let threatLevelAbuse = 'unknown';
    let threatLevel = vtLevel;
    if (abuse && typeof abuse === 'object' && 'ok' in abuse && abuse.ok === true) {
      threatLevelAbuse = abuseThreatFromScore(abuse.score);
      threatLevel = combineIpThreatLevel(vtLevel, abuse.score);
    } else if (
      abuse &&
      typeof abuse === 'object' &&
      'error' in abuse &&
      abuse.error === 'not_configured'
    ) {
      threatLevelAbuse = 'unknown';
      threatLevel = vtLevel;
    }
    return {
      ok: true,
      abuseipdb,
      threatLevelVt,
      threatLevelAbuse,
      threatLevel,
    } as GetReturnType<ProtocolMap['ENRICH_ABUSE_FOR_IP']>;
  });

  register('ENRICH_USOM_FOR_IOC', async (data) => {
    const ioc = String(data.ioc ?? '').trim();
    const iocKind = data.iocKind;
    if (!ioc || !iocKind) {
      return { ok: false, error: 'missing_ioc' } as GetReturnType<ProtocolMap['ENRICH_USOM_FOR_IOC']>;
    }

    let usom;
    try {
      usom = await lookupUsomForIoc(ioc, iocKind);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'lookup_failed',
      } as GetReturnType<ProtocolMap['ENRICH_USOM_FOR_IOC']>;
    }

    const scratch: ScanPayload = {
      ok: true,
      ioc,
      iocKind,
      threatLevel: data.threatLevel ?? 'clean',
      abuseipdb: data.abuseipdb as AbuseEnrichmentResult | undefined,
    };
    if (data.stats) {
      scratch.stats = data.stats as VtStats;
    }
    if (data.threatLevelVt) {
      scratch.threatLevelVt = data.threatLevelVt;
    }

    mergeUsomIntoScanPayload(scratch, usom);

    const settings = await storageGet([STORAGE_KEYS.heimdallEnabled]);
    const heimdallEnabled = isHeimdallEnabled(settings[STORAGE_KEYS.heimdallEnabled]);
    const stats = scratch.stats ?? extractStats(null);
    wireCustomVerdict(
      scratch,
      stats,
      (scratch.abuseipdb as AbuseEnrichmentResult | null) ?? null,
      usom,
      heimdallEnabled,
    );

    return {
      ok: true,
      usom: usom as unknown as Record<string, unknown>,
      threatLevel: scratch.threatLevel,
      threatLevelUsom: scratch.threatLevelUsom,
      threatLevelVt: scratch.threatLevelVt,
      customVerdict: scratch.customVerdict,
    } as GetReturnType<ProtocolMap['ENRICH_USOM_FOR_IOC']>;
  });

  register('TEST_VT_CONNECTION', async (data) => {
    const override = data?.apiKey != null ? String(data.apiKey) : '';
    try {
      return await testVtApiConnection(override);
    } catch (err) {
      const e = err as Error;
      return {
        ok: false,
        error: 'exception',
        detail: e?.message ? String(e.message) : 'Test failed',
      };
    }
  });

  register('TEST_ABUSE_CONNECTION', async (data) => {
    const override = data?.apiKey != null ? String(data.apiKey) : '';
    try {
      return await testAbuseApiConnection(override);
    } catch (err) {
      const e = err as Error;
      return {
        ok: false,
        error: 'exception',
        detail: e?.message ? String(e.message) : 'Test failed',
      };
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
