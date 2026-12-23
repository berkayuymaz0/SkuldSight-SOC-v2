// Onaylı haber kaynak kataloğu — UI ve background tarafından paylaşılır.

import { getDomain } from 'tldts';

export const NEWS_SOURCE_CATEGORIES = ['general', 'vendor', 'research', 'government'] as const;
export type NewsSourceCategory = (typeof NEWS_SOURCE_CATEGORIES)[number];
export type NewsSourceKind = 'rss' | 'usom';

export interface NewsSourceDefinition {
  id: string;
  name: string;
  url: string;
  category: NewsSourceCategory;
  defaultEnabled: boolean;
  /** Varsayılan `rss`. USOM incident JSON API için `usom`. */
  kind?: NewsSourceKind;
}

export const USOM_INDEX_URL = 'https://siberguvenlik.gov.tr/api/incident/index';

/** Mevcut ve doğrulanmış preset haber kaynakları. */
export const NEWS_SOURCE_CATALOG: readonly NewsSourceDefinition[] = [
  {
    id: 'bleepingcomputer',
    name: 'BleepingComputer',
    url: 'https://www.bleepingcomputer.com/feed/',
    category: 'general',
    defaultEnabled: true,
  },
  {
    id: 'cyberscoop',
    name: 'CyberScoop',
    url: 'https://cyberscoop.com/feed/',
    category: 'general',
    defaultEnabled: true,
  },
  {
    id: 'krebsonsecurity',
    name: 'Krebs on Security',
    url: 'https://krebsonsecurity.com/feed/',
    category: 'research',
    defaultEnabled: true,
  },
  {
    id: 'securityweek',
    name: 'SecurityWeek',
    url: 'https://www.securityweek.com/feed/',
    category: 'general',
    defaultEnabled: true,
  },
  {
    id: 'thehackernews',
    name: 'The Hacker News',
    url: 'https://feeds.feedburner.com/TheHackersNews',
    category: 'general',
    defaultEnabled: true,
  },
  {
    id: 'talos',
    name: 'Cisco Talos',
    url: 'https://blog.talosintelligence.com/rss/',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'sans-isc',
    name: 'SANS ISC',
    url: 'https://isc.sans.edu/rssfeed.xml',
    category: 'research',
    defaultEnabled: false,
  },
  {
    id: 'malwarebytes',
    name: 'Malwarebytes Labs',
    url: 'https://www.malwarebytes.com/blog/feed/index.xml',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'unit42',
    name: 'Unit 42',
    url: 'https://unit42.paloaltonetworks.com/feed/',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'crowdstrike',
    name: 'CrowdStrike',
    url: 'https://www.crowdstrike.com/en-us/blog/feed',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'thedfirreport',
    name: 'The DFIR Report',
    url: 'https://thedfirreport.com/feed/',
    category: 'research',
    defaultEnabled: false,
  },
  {
    id: 'eset',
    name: 'ESET WeLiveSecurity',
    url: 'https://www.welivesecurity.com/en/rss/feed/',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'rapid7',
    name: 'Rapid7',
    url: 'https://blog.rapid7.com/rss.xml',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'sentinel-labs',
    name: 'SentinelLabs',
    url: 'https://www.sentinelone.com/labs/feed/',
    category: 'research',
    defaultEnabled: false,
  },
  {
    id: 'proofpoint',
    name: 'Proofpoint',
    url: 'https://www.proofpoint.com/us/rss.xml',
    category: 'vendor',
    defaultEnabled: false,
  },
  {
    id: 'usom',
    name: 'USOM',
    url: USOM_INDEX_URL,
    category: 'government',
    defaultEnabled: true,
    kind: 'usom',
  },
];

/** Kaynağın çekim türünü döndürür (eksikse rss). */
export function newsSourceKind(source: NewsSourceDefinition): NewsSourceKind {
  return source.kind === 'usom' ? 'usom' : 'rss';
}

const CATALOG_BY_ID = new Map(NEWS_SOURCE_CATALOG.map((s) => [s.id, s]));
const CATALOG_BY_NAME_LOWER = new Map(
  NEWS_SOURCE_CATALOG.map((s) => [s.name.toLowerCase(), s]),
);
const CATALOG_BY_URL = new Map(NEWS_SOURCE_CATALOG.map((s) => [normalizeCatalogUrl(s.url), s]));

function normalizeCatalogUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.href.replace(/\/$/, '').toLowerCase();
  } catch {
    return '';
  }
}

export function getCatalogSourceById(id: string): NewsSourceDefinition | undefined {
  return CATALOG_BY_ID.get(id);
}

