// abuse.ch source metadata shared by SW and UI; no secrets or Chrome dependencies.
export const ABUSECH_SOURCES = [
  { id: 'threatfox', name: 'ThreatFox', labelKey: 'optTabThreatfox', kinds: ['ip', 'domain', 'url', 'file'], order: 40 },
  { id: 'urlhaus', name: 'URLhaus', labelKey: 'optTabUrlhaus', kinds: ['ip', 'domain', 'url'], order: 50 },
  { id: 'malwarebazaar', name: 'MalwareBazaar', labelKey: 'optTabMalwarebazaar', kinds: ['file'], order: 60 },
] as const;

export type AbusechSourceId = (typeof ABUSECH_SOURCES)[number]['id'];

/** Representative peer ID for existing generic vault messages; all three IDs share one key. */
export const ABUSECH_VAULT_ID: AbusechSourceId = 'threatfox';

export function isAbusechSourceId(id: string): id is AbusechSourceId {
  return ABUSECH_SOURCES.some(source => source.id === id);
}

export interface AbusechMatch {
  indicator: string;
  malware: string;
  threatType: string;
  firstSeen: string;
  lastSeen: string;
  confidence?: number;
  tags: string[];
  reporter: string;
  status: string;
  fileName: string;
  fileType: string;
  reportUrl: string;
}

export interface AbusechResult {
  ok: true;
  found: boolean;
  matches: AbusechMatch[];
}

/** Report pages only: never link malware URLs, sample downloads or API endpoints. */
export function sanitizeAbusechReportUrl(value: unknown, id: AbusechSourceId): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    const allowed = {
      threatfox: { host: 'threatfox.abuse.ch', path: /^\/ioc\/\d+\/?$/ },
      urlhaus: { host: 'urlhaus.abuse.ch', path: /^\/(?:url\/\d+|host\/[^/]+)\/?$/ },
      malwarebazaar: { host: 'bazaar.abuse.ch', path: /^\/sample\/[a-f0-9]{64}\/?$/i },
    }[id];
    return url.protocol === 'https:' && url.hostname === allowed.host &&
      !url.username && !url.password && !url.port && !url.search && !url.hash &&
      allowed.path.test(url.pathname) ? url.href : '';
  } catch {
    return '';
  }
}
