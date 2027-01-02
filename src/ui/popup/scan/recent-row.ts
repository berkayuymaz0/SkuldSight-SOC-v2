// Pure helpers for Recent general-row presence / severity.

import { INTEGRATION_CATALOG } from '@/shared/integrations/catalog';
import type { ScanPresentationView } from '@/shared/scan/presentation';
import { normalizeUiThreatLevel } from '@/ui/popup/result/threat/render-context-shared';

/** Sources that took part in a history entry, in catalog order. */
export function recentPeerIds(entry: Record<string, unknown>): string[] {
  const presentation = entry.presentation as ScanPresentationView | undefined;
  const slots = (entry.peerSlots as Record<string, unknown> | undefined) ?? {};
  const present = new Set(Object.keys(slots).filter((id) => slots[id] != null));
  for (const card of presentation?.cards ?? []) {
    if (card.status !== 'disabled' && card.status !== 'skipped') present.add(card.id);
  }
  // Flat bags only exist on rows saved before presentation cards.
  if (entry.abuseipdb != null) present.add('abuse');
  if (entry.usom != null) present.add('usom');
  if (
    entry.stats != null ||
    entry.permalink ||
    entry.threatLevelVt ||
    entry.vtUnavailable === true ||
    entry.vtObjectId
  ) {
    present.add('vt');
  }
  return INTEGRATION_CATALOG.map(({ id }) => id).filter((id) => present.has(id));
}

/** Normalize threat level token for chip class. */
export function recentSeverityLevel(raw: unknown): 'malicious' | 'suspicious' | 'clean' | 'neutral' {
  return normalizeUiThreatLevel(raw);
}
