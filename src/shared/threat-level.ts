// VT motor istatistiklerinden tehdit seviyesi türetme (Chrome-free, UI ve services paylaşır).

export type BasicThreatLevel = 'malicious' | 'suspicious' | 'clean';

// İki tehdit seviyesini birleştirir; asla düşürmez (malicious > suspicious > clean).
export function combineThreatLevels(
  a: BasicThreatLevel | string | undefined,
  b: BasicThreatLevel | string | undefined,
): BasicThreatLevel {
  const norm = (level: BasicThreatLevel | string | undefined): BasicThreatLevel => {
    if (level === 'malicious' || level === 'suspicious' || level === 'clean') {
      return level;
    }
    return 'clean';
  };
  const left = norm(a);
  const right = norm(b);
  if (left === 'malicious' || right === 'malicious') {
    return 'malicious';
  }
  if (left === 'suspicious' || right === 'suspicious') {
    return 'suspicious';
  }
  return 'clean';
}

export function vtThreatFromStats(
  stats: Record<string, number | undefined> | { malicious?: number; suspicious?: number } | undefined,
): BasicThreatLevel {
  const mal = Number(stats?.malicious) || 0;
  const susp = Number(stats?.suspicious) || 0;
  if (mal > 0) {
    return 'malicious';
  }
  if (susp > 0) {
    return 'suspicious';
  }
  return 'clean';
}
