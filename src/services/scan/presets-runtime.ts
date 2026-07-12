// Preset profili, VT ilişki önizlemesi ve payload zenginleştirme yardımcıları.

import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';
import { scoreIoc } from '@/core/scoring/engine';
import type { IntegrationSignals } from '@/core/scoring/types';
import type { DetectedIoc } from '@/core/ioc/detect';
import { abuseThreatFromScore, type AbuseEnrichmentResult } from '@/services/integrations/abuse';
import { usomThreatFromCriticality, type UsomLookupResult } from '@/services/feeds/usom-address';
import {
  buildHeroSummary,
  extractEngineBreakdown,
  extractMitreFromBehavioursJson,
  extractMitreFromFileAttributes,
  extractReputation,
  extractSandboxVerdicts,
  extractStats,
  extractThreatContext,
  extractThreatSeverity,
  formatAnalysisFreshness,
  parseRelationshipPreviewResponse,
  relationshipPreviewPath,
  vtFetch,
  type ScanPayload,
  type ThreatLevel,
  type VtApiError,
  type VtStats,
} from '@/services/integrations/vt';
import { storageGet } from '@/services/storage';
import { backfillCustomVerdictOnPayload as backfillCustomVerdictOnPayloadShared } from '@/shared/heimdall';
import { STORAGE_KEYS } from '@/shared/core';
import {
  normalizeScanPresetsStorage,
  presetToRuntimeFlags,
  resolvePresetForKind,
  type RuntimeFlags,
  type ScanPresetKind,
} from '@/shared/presets';

export const VT_REL_PREVIEW_BY_KIND: Record<string, { relationship: string; limit: number }> = {
  file: { relationship: 'contacted_ips', limit: 10 },
  ip: { relationship: 'resolutions', limit: 10 },
  domain: { relationship: 'resolutions', limit: 10 },
  url: { relationship: 'contacted_domains', limit: 10 },
};

export const VT_REL_SECONDARY_BY_KIND: Record<string, { relationship: string; limit: number }> = {
  file: { relationship: 'contacted_domains', limit: 10 },
  ip: { relationship: 'communicating_files', limit: 10 },
  domain: { relationship: 'communicating_files', limit: 10 },
};

// IoC türüne göre storage'daki scan preset profilini yükler.
export async function loadScanPresetProfile(kind: string): Promise<ScanPresetKind> {
  const data = await storageGet([
    STORAGE_KEYS.scanPreset,
    STORAGE_KEYS.scanPresets,
  ]);
  let presetId = data[STORAGE_KEYS.scanPreset];
  if (presetId !== 'quick' && presetId !== 'detailed' && presetId !== 'analyst') {
    presetId = 'quick';
  }
  const map = normalizeScanPresetsStorage(data[STORAGE_KEYS.scanPresets]);
  return resolvePresetForKind(map, presetId, kind);
}

// Preset'e göre VT ilişki önizlemesini payload'a ekler; premium/403 hatalarını ayrı işler.
export async function attachRelationshipPreview(
  payload: ScanPayload,
  detected: DetectedIoc,
  data: unknown,
  cfg: { relationship: string; limit?: number } | null | undefined,
  targetKey = 'relationshipPreview',
  signal?: AbortSignal,
): Promise<void> {
  const vtData = data as { data?: { id?: string } };
  const objId = vtData?.data?.id;
  if (!cfg || !objId) {
    return;
  }
  const path = relationshipPreviewPath(detected.kind, objId, cfg);
  if (!path) {
    return;
  }
  try {
    const relJson = await vtFetch(path, { method: 'GET', signal }, { iocKind: detected.kind });
    payload[targetKey] = parseRelationshipPreviewResponse(detected.kind, cfg.relationship, relJson);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || signal?.aborted) {
      throw e;
    }
    const err = e as VtApiError;
    const relErr: Record<string, unknown> = {
      relationship: cfg.relationship,
      error: err?.message ? String(err.message) : 'Request failed',
    };
    if (err?.vtStatus === 403) {
      relErr.errorKey = 'errorVtRelationshipPremium';
    } else if (err?.errorKey) {
      relErr.errorKey = err.errorKey;
    }
    payload[targetKey] = relErr;
  }
}

