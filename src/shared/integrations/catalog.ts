// Chrome-free entegrasyon kataloğu — UI, wxt.config ve rate-limit defaults buradan okur.

import type { IntegrationRateLimitConfig } from '@/shared/rate-limits';

export type IocKindId = 'ip' | 'domain' | 'url' | 'file';

export type IntegrationTiming = 'sync' | 'async' | 'either';

/** HTTP retry defaults owned by catalog (ADR-005 / ADR-013). */
export type IntegrationRetryConfig = {
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  /** Statuses worth another attempt; default 429 and every 5xx. */
  retryOnStatus?: number[];
};

export interface IntegrationCatalogEntry {
  id: string;
  displayNameKey: string;
  origins: string[];
  hostPermissions: string[];
  capabilities: {
    iocKinds: IocKindId[];
    requiresApiKey: boolean;
    timing: IntegrationTiming;
  };
  rateLimit?: { default: IntegrationRateLimitConfig };
  retry?: IntegrationRetryConfig;
  /** Per-request HTTP timeout for peer lookups (ms). Distinct from news feed timeout. */
  httpTimeoutMs?: number;
  /** Connection test: answers without an API key and names no indicator. */
  check: { url: string; method?: 'POST' };
  /** Options sekme / panel id (DOM). */
  optionsTabId?: string;
  /** Popup result kart sırası (düşük önce). */
  resultCardOrder?: number;
  /** Varsayılan kullanıcı enable. */
  enabledByDefault: boolean;
}

/** Enable-map key — keep in sync with STORAGE_KEYS.integrationEnabled. */
export const INTEGRATION_ENABLED_KEY = 'integrationEnabled';
/** @deprecated Eski storage anahtarı — normalize okurken migrasyon. */
export const INTEGRATION_ENABLED_KEY_LEGACY = 'vtIntegrationEnabled';

/** Often sent by a proxy or load balancer in front of the source, and short-lived. */
const GATEWAY_ERRORS = [502, 503, 504];

