// Shared policy for SW composition and UI one-off provider refreshes.
import type { PeerSignals } from '@/shared/integrations/peer-data';
import { combineIpThreatLevel } from '@/shared/threat-level';

type ThreatPeer = { status?: string; signals?: PeerSignals };

function threatRank(level: string | undefined): number {
  return level === 'malicious' ? 3 : level === 'suspicious' ? 2 : level === 'clean' ? 1 : 0;
}

function maxThreat(...levels: Array<string | undefined>): string | undefined {
  let best: string | undefined;
  let bestRank = -1;
  for (const level of levels) {
    const rank = threatRank(level);
    if (rank > bestRank) { bestRank = rank; best = level; }
  }
  return best;
}

export function aggregateThreatFromPeers(iocKind: string, peers: readonly ThreatPeer[]): string | undefined {
  const ok = peers.filter(peer => peer.status === 'ok');
  if (iocKind === 'ip') {
    const scored = ok.find(peer => typeof peer.signals?.score === 'number');
    const leveled = ok.find(peer => peer !== scored && typeof peer.signals?.threatLevel === 'string');
    if (scored?.signals?.score != null && leveled?.signals?.threatLevel) {
      return maxThreat(combineIpThreatLevel(leveled.signals.threatLevel, scored.signals.score),
        ...ok.filter(peer => peer !== scored && peer !== leveled).map(peer => peer.signals?.threatLevel));
    }
  }
  return maxThreat(...ok.map(peer => peer.signals?.threatLevel));
}
