// Copy summary — localized threat levels and peer display names (Chrome-free).

import type { TranslateFn } from './fields';

const UI_THREAT_LEVELS = ['malicious', 'suspicious', 'clean', 'neutral'] as const;

type UiThreatLevel = (typeof UI_THREAT_LEVELS)[number];

function normalizeUiThreatLevel(level: unknown): UiThreatLevel {
  const s = String(level || '')
    .trim()
    .toLowerCase();
  if (s === 'malicious' || s === 'suspicious' || s === 'clean' || s === 'neutral') {
    return s;
  }
  return 'neutral';
}

/** Threat level code → localized label for copy summary lines. */
export function localizedThreatLevel(level: unknown, t: TranslateFn): string {
  const sev = normalizeUiThreatLevel(level);
  if (sev === 'malicious') return t('threatMalicious');
  if (sev === 'suspicious') return t('threatSuspicious');
  if (sev === 'clean') return t('threatClean');
  return t('threatNeutral');
}

const PEER_DISPLAY_NAMES: Record<string, string> = {
  vt: 'VirusTotal',
  abuse: 'AbuseIPDB',
  usom: 'USOM',
};

/** Contributor id → human-readable peer name for summary lines. */
export function peerDisplayName(peerId: string): string {
  return PEER_DISPLAY_NAMES[peerId] || peerId.toUpperCase();
}