export const INTEGRATION_CATALOG: readonly IntegrationCatalogEntry[] = [
  {
    id: 'vt',
    displayNameKey: 'optTabVt',
    origins: ['https://www.virustotal.com'],
    hostPermissions: ['https://www.virustotal.com/*'],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url', 'file'],
      requiresApiKey: true,
      timing: 'sync',
    },
    rateLimit: {
      // VT public API: 4 req/min — https://docs.virustotal.com/reference/public-vs-premium-api
      default: { enabled: true, intervalMs: 16_000, intervalCap: 1 },
    },
    retry: { maxAttempts: 3, backoffBaseMs: 16_000, backoffMaxMs: 60_000 },
    // Explicit: otherwise ky's 10 s default applies to relationship/enrich calls.
    httpTimeoutMs: 25_000,
    check: { url: 'https://www.virustotal.com/api/v3/users/me' },
    optionsTabId: 'vt',
    resultCardOrder: 10,
    enabledByDefault: true,
  },
  {
    id: 'abuse',
    displayNameKey: 'optTabAbuse',
    origins: ['https://api.abuseipdb.com'],
    hostPermissions: ['https://api.abuseipdb.com/*'],
    capabilities: {
      iocKinds: ['ip'],
      requiresApiKey: true,
      timing: 'sync',
    },
    rateLimit: {
      default: { enabled: false, intervalMs: 5_000, intervalCap: 1 },
    },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 15_000,
    check: { url: 'https://api.abuseipdb.com/api/v2/check' },
    optionsTabId: 'abuse',
    resultCardOrder: 20,
    enabledByDefault: true,
  },
  {
    id: 'urlscan',
    displayNameKey: 'optTabUrlscan',
    origins: ['https://urlscan.io'],
    hostPermissions: ['https://urlscan.io/*'],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url'],
      requiresApiKey: true,
      timing: 'sync',
    },
    rateLimit: {
      // Search quota is account-specific; 2 s keeps the default at or below 30 requests/minute.
      default: { enabled: true, intervalMs: 2_000, intervalCap: 1 },
    },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 10_000 },
    httpTimeoutMs: 12_000,
    check: { url: 'https://urlscan.io/user/quotas/' },
    optionsTabId: 'urlscan',
    resultCardOrder: 25,
    enabledByDefault: true,
  },
  {
    id: 'usom',
    displayNameKey: 'optTabUsom',
    origins: ['https://siberguvenlik.gov.tr'],
    hostPermissions: ['https://siberguvenlik.gov.tr/*'],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url'],
      requiresApiKey: false,
      timing: 'async',
    },
    rateLimit: {
      // SGB/USOM: resmi limit yok; topluluk ~3 sn/istek (~20/dk) öneriyor.
      default: { enabled: true, intervalMs: 3_000, intervalCap: 1 },
    },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 6_000 },
    httpTimeoutMs: 12_000,
    check: { url: 'https://siberguvenlik.gov.tr/api/address/index?per-page=1' },
    optionsTabId: 'usom',
    resultCardOrder: 30,
    enabledByDefault: true,
  },
  {
    id: 'threatfox',
    displayNameKey: 'optTabThreatfox',
    origins: ['https://threatfox-api.abuse.ch'],
    hostPermissions: ['https://threatfox-api.abuse.ch/*'],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url', 'file'],
      requiresApiKey: true,
      timing: 'sync',
    },
    // Conservative local pacing, not a published abuse.ch quota.
    rateLimit: { default: { enabled: true, intervalMs: 3_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 3_000, backoffMaxMs: 10_000, retryOnStatus: GATEWAY_ERRORS },
    httpTimeoutMs: 12_000,
    check: { url: 'https://threatfox-api.abuse.ch/api/v1/', method: 'POST' },
    optionsTabId: 'abusech',
    resultCardOrder: 40,
    enabledByDefault: true,
  },
  {
    id: 'urlhaus',
    displayNameKey: 'optTabUrlhaus',
    origins: ['https://urlhaus-api.abuse.ch'],
    hostPermissions: ['https://urlhaus-api.abuse.ch/*'],
    capabilities: {
      iocKinds: ['ip', 'domain', 'url'],
      requiresApiKey: true,
      timing: 'sync',
    },
    // Conservative local pacing, not a published abuse.ch quota.
    rateLimit: { default: { enabled: true, intervalMs: 3_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 3_000, backoffMaxMs: 10_000, retryOnStatus: GATEWAY_ERRORS },
    httpTimeoutMs: 12_000,
    check: { url: 'https://urlhaus-api.abuse.ch/v1/host/', method: 'POST' },
    optionsTabId: 'abusech',
    resultCardOrder: 50,
    enabledByDefault: true,
  },
  {
    id: 'malwarebazaar',
    displayNameKey: 'optTabMalwarebazaar',
    origins: ['https://mb-api.abuse.ch'],
    hostPermissions: ['https://mb-api.abuse.ch/*'],
    capabilities: {
      iocKinds: ['file'],
      requiresApiKey: true,
      timing: 'sync',
    },
    // Conservative local pacing, not a published abuse.ch quota.
    rateLimit: { default: { enabled: true, intervalMs: 3_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 3_000, backoffMaxMs: 10_000, retryOnStatus: GATEWAY_ERRORS },
    httpTimeoutMs: 12_000,
    check: { url: 'https://mb-api.abuse.ch/api/v1/', method: 'POST' },
    optionsTabId: 'abusech',
    resultCardOrder: 60,
    enabledByDefault: true,
  },
  {
    id: 'otx',
    displayNameKey: 'optTabOtx',
    origins: ['https://otx.alienvault.com'],
    hostPermissions: ['https://otx.alienvault.com/*'],
    capabilities: { iocKinds: ['ip', 'domain', 'url', 'file'], requiresApiKey: true, timing: 'sync' },
    // Conservative local pacing; not a claim about the account's OTX quota.
    rateLimit: { default: { enabled: true, intervalMs: 3_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 3_000, backoffMaxMs: 10_000, retryOnStatus: GATEWAY_ERRORS },
    httpTimeoutMs: 12_000,
    check: { url: 'https://otx.alienvault.com/api/v1/users/me' },
    optionsTabId: 'otx', resultCardOrder: 70, enabledByDefault: true,
  },
  // Keyless sources. Those that receive the indicator start switched off: an update
  // must not send lookups to new third parties before the user agrees.
  {
    id: 'internetdb',
    displayNameKey: 'optTabInternetdb',
    origins: ['https://internetdb.shodan.io', 'https://www.cisa.gov'],
    hostPermissions: ['https://internetdb.shodan.io/*', 'https://www.cisa.gov/*'],
    capabilities: { iocKinds: ['ip'], requiresApiKey: false, timing: 'sync' },
    // www.cisa.gov: the KEV list that marks exploited CVEs.
    rateLimit: { default: { enabled: true, intervalMs: 1_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 12_000,
    check: { url: 'https://internetdb.shodan.io/openapi.json' },
    optionsTabId: 'keyless', resultCardOrder: 80, enabledByDefault: false,
  },
  {
    id: 'hashlookup',
    displayNameKey: 'optTabHashlookup',
    origins: ['https://hashlookup.circl.lu'],
    hostPermissions: ['https://hashlookup.circl.lu/*'],
    capabilities: { iocKinds: ['file'], requiresApiKey: false, timing: 'sync' },
    rateLimit: { default: { enabled: true, intervalMs: 1_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 12_000,
    check: { url: 'https://hashlookup.circl.lu/info' },
    optionsTabId: 'keyless', resultCardOrder: 90, enabledByDefault: false,
  },
  {
    id: 'dshield',
    displayNameKey: 'optTabDshield',
    origins: ['https://isc.sans.edu'],
    hostPermissions: ['https://isc.sans.edu/*'],
    capabilities: { iocKinds: ['ip'], requiresApiKey: false, timing: 'sync' },
    // SANS ISC asks API users to stay within one request per second.
    rateLimit: { default: { enabled: true, intervalMs: 1_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 12_000,
    check: { url: 'https://isc.sans.edu/api/infocon?json' },
    optionsTabId: 'keyless', resultCardOrder: 100, enabledByDefault: false,
  },
  {
    id: 'layer3intel',
    displayNameKey: 'optTabLayer3Intel',
    origins: ['https://api.layer3intel.com', 'https://layer3intel.com'],
    hostPermissions: ['https://api.layer3intel.com/*', 'https://layer3intel.com/context/*'],
    capabilities: { iocKinds: ['ip'], requiresApiKey: false, timing: 'sync' },
    rateLimit: { default: { enabled: true, intervalMs: 1_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 12_000,
    // Fixed example from the Open API docs, independent of the user's scan.
    check: { url: 'https://api.layer3intel.com/open/146.112.163.10' },
    optionsTabId: 'keyless', resultCardOrder: 105, enabledByDefault: false,
  },
  {
    id: 'spamhaus',
    displayNameKey: 'optTabSpamhaus',
    origins: ['https://www.spamhaus.org'],
    hostPermissions: ['https://www.spamhaus.org/*'],
    capabilities: { iocKinds: ['ip'], requiresApiKey: false, timing: 'sync' },
    // Matched on this device against a downloaded list; the limit covers downloads only.
    rateLimit: { default: { enabled: true, intervalMs: 1_000, intervalCap: 1 } },
    retry: { maxAttempts: 2, backoffBaseMs: 2_000, backoffMaxMs: 8_000 },
    httpTimeoutMs: 15_000,
    check: { url: 'https://www.spamhaus.org/drop/drop_v6.json' },
    optionsTabId: 'keyless', resultCardOrder: 110, enabledByDefault: true,
  },
] as const;

export type IntegrationId = (typeof INTEGRATION_CATALOG)[number]['id'];

/** Zod / mesaj şemaları için en az bir id içeren tuple. */
export const INTEGRATION_IDS = INTEGRATION_CATALOG.map((e) => e.id) as [
  IntegrationId,
  ...IntegrationId[],
];

/** Catalog peers that use the SW API-key vault (ADR-012). */
export const VAULT_INTEGRATION_IDS = INTEGRATION_CATALOG.filter(
  (e) => e.capabilities.requiresApiKey,
).map((e) => e.id) as [IntegrationId, ...IntegrationId[]];

export type VaultIntegrationId = (typeof VAULT_INTEGRATION_IDS)[number];

export function isVaultIntegrationId(id: string): id is VaultIntegrationId {
  return (VAULT_INTEGRATION_IDS as readonly string[]).includes(id);
}

export function getCatalogEntry(id: string): IntegrationCatalogEntry | undefined {
  return INTEGRATION_CATALOG.find((e) => e.id === id);
}

export function integrationConnectOrigins(): string[] {
  return INTEGRATION_CATALOG.flatMap((e) => e.origins);
}

export function integrationHostPermissions(): string[] {
  return INTEGRATION_CATALOG.flatMap((e) => e.hostPermissions);
}

export function defaultRateLimitsFromCatalog(): Record<string, IntegrationRateLimitConfig> {
  const out: Record<string, IntegrationRateLimitConfig> = {};
  for (const e of INTEGRATION_CATALOG) {
    if (e.rateLimit) {
      out[e.id] = { ...e.rateLimit.default };
    }
  }
  return out;
}

export function defaultIntegrationEnabledMap(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const e of INTEGRATION_CATALOG) {
    out[e.id] = e.enabledByDefault;
  }
  return out;
}

export function normalizeIntegrationEnabledMap(raw: unknown): Record<string, boolean> {
  const defaults = defaultIntegrationEnabledMap();
  // Legacy `vtIntegrationEnabled` storage anahtarı boolean idi (yalnızca VT vardı).
  // Migrasyon: bu değeri sadece `vt` için uygula, diğer peer'lar varsayılanda kalsın.
  if (typeof raw === 'boolean') {
    return { ...defaults, vt: raw };
  }
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const src = raw as Record<string, unknown>;
  const out = { ...defaults };
  for (const id of Object.keys(defaults)) {
    if (typeof src[id] === 'boolean') {
      out[id] = src[id];
    }
  }
  return out;
}

/**
 * Yeni + legacy storage anahtarından enable map okur (ilk legacy bulursa onu kullanır).
 */
export function resolveIntegrationEnabledRaw(
  data: Record<string, unknown>,
): unknown {
  if (data[INTEGRATION_ENABLED_KEY] != null) {
    return data[INTEGRATION_ENABLED_KEY];
  }
  return data[INTEGRATION_ENABLED_KEY_LEGACY];
}

export function catalogEntriesForResultCards(): IntegrationCatalogEntry[] {
  return [...INTEGRATION_CATALOG]
    .filter((e) => e.resultCardOrder != null)
    .sort((a, b) => (a.resultCardOrder ?? 0) - (b.resultCardOrder ?? 0));
}
