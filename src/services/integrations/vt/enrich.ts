// VT lookup zenginleştirme — relationship preview, hero/MITRE (scan katmanından bağımsız).

import type { DetectedIoc } from '@/core/ioc/detect';
import type { RuntimeFlags } from '@/shared/presets';
import type { ScanPayload, RelPreview } from '@/shared/scan/legacy-payload';

import {
  buildHeroSummary,
  extractEngineBreakdown,
  extractMitreFromBehavioursJson,
  extractMitreFromFileAttributes,
  extractReputation,
  extractSandboxVerdicts,
  extractThreatContext,
  extractThreatSeverity,
  formatAnalysisFreshness,
  parseRelationshipPreviewResponse,
  relationshipPreviewPath,
} from './parse';
import { vtFetch, type VtApiError } from './vt';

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

/** A spent quota or deadline would fail the next optional request too. */
function stopsFurtherExtras(e: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (e as VtApiError)?.vtStatus === 429;
}

/** Outer abort (user/peer deadline) propagates; the extras budget only ends the extras. */
function rethrowIfScanAborted(e: unknown, extras: VtExtrasSignals): void {
  const extrasOnly = extras.budget?.aborted === true && !extras.scan?.aborted;
  if (extras.scan?.aborted || ((e as Error)?.name === 'AbortError' && !extrasOnly)) {
    throw e;
  }
}

export interface VtExtrasSignals {
  /** Scan / peer deadline. */
  scan?: AbortSignal;
  /** Ends before the peer deadline so the main verdict is still returned. */
  budget?: AbortSignal;
}

/** Each optional step resolves to false when the remaining ones should be skipped. */
export async function attachRelationshipPreview(
  payload: ScanPayload,
  detected: DetectedIoc,
  data: unknown,
  cfg: { relationship: string; limit?: number } | null | undefined,
  targetKey: 'relationshipPreview' | 'relationshipPreviewSecondary' = 'relationshipPreview',
  signals: VtExtrasSignals = {},
): Promise<boolean> {
  const vtData = data as { data?: { id?: string } };
  const objId = vtData?.data?.id;
  if (!cfg || !objId) {
    return true;
  }
  const path = relationshipPreviewPath(detected.kind, objId, cfg);
  if (!path) {
    return true;
  }
  const signal = signals.budget ?? signals.scan;
  try {
    const relJson = await vtFetch(
      path,
      { method: 'GET', signal },
      { iocKind: detected.kind, optional: true },
    );
    payload[targetKey] = parseRelationshipPreviewResponse(detected.kind, cfg.relationship, relJson);
    return true;
  } catch (e) {
    rethrowIfScanAborted(e, signals);
    const err = e as VtApiError;
    const relErr: RelPreview = {
      relationship: cfg.relationship,
      items: [],
      count: null,
      error: err?.message ? String(err.message) : 'Request failed',
    };
    if (signal?.aborted) {
      relErr.errorKey = 'errorPeerTimeout';
    } else if (err?.vtStatus === 403) {
      relErr.errorKey = 'errorVtRelationshipPremium';
    } else if (err?.errorKey) {
      relErr.errorKey = err.errorKey;
    }
    payload[targetKey] = relErr;
    return !stopsFurtherExtras(e, signal);
  }
}

export function enrichScanPayload(
  payload: ScanPayload,
  detected: DetectedIoc,
  data: unknown,
  attrs: Record<string, unknown> | undefined,
  scanFlags: RuntimeFlags,
): ScanPayload {
  void data;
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

export async function fetchFileMitreTechniques(
  payload: ScanPayload,
  attrs: Record<string, unknown> | undefined,
  fileId: string | undefined,
  signals: VtExtrasSignals = {},
): Promise<void> {
  const fromObj = extractMitreFromFileAttributes(attrs);
  if (fromObj.ids.length > 0) {
    payload.mitreTechniques = fromObj;
    return;
  }
  if (fileId) {
    const signal = signals.budget ?? signals.scan;
    try {
      const behJson = await vtFetch(
        `/files/${encodeURIComponent(fileId)}/behaviours?limit=5`,
        { method: 'GET', signal },
        { iocKind: 'file', optional: true },
      );
      const beh = extractMitreFromBehavioursJson(behJson);
      beh.source = 'sandbox';
      payload.mitreTechniques = beh;
    } catch (e) {
      rethrowIfScanAborted(e, signals);
      const err = e as Error;
      payload.mitreTechniques = {
        error: signal?.aborted ? 'Request timed out' : err?.message ? String(err.message) : 'Request failed',
      } as unknown as ScanPayload['mitreTechniques'];
    }
  }
}
