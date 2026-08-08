// Chrome-free tekil scan port mesaj reducer — popup + content ortak karar mantığı.

import { finalizePendingScanPayload } from '@/shared/scan/finalize-pending-payload';
import type { PeerSlotLike } from '@/shared/scan/peer-slot-read';
import { hasAnyPendingPeer } from '@/shared/scan/peer-status';
import { isNoMatchScanFailure, promoteNoMatchScanResult } from '@/shared/scan/no-match';

export type ScanPortWirePhase = 'partial' | 'sync' | 'final';

export type NormalizedScanPortPhase = 'partial' | 'final';

export interface ScanPortResultLike {
  ok?: boolean;
  pendingPeers?: string[];
  asyncPeersPending?: boolean;
  asyncPeersFailed?: boolean;
  error?: string;
  errorKey?: string;
  peerSlots?: Record<string, PeerSlotLike | undefined> | null;
  presentation?: { cards?: Array<{ id: string; status?: string }> } | null;
  [key: string]: unknown;
}

export interface SingleScanPortIncoming {
  type?: string;
  result?: ScanPortResultLike | null;
  phase?: ScanPortWirePhase | string;
  pendingPeers?: string[];
}

/** Legacy `sync` → `partial`; eksik phase → `final` (mevcut client davranışı). */
export function normalizeScanPortPhase(
  phase?: string | null,
): NormalizedScanPortPhase {
  if (phase === 'sync' || phase === 'partial') {
    return 'partial';
  }
  return 'final';
}

/** Top-level pendingPeers ile result alanlarını birleştir (BG dual-wire). */
export function mergeScanResultPendingPeers<T extends ScanPortResultLike>(
  result: T | null | undefined,
  topLevelPending?: string[] | null,
): T | undefined {
  if (!result) {
    return undefined;
  }
  const pending = topLevelPending ?? result.pendingPeers;
  const pendingList = Array.isArray(pending) ? pending : undefined;
  return {
    ...result,
    pendingPeers: pendingList,
    asyncPeersPending: pendingList
      ? pendingList.length > 0
      : !!result.asyncPeersPending,
  };
}

export function scanResultPeersPending(
  result: ScanPortResultLike | null | undefined,
): boolean {
  return hasAnyPendingPeer(result);
}

export type SingleScanPortDecision =
  | { kind: 'ignore' }
  | {
      kind: 'apply_wait';
      result: ScanPortResultLike;
      phase: 'partial';
      armPhaseB: true;
      clearOverallTimeout: boolean;
    }
  | {
      kind: 'apply_finish';
      result: ScanPortResultLike;
      phase: NormalizedScanPortPhase;
    }
  | {
      kind: 'error_finish';
      result: ScanPortResultLike | null | undefined;
    }
  | { kind: 'error_missing_result' };

/**
 * Tek SCAN_RESULT mesajı için ortak karar.
 * UI yan etkileri (render, toast) çağıranda kalır.
 */
export function decideSingleScanPortMessage(
  msg: SingleScanPortIncoming,
  opts: { stale?: boolean; alreadyFinished?: boolean } = {},
): SingleScanPortDecision {
  if (opts.stale || opts.alreadyFinished) {
    return { kind: 'ignore' };
  }
  if (!msg || msg.type !== 'SCAN_RESULT') {
    return { kind: 'ignore' };
  }

  const phase = normalizeScanPortPhase(msg.phase);
  const result = mergeScanResultPendingPeers(msg.result ?? undefined, msg.pendingPeers);

  if (!result) {
    if (phase === 'final') {
      return { kind: 'error_missing_result' };
    }
    return { kind: 'ignore' };
  }

  const peersPending = scanResultPeersPending(result);

  if (!result.ok) {
    if (peersPending && phase !== 'final') {
      return {
        kind: 'apply_wait',
        result,
        phase: 'partial',
        armPhaseB: true,
        clearOverallTimeout: true,
      };
    }
    // VT corpus miss vb. — "Scan failed" yerine sonuç paneli (eşleşme yok).
    if (isNoMatchScanFailure(result)) {
      return {
        kind: 'apply_finish',
        result: promoteNoMatchScanResult(result),
        phase: phase === 'final' ? 'final' : 'partial',
      };
    }
    return { kind: 'error_finish', result };
  }

  if (phase === 'final') {
    // Defensive: final with lingering pending must demote so UI does not spin forever.
    if (peersPending) {
      return {
        kind: 'apply_finish',
        result: finalizePendingScanPayload(result),
        phase: 'final',
      };
    }
    return { kind: 'apply_finish', result, phase: 'final' };
  }
  if (peersPending) {
    return {
      kind: 'apply_wait',
      result,
      phase: 'partial',
      armPhaseB: true,
      clearOverallTimeout: true,
    };
  }
  return { kind: 'apply_finish', result, phase: 'partial' };
}
