// Kaynak isteklerinin ağ sonucu türleri — sayaçlar, Bağlantı testi ve rapor aynı listeyi kullanır.

/** How one finished provider request ended, seen from the network. */
export const NETWORK_OUTCOMES = [
  'ok', 'dropped', 'timeout', 'page', 'proxyAuth', 'rateLimited', 'serverError',
] as const;
export type NetworkOutcome = (typeof NETWORK_OUTCOMES)[number];

/** `retried`: a drop or timeout hidden by the second attempt. `skipped`: never sent. */
export const NETWORK_COUNTERS = [...NETWORK_OUTCOMES, 'retried', 'skipped'] as const;
export type NetworkCounter = (typeof NETWORK_COUNTERS)[number];

export type NetworkStats = Record<string, Partial<Record<NetworkCounter, number>>>;

/** One source in the connection test: every attempt's outcome, nothing else. */
export interface ConnectionProbe {
  id: string;
  outcomes: NetworkOutcome[];
  /** Median duration of the attempts that reached the source; null when none did. */
  medianMs: number | null;
}

/** Any other answer (401, 404 …) proves that the source itself replied. */
export function outcomeOfStatus(status: number): NetworkOutcome {
  if (status === 429) return 'rateLimited';
  return status >= 500 ? 'serverError' : 'ok';
}
