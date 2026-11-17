// VT / Abuse tehdit seviyesi türetme (Chrome-free, UI ve services paylaşır).

export type BasicThreatLevel = 'malicious' | 'suspicious' | 'clean';

/** Abuse skoru ≥ bu eşik → dominant peer (open-policy / footer önceliği). */
export const ABUSE_DOMINANT_PEER_SCORE = 25;

// İki tehdit seviyesini birleştirir; asla düşürmez (malicious > suspicious > clean).
export function combineThreatLevels(
  a: BasicThreatLevel | string | undefined,
  b: BasicThreatLevel | string | undefined,
): BasicThreatLevel | 'unknown' {
  const norm = (level: BasicThreatLevel | string | undefined): BasicThreatLevel | 'unknown' => {
    if (level === 'malicious' || level === 'suspicious' || level === 'clean') {
      return level;
    }
    return 'unknown';
  };
  const left = norm(a);
  const right = norm(b);
  if (left === 'malicious' || right === 'malicious') {
    return 'malicious';
  }
  if (left === 'suspicious' || right === 'suspicious') {
    return 'suspicious';
  }
  return left === 'clean' || right === 'clean' ? 'clean' : 'unknown';
}

export function vtThreatFromStats(
  stats: { malicious?: number; suspicious?: number; undetected?: number; harmless?: number } | undefined,
): BasicThreatLevel | 'unknown' {
  const mal = Number(stats?.malicious) || 0;
  const susp = Number(stats?.suspicious) || 0;
  if (mal > 0) {
    return 'malicious';
  }
  if (susp > 0) {
    return 'suspicious';
  }
  return (Number(stats?.undetected) || 0) > 0 || (Number(stats?.harmless) || 0) > 0
    ? 'clean'
    : 'unknown';
}

/** Abuse confidence score → clean | suspicious | malicious. */
export function abuseThreatFromScore(score: unknown): BasicThreatLevel | 'unknown' {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) {
    return 'unknown';
  }
  if (score >= 75) {
    return 'malicious';
  }
  if (score >= 50) {
    return 'suspicious';
  }
  return 'clean';
}

/** VT seviyesi + Abuse skoru → birleşik IP threat level. */
export function combineIpThreatLevel(vtLevel: unknown, abuseScore: unknown): BasicThreatLevel | 'unknown' {
  return combineThreatLevels(String(vtLevel || 'unknown'), abuseThreatFromScore(abuseScore));
}
