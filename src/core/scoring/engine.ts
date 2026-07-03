// VT, AbuseIPDB ve USOM sinyallerini ağırlıklı kurallarla birleştirip nihai tehdit kararı üretir.

import type { IntegrationSignals, ThreatLevel, Verdict, Weights } from './types';
import { DEFAULT_WEIGHTS } from './weights';

const LEVEL_RANK: Record<ThreatLevel, number> = {
  clean: 0,
  unknown: 1,
  suspicious: 2,
  malicious: 3,
};

function maxThreatLevel(a: ThreatLevel, b: ThreatLevel): ThreatLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

function vtThreatFromSignals(vt: NonNullable<IntegrationSignals['vt']>): ThreatLevel {
  if (vt.threatLevel && vt.threatLevel !== 'unknown') {
    return vt.threatLevel;
  }
  if (vt.malicious > 0) {
    return 'malicious';
  }
  if (vt.suspicious > 0) {
    return 'suspicious';
  }
  return 'clean';
}

// Entegrasyon sinyallerinden skor ve threat level hesaplar.
export function scoreIoc(
  signals: IntegrationSignals,
  weights: Weights = DEFAULT_WEIGHTS,
): Verdict {
  let score = 0;
  let level: ThreatLevel = 'clean';
  const reasons: string[] = [];

  if (signals.vt) {
    const vtLevel = vtThreatFromSignals(signals.vt);
    level = maxThreatLevel(level, vtLevel);
    if (signals.vt.malicious > 0) {
      score += signals.vt.malicious * weights.vt.malicious * 10;
      reasons.push(`VT: ${signals.vt.malicious} malicious`);
    }
    if (signals.vt.suspicious > 0) {
      score += signals.vt.suspicious * weights.vt.suspicious * 5;
      reasons.push(`VT: ${signals.vt.suspicious} suspicious`);
    }
  }

  if (signals.abuse?.ok && signals.abuse.threatLevel) {
    level = maxThreatLevel(level, signals.abuse.threatLevel);
    if (typeof signals.abuse.score === 'number' && signals.abuse.score > 0) {
      score += signals.abuse.score * weights.abuse.score * 0.5;
      reasons.push(`AbuseIPDB: ${Math.round(signals.abuse.score)}/100`);
    }
  }

  if (signals.usom?.ok && signals.usom.listed) {
    const usomLevel = signals.usom.threatLevel ?? 'malicious';
    level = maxThreatLevel(level, usomLevel);
    score += 80 * weights.usom.listed;
    if (signals.usom.criticality != null && Number.isFinite(signals.usom.criticality)) {
      const critBoost = Math.max(0, 11 - Number(signals.usom.criticality)) * weights.usom.criticality * 5;
      score += critBoost;
      reasons.push(`USOM: listed (criticality ${signals.usom.criticality})`);
    } else {
      reasons.push('USOM: listed in malicious addresses');
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, level, reasons };
}
