// Shared policy for SW composition and UI one-off provider refreshes.
import type { PeerSignals } from '@/shared/integrations/peer-data';

type ThreatPeer = { id?: string; status?: string; errorKey?: string; signals?: PeerSignals };

/** Marks a source the user stopped before it answered; it is not an error. */
export const PEER_STOPPED_KEY = 'errorPeerStopped';

/** Every source names its expiry `error<Source>KeyExpired`. */
export function isKeyExpired(errorKey: string | undefined): boolean {
  return !!errorKey?.endsWith('KeyExpired');
}

function threatRank(level: string | undefined): number {
  return level === 'malicious' ? 3 : level === 'suspicious' ? 2 : level === 'clean' ? 1 : 0;
}

/**
 * Why a "clean" verdict cannot be stated yet: a provider is still running, the
 * scan was stopped before one answered, or VirusTotal (the broadest source) failed or
 * lost its key to the retention setting. VirusTotal switched off or never set up does
 * not block: that is the user's choice, and coverage.ts says so next to the verdict. Hostile verdicts are never held
 * back — more evidence can only raise the max, so they are already final.
 */
export function cleanVerdictBlocker(peers: readonly ThreatPeer[]): 'pending' | 'vtFailed' | 'vtExpired' | 'stopped' | null {
  if (peers.some(peer => peer.status === 'pending')) return 'pending';
  if (peers.some(peer => peer.id === 'vt' && peer.status === 'error')) return 'vtFailed';
  if (peers.some(peer => peer.id === 'vt' && peer.status === 'disabled' && isKeyExpired(peer.errorKey))) return 'vtExpired';
  if (peers.some(peer => peer.status === 'skipped' && peer.errorKey === PEER_STOPPED_KEY)) return 'stopped';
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
