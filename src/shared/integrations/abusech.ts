// abuse.ch source metadata shared by SW and UI; no secrets or Chrome dependencies.
// Derived from INTEGRATION_CATALOG (optionsTabId === 'abusech') — drift-tested.

import { INTEGRATION_CATALOG, type IocKindId } from '@/shared/integrations/catalog';

/** English short labels for cards/chips (i18n keys live on catalog.displayNameKey). */
const ABUSECH_DISPLAY_NAMES = {
  threatfox: 'ThreatFox',
  urlhaus: 'URLhaus',
  malwarebazaar: 'MalwareBazaar',
} as const;

type AbusechCatalogId = keyof typeof ABUSECH_DISPLAY_NAMES;

function isAbusechCatalogId(id: string): id is AbusechCatalogId {
  return id in ABUSECH_DISPLAY_NAMES;
}

export type AbusechSource = {
  id: AbusechCatalogId;
  name: string;
  labelKey: string;
  kinds: readonly [IocKindId, ...IocKindId[]];
  order: number;
};

export const ABUSECH_SOURCES: readonly AbusechSource[] = INTEGRATION_CATALOG.filter(
  (entry) => entry.optionsTabId === 'abusech' && isAbusechCatalogId(entry.id),
).map((entry) => {
  const id = entry.id as AbusechCatalogId;
  const kinds = entry.capabilities.iocKinds;
  if (kinds.length === 0) {
    throw new Error(`catalog ${id} missing iocKinds`);
  }
  return {
    id,
    name: ABUSECH_DISPLAY_NAMES[id],
    labelKey: entry.displayNameKey,
    kinds: kinds as unknown as readonly [IocKindId, ...IocKindId[]],
    order: entry.resultCardOrder ?? 0,
  };
});

export type AbusechSourceId = AbusechSource['id'];

/** Representative peer ID for existing generic vault messages; all three IDs share one key. */
export const ABUSECH_VAULT_ID: AbusechSourceId = 'threatfox';

export function isAbusechSourceId(id: string): id is AbusechSourceId {
  return ABUSECH_SOURCES.some((source) => source.id === id);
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