export function getCatalogSourceByUrl(url: string): NewsSourceDefinition | undefined {
  const key = normalizeCatalogUrl(url);
  return key ? CATALOG_BY_URL.get(key) : undefined;
}

export function getCatalogSourceByName(name: string): NewsSourceDefinition | undefined {
  const key = name.trim().toLowerCase();
  return key ? CATALOG_BY_NAME_LOWER.get(key) : undefined;
}

export function defaultCatalogOrder(): string[] {
  return NEWS_SOURCE_CATALOG.map((s) => s.id);
}

export function defaultEnabledSourceIds(): string[] {
  return NEWS_SOURCE_CATALOG.filter((s) => s.defaultEnabled).map((s) => s.id);
}

export function feedSourceNameFromUrl(feedUrl: string): string {
  const fromCatalog = getCatalogSourceByUrl(feedUrl);
  if (fromCatalog) {
    return fromCatalog.name;
  }
  const u = String(feedUrl || '').toLowerCase();
  if (u.includes('bleepingcomputer.com')) {
    return 'BleepingComputer';
  }
  if (u.includes('cyberscoop.com')) {
    return 'CyberScoop';
  }
  if (u.includes('krebsonsecurity.com')) {
    return 'Krebs on Security';
  }
  if (u.includes('thehackernews.com') || u.includes('thehackersnews')) {
    return 'The Hacker News';
  }
  if (u.includes('securityweek.com') || u.includes('feedburner.com/securityweek')) {
    return 'SecurityWeek';
  }
  return 'News';
}

/** Manifest/CSP için katalog feed host origin'leri (+ www/apex eşleri redirect güvenliği). */
export function newsSourceAllowedOrigins(): string[] {
  const set = new Set<string>();
  for (const source of NEWS_SOURCE_CATALOG) {
    let parsed: URL;
    try {
      parsed = new URL(source.url);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'https:') {
      continue;
    }
    set.add(parsed.origin);
    // www ↔ apex pairing for redirect safety — only for registrable domains,
    // never for subdomains (www.blog.example.com does not exist).
    const host = parsed.hostname.toLowerCase();
    const bare = host.startsWith('www.') ? host.slice(4) : host;
    if (getDomain(bare) === bare) {
      set.add(`${parsed.protocol}//${bare}`);
      set.add(`${parsed.protocol}//www.${bare}`);
    }
  }
  return [...set].sort();
}

export interface NewsSourcePrefs {
  order: string[];
  disabled: string[];
}

const VALID_CATALOG_IDS = new Set(NEWS_SOURCE_CATALOG.map((s) => s.id));

export function sanitizeNewsSourcePrefs(raw: unknown): NewsSourcePrefs {
  if (!raw || typeof raw !== 'object') {
    return defaultNewsSourcePrefs();
  }
  const src = raw as Partial<NewsSourcePrefs>;
  const order = Array.isArray(src.order)
    ? src.order.filter((id): id is string => typeof id === 'string' && VALID_CATALOG_IDS.has(id))
    : [];
  const disabled = Array.isArray(src.disabled)
    ? src.disabled.filter((id): id is string => typeof id === 'string' && VALID_CATALOG_IDS.has(id))
    : [];
  const orderSet = new Set(order);
  const mergedOrder = [...orderSet];
  for (const id of defaultCatalogOrder()) {
    if (!orderSet.has(id)) {
      mergedOrder.push(id);
    }
  }
  return {
    order: mergedOrder,
    disabled: [...new Set(disabled)],
  };
}

export function defaultNewsSourcePrefs(): NewsSourcePrefs {
  const order = defaultCatalogOrder();
  const disabled = order.filter((id) => {
    const source = getCatalogSourceById(id);
    return source ? !source.defaultEnabled : false;
  });
  return { order, disabled };
}

export function resolveActiveNewsSources(prefs: NewsSourcePrefs): NewsSourceDefinition[] {
  const sanitized = sanitizeNewsSourcePrefs(prefs);
  const disabled = new Set(sanitized.disabled);
  const active: NewsSourceDefinition[] = [];
  for (const id of sanitized.order) {
    if (disabled.has(id)) {
      continue;
    }
    const source = getCatalogSourceById(id);
    if (source) {
      active.push(source);
    }
  }
  return active;
}

/** Aktif kaynakların görünen adlarını katalog sırasına göre döndürür. */
export function resolveActiveNewsSourceNames(prefs: NewsSourcePrefs): string[] {
  return resolveActiveNewsSources(prefs).map((source) => source.name);
}