// VT ve Abuse sinyallerini custom scoring motoruna beslemek için birleştirir.
export function buildIntegrationSignals(
  stats: VtStats,
  payload: ScanPayload,
  abuse: AbuseEnrichmentResult | null,
  usom: UsomLookupResult | null = null,
): IntegrationSignals {
  const signals: IntegrationSignals = {
    vt: {
      malicious: stats.malicious,
      suspicious: stats.suspicious,
      harmless: stats.harmless,
      undetected: stats.undetected,
      reputation:
        typeof payload.reputation === 'number' || payload.reputation === null
          ? payload.reputation
          : undefined,
      threatLevel: (payload.threatLevelVt ?? payload.threatLevel) as ThreatLevel | undefined,
    },
  };
  if (abuse && abuse.ok === true) {
    signals.abuse = {
      ok: true,
      score: abuse.score,
      totalReports: abuse.totalReports,
      threatLevel: abuseThreatFromScore(abuse.score),
    };
  }
  if (usom && usom.ok && usom.listed) {
    signals.usom = {
      ok: true,
      listed: true,
      criticality: usom.criticality ?? null,
      threatLevel: usomThreatFromCriticality(usom.criticality),
    };
  }
  return signals;
}

// VT/Abuse/USOM sinyallerinden custom verdict skorunu payload'a yazar.
export function wireCustomVerdict(
  payload: ScanPayload,
  stats: VtStats,
  abuse: AbuseEnrichmentResult | null,
  usom: UsomLookupResult | null,
  enabled: boolean,
): void {
  if (!enabled) {
    return;
  }
  payload.customVerdict = scoreIoc(buildIntegrationSignals(stats, payload, abuse, usom));
}

/** Scan pipeline payload'ına Heimdall verdict ekler (shared backfill delegasyonu). */
export function backfillCustomVerdictOnPayload(payload: ScanPayload): void {
  backfillCustomVerdictOnPayloadShared(payload as ScanResultPayload);
}

// VT ham yanıtından hero, tehdit bağlamı, sandbox ve engine breakdown alanlarını payload'a ekler.
export function enrichScanPayload(
  payload: ScanPayload,
  detected: DetectedIoc,
  data: unknown,
  attrs: Record<string, unknown> | undefined,
  scanFlags: RuntimeFlags,
): ScanPayload {
  const rep = extractReputation(attrs);
  if (rep !== null) {
    payload.reputation = rep;
  }
  const threatSeverity = extractThreatSeverity(attrs);
  if (threatSeverity) {
    payload.threatSeverity = threatSeverity;
  }
  if (attrs?.last_analysis_date != null) {
    payload.lastAnalysisDate = Number(attrs.last_analysis_date);
    payload.analysisFreshness = formatAnalysisFreshness(attrs.last_analysis_date);
  }
  if (detected.kind === 'file') {
    const sand = extractSandboxVerdicts(attrs, 5);
    if (sand.length) {
      payload.sandboxVerdicts = sand;
    }
  }
  if (attrs) {
    payload.extendedThreatLabels = scanFlags.engineBreakdown === true;
    payload.threatContext = extractThreatContext(attrs, {
      maxDistinctLabels: scanFlags.engineBreakdown ? 20 : 8,
    });
    if (scanFlags.engineBreakdown) {
      payload.engineBreakdown = extractEngineBreakdown(attrs, { onlyFlagging: true });
    }
    payload.hero = buildHeroSummary(
      detected.kind,
      detected,
      attrs,
      payload.threatContext,
      rep,
      threatSeverity,
    );
  }
  return payload;
}

// Dosya IoC için MITRE tekniklerini behaviours API'sinden çeker.
export async function fetchFileMitreTechniques(
  payload: ScanPayload,
  attrs: Record<string, unknown> | undefined,
  fileId: string | undefined,
  signal?: AbortSignal,
): Promise<void> {
  const fromObj = extractMitreFromFileAttributes(attrs);
  if (fromObj.ids.length > 0) {
    payload.mitreTechniques = fromObj;
    return;
  }
  if (fileId) {
    try {
      const behJson = await vtFetch(
        `/files/${encodeURIComponent(fileId)}/behaviours?limit=5`,
        { method: 'GET', signal },
        { iocKind: 'file' },
      );
      const beh = extractMitreFromBehavioursJson(behJson);
      beh.source = 'sandbox';
      payload.mitreTechniques = beh;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || signal?.aborted) {
        throw e;
      }
      const err = e as Error;
      payload.mitreTechniques = {
        error: err?.message ? String(err.message) : 'Request failed',
      } as unknown as ScanPayload['mitreTechniques'];
    }
  }
}
