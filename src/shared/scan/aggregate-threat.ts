// Shared policy for SW composition and UI one-off provider refreshes.
import type { PeerSignals } from '@/shared/integrations/peer-data';

type ThreatPeer = { id?: string; status?: string; signals?: PeerSignals };

function threatRank(level: string | undefined): number {
  return level === 'malicious' ? 3 : level === 'suspicious' ? 2 : level === 'clean' ? 1 : 0;
}

/**
 * Why a "clean" verdict cannot be stated yet: a provider is still running, or
 * VirusTotal (the broadest source) failed. Hostile verdicts are never held
 * back — more evidence can only raise the max, so they are already final.
 */
export function cleanVerdictBlocker(peers: readonly ThreatPeer[]): 'pending' | 'vtFailed' | null {
  if (peers.some(peer => peer.status === 'pending')) return 'pending';
  if (peers.some(peer => peer.id === 'vt' && peer.status === 'error')) return 'vtFailed';
  return null;
}

/**
 * Highest threat level among providers that answered (malicious > suspicious
 * > clean > unknown). "clean" is downgraded to "unknown" while coverage is
 * incomplete — see cleanVerdictBlocker.
 */
export function aggregateThreatFromPeers(_iocKind: string, peers: readonly ThreatPeer[]): string | undefined {
  let best: string | undefined;
  let bestRank = -1;
  for (const peer of peers) {
    if (peer.status !== 'ok') continue;
    const level = peer.signals?.threatLevel;
    const rank = threatRank(level);
    if (rank > bestRank) { bestRank = rank; best = level; }
  }
  if (best === 'clean' && cleanVerdictBlocker(peers)) {
    return 'unknown';
  }
  return best;
}
