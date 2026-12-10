// Dominant peer auto-open policy — separable from peer-shell DOM mount.

import type { ScanResultPayload } from '@/ui/popup/state';

export type PeerOpenPolicyGroups = {
  allClean: boolean;
  cleanGroupIds: string[];
};

export type PeerOpenPolicyDeps = {
  getMountedIds: () => string[];
  hasMounted: (id: string) => boolean;
  pickDominantPeerId: (payload: ScanResultPayload) => string | null;
  resolveGroups: (payload: ScanResultPayload) => PeerOpenPolicyGroups;
  setSelectedPeer: (
    peerId: string | null,
    opts?: { expandClean?: boolean; scroll?: boolean },
  ) => void;
};

/** Kullanıcı peer seçtiyse open-policy bir daha zorlamaz. */
let userOpenTouched = false;
let lastPolicyIocKey = '';
let lastAppliedPolicySig = '';
let deps: PeerOpenPolicyDeps | null = null;

export function scanIocKey(payload: ScanResultPayload): string {
  return `${String(payload.iocKind || '')}|${String(payload.ioc || '')}`;
}

/** Wire mount/selection hooks from peer-shell (avoids circular imports). */
export function initPeerOpenPolicy(next: PeerOpenPolicyDeps): void {
  deps = next;
}

export function markUserOpenTouched(): void {
  userOpenTouched = true;
}

/** Reset policy when the displayed IoC changes. Returns true when the key changed. */
export function syncPeerOpenPolicyIocKey(key: string): boolean {
  if (key === lastPolicyIocKey) return false;
  lastPolicyIocKey = key;
  userOpenTouched = false;
  lastAppliedPolicySig = '';
  return true;
}

export function clearPeerOpenPolicy(): void {
  userOpenTouched = false;
  lastPolicyIocKey = '';
  lastAppliedPolicySig = '';
}

/**
 * En fazla bir peer otomatik seçilir (registry dominanceScore).
 * Kullanıcı seçtiyse zorlamaz; yeni IoC veya yeni peer setinde yeniden uygular.
 * All-clean: VT (yoksa ilk peer) açılır — rapor / reanalyze detayda kalsın diye.
 */
export function applyDominantPeerOpenPolicy(payload: ScanResultPayload): void {
  if (!deps) return;
  const key = scanIocKey(payload);
  syncPeerOpenPolicyIocKey(key);
  if (userOpenTouched) {
    return;
  }

  const groups = deps.resolveGroups(payload);
  let winner: string | null;
  if (groups.allClean) {
    winner = deps.hasMounted('vt') ? 'vt' : (deps.getMountedIds()[0] ?? null);
  } else {
    winner = deps.pickDominantPeerId(payload);
  }
  const mountedIds = deps.getMountedIds();
  const sig = `${key}|${winner || ''}|${[...mountedIds].sort().join(',')}|allClean:${groups.allClean}`;
  if (sig === lastAppliedPolicySig) {
    return;
  }
  lastAppliedPolicySig = sig;
  deps.setSelectedPeer(winner, {
    expandClean: !!winner && groups.cleanGroupIds.includes(winner),
    scroll: false,
  });
}
