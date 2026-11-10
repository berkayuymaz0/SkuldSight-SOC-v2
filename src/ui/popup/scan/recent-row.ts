// Pure helpers for Recent general-row presence / severity.

import type { ScanPresentationView } from '@/shared/scan/presentation';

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
  const abuseFlat = entry.abuseipdb != null;
  const usomFlat = entry.usom != null;
  const vtFlat =
    entry.stats != null ||
    !!entry.permalink ||
    !!entry.threatLevelVt ||
    entry.vtUnavailable === true ||
    !!entry.vtObjectId;

  return {
    vt: presentationHasPeer(presentation, 'vt') || vtFlat,
    abuse: presentationHasPeer(presentation, 'abuse') || abuseFlat,
    usom: presentationHasPeer(presentation, 'usom') || usomFlat,
  };
}

/** Normalize threat level token for chip class. */
export function recentSeverityLevel(raw: unknown): 'malicious' | 'suspicious' | 'clean' | 'neutral' {
  const tl = String(raw || 'clean').toLowerCase();
  if (tl === 'malicious' || tl === 'suspicious' || tl === 'neutral') {
    return tl;
  }
  return 'clean';
}
