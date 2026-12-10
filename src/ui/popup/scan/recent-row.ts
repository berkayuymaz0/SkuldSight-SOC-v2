// Pure helpers for Recent general-row presence / severity.

import type { ScanPresentationView } from '@/shared/scan/presentation';
import { normalizeUiThreatLevel } from '@/ui/popup/result/threat/render-context-shared';

export type RecentPeerId = 'vt' | 'abuse' | 'usom';

export interface RecentPeerPresence {
  vt: boolean;
  abuse: boolean;
  usom: boolean;
}

function presentationHasPeer(
  presentation: ScanPresentationView | undefined,
  id: RecentPeerId,
): boolean {
  const card = presentation?.cards?.find((c) => c.id === id);
  if (!card) {
    return false;
  }
  const status = String(card.status || '');
  return status !== 'disabled' && status !== 'skipped';
}

/** Which peer dots to show for a history entry. */
export function recentPeerPresence(entry: Record<string, unknown>): RecentPeerPresence {
  const presentation = entry.presentation as ScanPresentationView | undefined;
  const slots = entry.peerSlots as Record<string, unknown> | undefined;
  // Prefer presentation/peerSlots; flat bags only for pre-presentation history rows.
  const abusePresent = slots?.abuse != null || entry.abuseipdb != null;
  const usomPresent = slots?.usom != null || entry.usom != null;
  const vtPresent =
    slots?.vt != null ||
    entry.stats != null ||
    !!entry.permalink ||
    !!entry.threatLevelVt ||
    entry.vtUnavailable === true ||
    !!entry.vtObjectId;

  return {
    vt: presentationHasPeer(presentation, 'vt') || vtPresent,
    abuse: presentationHasPeer(presentation, 'abuse') || abusePresent,
    usom: presentationHasPeer(presentation, 'usom') || usomPresent,
  };
}

/** Normalize threat level token for chip class. */
export function recentSeverityLevel(raw: unknown): 'malicious' | 'suspicious' | 'clean' | 'neutral' {
  return normalizeUiThreatLevel(raw);
}
