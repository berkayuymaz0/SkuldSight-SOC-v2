// Copy summary — localized threat levels and peer display names (Chrome-free).

import { KEYLESS_SOURCES } from '@/shared/integrations/keyless';
import type { ThreatLevel } from '@/core/schemas/scan-result';
import type { TranslateFn } from './fields';

export type UiThreatLevel = ThreatLevel | 'neutral';

function normalizeUiThreatLevel(level: unknown): UiThreatLevel {
  const s = String(level ?? '')
    .trim()
    .toLowerCase();
  if (s === 'malicious' || s === 'suspicious' || s === 'clean' || s === 'unknown') {
    return s;
  }
  if (s === 'neutral') return 'neutral';
  return 'unknown';
}

/** Threat level code → localized label for copy summary lines. */
export function localizedThreatLevel(level: unknown, t: TranslateFn): string {
  const sev = normalizeUiThreatLevel(level);
  if (sev === 'malicious') return t('threatMalicious');
  if (sev === 'suspicious') return t('threatSuspicious');
  if (sev === 'clean') return t('threatClean');
  if (sev === 'unknown') return t('threatUnknown');
  return t('threatNeutral');
}

const PEER_DISPLAY_NAMES: Record<string, string> = {
  vt: 'VirusTotal',
  abuse: 'AbuseIPDB',
  urlscan: 'URLScan.io',
  otx: 'AlienVault OTX',
  threatfox: 'ThreatFox',
  urlhaus: 'URLhaus',
  malwarebazaar: 'MalwareBazaar',
  usom: 'USOM',
  ...Object.fromEntries(KEYLESS_SOURCES.map(({ id, name }) => [id, name])),
};

/** Contributor id → human-readable peer name for summary lines. */
export function peerDisplayName(peerId: string): string {
  return PEER_DISPLAY_NAMES[peerId] || peerId.toUpperCase();
}
