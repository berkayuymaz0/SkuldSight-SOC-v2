// Legacy düz tarama payload dönüştürücüleri. Tipler: shared/scan/legacy-payload.

import { getPlugin, getPlugins } from '@/services/integrations/registry';
import { peerData } from '@/core/integrations';

import type { IntegrationLookupResult, ScanResult } from './result';

export type {
  AbuseHistorySummary,
  AnalysisFreshness,
  DetailRow,
  DistinctLabel,
  EngineBreakdown,
  EngineRow,
  HeroChipMeta,
  HeroSummary,
  LegacyScanPayloadView,
  MitreTechniques,
  PopularThreatItem,
  RecentHistoryItem,
  RelPreview,
  RelPreviewItem,
  SandboxVerdict,
  ScanPayload,
  ThreatContext,
  ThreatLevel,
  ThreatSeverity,
  UsomPayloadSummary,
  VtStats,
} from '@/shared/scan/legacy-payload';

export {
  MAX_HISTORY_ENGINE_ROWS,
  MAX_HISTORY_MITRE_IDS,
  MAX_HISTORY_REL_ITEMS,
  MAX_HISTORY_REL_STR,
} from '@/shared/scan/legacy-payload';

import type { ScanPayload } from '@/shared/scan/legacy-payload';

function peerToLegacyFields(integrationId: string, data: unknown): Record<string, unknown> {
  const plugin = getPlugin(integrationId);
  if (plugin?.toLegacyFields) {
    return plugin.toLegacyFields(data as Parameters<NonNullable<typeof plugin.toLegacyFields>>[0]);
  }
  return {};
}

/**
 * ScanResult → legacy ScanPayload (history/CSV ve geçiş UI).
 * Peer alanları yalnız plugin `toLegacyFields` / `toLegacyErrorFields` ile yazılır.
 */
export function toLegacyScanPayload(result: ScanResult): ScanPayload {
  const payload: ScanPayload = {
    ok: result.ok,
    ioc: result.ioc,
    iocKind: result.iocKind,
  };
  if (result.error) {
    payload.error = result.error;
  }
  if (result.errorKey) {
    payload.errorKey = result.errorKey;
  }
  if (result.errorVars) {
    payload.errorVars = result.errorVars;
  }

  const pluginIds = getPlugins().map((p) => p.id);
  const orderedIds = [
    ...pluginIds,
    ...Object.keys(result.byIntegration).filter((id) => !pluginIds.includes(id)),
  ];

  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const row = result.byIntegration[id];
    if (!row) {
      continue;
    }

    if (row.status === 'ok' && row.data != null) {
      Object.assign(payload, peerToLegacyFields(id, row.data));
    } else if (row.status === 'error') {
      const plugin = getPlugin(id);
      if (plugin?.toLegacyErrorFields) {
        const errFields = plugin.toLegacyErrorFields(row);
        Object.assign(payload, errFields);
        if (!result.ok) {
          if (row.error) {
            payload.error = row.error;
          }
          if (row.errorKey) {
            payload.errorKey = row.errorKey;
          }
        }
      }
      if (row.data != null) {
        Object.assign(payload, peerToLegacyFields(id, row.data));
      }
    }
  }

  payload.ioc = result.ioc;
  payload.iocKind = result.iocKind;
  payload.ok = result.ok;
  return payload;
}

/**
 * Legacy ScanPayload → ScanResult (byIntegration slot’ları doluysa).
 * @deprecated Test-only / history migration. Prefer ScanResult + presentation wire.
 * Runtime UI should not call this — use presentation hydrate instead.
 */
export function fromLegacyScanPayload(payload: ScanPayload): ScanResult {
  const byIntegration: Record<string, IntegrationLookupResult> = {};
  const ioc = String(payload.ioc ?? '');
  const iocKind = String(payload.iocKind ?? '');

  if (payload.stats || payload.permalink || payload.hero || payload.vtUnavailable) {
    if (payload.vtUnavailable && !payload.stats) {
      byIntegration.vt = {
        integrationId: 'vt',
        status: 'error',
        error: typeof payload.error === 'string' ? payload.error : 'VT unavailable',
        errorKey: typeof payload.errorKey === 'string' ? payload.errorKey : undefined,
      };
    } else {
      const { abuseipdb: _a, usom: _u, ...vtRest } = payload;
      byIntegration.vt = {
        integrationId: 'vt',
        status: 'ok',
        data: peerData(vtRest, {
          threatLevel: payload.threatLevelVt ?? payload.threatLevel,
        }),
      };
    }
  }

  if (payload.abuseipdb) {
    byIntegration.abuse = {
      integrationId: 'abuse',
      status: payload.abuseipdb.ok === false ? 'error' : 'ok',
      data: peerData(
        { abuseipdb: payload.abuseipdb },
        {
          threatLevel: payload.threatLevelAbuse,
          score:
            typeof payload.abuseipdb.score === 'number' ? payload.abuseipdb.score : undefined,
        },
      ),
      error: payload.abuseipdb.error,
      ...(typeof payload.abuseipdb.errorKey === 'string'
        ? { errorKey: payload.abuseipdb.errorKey }
        : {}),
      ...(payload.abuseipdb.errorVars && typeof payload.abuseipdb.errorVars === 'object'
        ? { errorVars: payload.abuseipdb.errorVars as Record<string, string | number> }
        : {}),
    };
  }

  if (payload.usom) {
    byIntegration.usom = {
      integrationId: 'usom',
      status: payload.usom.ok === false ? 'error' : 'ok',
      data: peerData(
        { usom: payload.usom },
        {
          threatLevel: payload.threatLevelUsom,
          listed: payload.usom.listed === true,
        },
      ),
      error: payload.usom.error,
      ...(typeof payload.usom.errorKey === 'string' ? { errorKey: payload.usom.errorKey } : {}),
      ...(payload.usom.errorVars && typeof payload.usom.errorVars === 'object'
        ? { errorVars: payload.usom.errorVars as Record<string, string | number> }
        : {}),
    };
  }

  return {
    ok: payload.ok === true,
    ioc,
    iocKind,
    byIntegration,
    error: typeof payload.error === 'string' ? payload.error : undefined,
    errorKey: typeof payload.errorKey === 'string' ? payload.errorKey : undefined,
  };
}
