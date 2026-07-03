// Heimdall scoring ayarı ve popup backfill yardımcıları (ui/ ve services/ paylaşımı).

import { scoreIoc } from '@/core/scoring/engine';
import type { IntegrationSignals } from '@/core/scoring/types';
import type { ThreatLevel, VtStats } from '@/core/schemas/scan-result';
import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';
import { usomThreatFromCriticality } from '@/shared/feeds/usom-address';

export function isHeimdallEnabled(value: unknown): boolean {
  return value === true;
}

const EMPTY_VT_STATS: VtStats = {
  malicious: 0,
  suspicious: 0,
  undetected: 0,
  harmless: 0,
  timeout: 0,
  failure: 0,
  confirmedTimeout: 0,
  typeUnsupported: 0,
};

function normalizeStats(stats: ScanResultPayload['stats']): VtStats {
  if (!stats || typeof stats !== 'object') {
    return EMPTY_VT_STATS;
  }
  return {
    malicious: Number(stats.malicious) || 0,
    suspicious: Number(stats.suspicious) || 0,
    undetected: Number(stats.undetected) || 0,
    harmless: Number(stats.harmless) || 0,
    timeout: Number(stats.timeout) || 0,
    failure: Number(stats.failure) || 0,
    confirmedTimeout: Number(stats.confirmedTimeout) || 0,
    typeUnsupported: Number(stats.typeUnsupported) || 0,
  };
}

function abuseThreatFromScore(score: unknown): ThreatLevel {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 'clean';
  }
  if (score >= 75) {
    return 'malicious';
  }
  if (score >= 50) {
    return 'suspicious';
  }
  return 'clean';
}

function buildIntegrationSignals(
  stats: VtStats,
  payload: ScanResultPayload,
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
  const abuse = payload.abuseipdb;
  if (abuse && typeof abuse === 'object' && 'ok' in abuse && abuse.ok === true) {
    const score = Number((abuse as { score?: unknown }).score);
    signals.abuse = {
      ok: true,
      score: Number.isFinite(score) ? score : 0,
      totalReports: Number((abuse as { totalReports?: unknown }).totalReports) || 0,
      threatLevel: abuseThreatFromScore(score),
    };
  }
  const usom = payload.usom;
  if (usom && typeof usom === 'object' && 'ok' in usom && usom.ok === true && usom.listed === true) {
    const criticality = (usom as { criticality?: number | null }).criticality ?? null;
    signals.usom = {
      ok: true,
      listed: true,
      criticality,
      threatLevel: usomThreatFromCriticality(criticality),
    };
  }
  return signals;
}

/** Mevcut scan payload'a Heimdall verdict ekler (ayar açıldığında UI backfill). */
export function backfillCustomVerdictOnPayload(payload: ScanResultPayload): void {
  if (!payload?.ok || payload.customVerdict) {
    return;
  }
  payload.customVerdict = scoreIoc(buildIntegrationSignals(normalizeStats(payload.stats), payload));
}
