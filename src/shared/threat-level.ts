// VT motor istatistiklerinden tehdit seviyesi türetme (Chrome-free, UI ve services paylaşır).

export type BasicThreatLevel = 'malicious' | 'suspicious' | 'clean';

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
