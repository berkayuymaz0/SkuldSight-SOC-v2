// VT last_analysis_stats alanından motor sayaçları ve tehdit seviyesi türetir.

import type { ThreatLevel, VtJson, VtStats } from './types';

import { vtThreatFromStats } from '@/shared/threat-level';

// VT JSON yanıtındaki last_analysis_stats alanını VtStats struct'ına map eder.
export function extractStats(data: unknown): VtStats {
  const d = data as VtJson;
  const attrs = d?.data?.attributes;
  const stats = attrs?.last_analysis_stats as Record<string, unknown> | undefined;
  if (!stats) {
    return {
      malicious: 0,
      suspicious: 0,
      undetected: 0,
      harmless: 0,
      timeout: 0,
      failure: 0,
      confirmedTimeout: 0,
      typeUnsupported: 0,
    };
  }
  return {
    malicious: Number(stats.malicious) || 0,
    suspicious: Number(stats.suspicious) || 0,
    undetected: Number(stats.undetected) || 0,
    harmless: Number(stats.harmless) || 0,
    timeout: Number(stats.timeout) || 0,
    failure: Number(stats.failure) || 0,
    confirmedTimeout: Number(stats['confirmed-timeout']) || 0,
    typeUnsupported: Number(stats['type-unsupported']) || 0,
  };
}

// malicious/suspicious sayaçlarına göre clean | suspicious | malicious seviyesi üretir.
export function threatLevel(stats: VtStats): ThreatLevel {
  return vtThreatFromStats(stats);
}
