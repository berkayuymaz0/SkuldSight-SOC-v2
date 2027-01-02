// chrome.storage.local anahtar sabitleri — UI ve services tek kaynak.

export const VT_API_KEY = 'vtApiKey';
export const VT_API_KEY_SAVED_AT = 'vtApiKeySavedAt';
/** VT community handle; API key path yerine /users/{handle} çağrıları için önbellek. */
export const VT_USER_HANDLE = 'vtUserHandle';
export const ABUSE_API_KEY = 'abuseipdbApiKey';
export const ABUSE_API_KEY_SAVED_AT = 'abuseipdbApiKeySavedAt';
export const URLSCAN_API_KEY = 'urlscanApiKey';
export const URLSCAN_API_KEY_SAVED_AT = 'urlscanApiKeySavedAt';
export const OTX_API_KEY = 'otxApiKey';
export const OTX_API_KEY_SAVED_AT = 'otxApiKeySavedAt';
export const ABUSECH_API_KEY = 'abusechApiKey';
export const ABUSECH_API_KEY_SAVED_AT = 'abusechApiKeySavedAt';
/** Legacy source-specific keys, read only during migration to the shared abuse.ch vault. */
export const THREATFOX_API_KEY = 'threatfoxApiKey';
export const THREATFOX_API_KEY_SAVED_AT = 'threatfoxApiKeySavedAt';
export const URLHAUS_API_KEY = 'urlhausApiKey';
export const URLHAUS_API_KEY_SAVED_AT = 'urlhausApiKeySavedAt';
export const MALWAREBAZAAR_API_KEY = 'malwarebazaarApiKey';
export const MALWAREBAZAAR_API_KEY_SAVED_AT = 'malwarebazaarApiKeySavedAt';
export const RECENT_HISTORY_KEY = 'vtRecentHistory';
export const BATCH_HISTORY_KEY = 'vtBatchHistory';

export const NOTIFY_QUEUED_KEY = 'vtNotifyQueued';
export const NOTIFY_NEWS_KEY = 'vtNotifyNews';
export const NOTIFY_CONTEXT_KEY = 'vtNotifyContext';
/** API key retention period in days (7|14|30|60|90|180|360); default 14. */
export const API_KEY_TTL_DAYS_KEY = 'vtApiKeyTtlDays';
export const CONTENT_PANEL_SCALE_KEY = 'vtContentPanelScale';

/** GET_CONTENT_SETTINGS ve content broadcast ile paylaşılan storage anahtarları. */
export const CONTENT_SETTINGS_KEYS = [
  'vtUiLang',
  'vtDomainBadgeBlacklist',
  'vtDomainBadgeWhitelist',
  'vtContentIocListMode',
  'vtPopupTheme',
  'vtContentIocBadges',
  'vtContentIocKinds',
  'vtContentIocDensity',
  'vtContentIocChip',
  'vtVulnPrefs',
  CONTENT_PANEL_SCALE_KEY,
  'vtCopySummaryFields',
  'vtCopySummaryConfig',
] as const;

export type ContentSettingsKey = (typeof CONTENT_SETTINGS_KEYS)[number];

/** Uygulama genel storage anahtarları (önceden shared/core STORAGE_KEYS). */
export const STORAGE_KEYS = {
  contextScanResult: 'vtContextScanResult',
  scanPreset: 'vtScanPreset',
  scanPresets: 'vtScanPresets',
  copySummaryFields: 'vtCopySummaryFields',
  copySummaryConfig: 'vtCopySummaryConfig',
  newsReadMap: 'vtNewsReadMap',
  /** Items already listed on an earlier visit to the News tab; the rest get the "New" badge. */
  newsSeenKeys: 'vtNewsSeenKeys',
  newsCache: 'vtNewsCache',
  newsFetchedAt: 'vtNewsFetchedAt',
  newsFailedSources: 'vtNewsFailedSources',
  newsSourcePrefs: 'vtNewsSourcePrefs',
  /** Last chrome news notification timestamp (ms); hourly throttle SoT. */
  newsLastNotifyAt: 'vtNewsLastNotifyAt',
  popupActiveTab: 'vtPopupActiveTab',
  analytics: 'vtAnalytics',
  scanEvents: 'vtScanEvents',
  uiMode: 'vtUiMode',
  apiKeyTtlDays: API_KEY_TTL_DAYS_KEY,
  scanFullUrls: 'vtScanFullUrls',
  /** Optional account name typed by the user; not a secret. */
  vtUsername: 'vtUsername',
  heimdallEnabled: 'vtHeimdallEnabled',
  batchUseAbuse: 'vtBatchUseAbuse',
  /** Analyst notes and tags, keyed by kind and value; written by the service worker only. */
  annotations: 'vtAnnotations',
  /** Downloaded public lists (Spamhaus DROP, CISA KEV): `{ fetchedAt, rows }`. */
  referenceDropV4: 'vtReferenceDropV4',
  referenceDropV6: 'vtReferenceDropV6',
  referenceKev: 'vtReferenceKev',
  /** Changed SIEM query templates only; the built-in ones live in code. */
  siemTemplates: 'vtSiemTemplates',
  siemPlatform: 'vtSiemPlatform',
  siemDays: 'vtSiemDays',
  /** Heimdal vulnerability tracking; off until the user starts it. */
  vulnPrefs: 'vtVulnPrefs',
  /** `{ status, endpoint }`; the endpoint is a secret address and never leaves the worker. */
  vulnPush: 'vtVulnPush',
  vulnInbox: 'vtVulnInbox',
  vulnWatch: 'vtVulnWatch',
  optionsActiveTab: 'vtOptionsActiveTab',
  optionsIntegrationTab: 'vtOptionsIntegrationTab',
  optionsSetupDismissed: 'vtOptionsSetupDismissed',
  optionsSetupPresetsVisited: 'vtOptionsSetupPresetsVisited',
  contentPanelScale: CONTENT_PANEL_SCALE_KEY,
  /** Peer enable map — canonical string also exported as INTEGRATION_ENABLED_KEY. */
  integrationEnabled: 'integrationEnabled',
  /** Peer rate-limit intervals — canonical string also exported as INTEGRATION_RATE_LIMITS_KEY. */
  integrationRateLimits: 'integrationRateLimits',
  /** Bumped by SW when vault keys change — UI listens without reading secret newValue (ADR-012). */
  vaultEpoch: 'vtVaultEpoch',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export const OPTIONS_ACTIVE_TAB_KEY = STORAGE_KEYS.optionsActiveTab;
export const OPTIONS_INTEGRATION_TAB_KEY = STORAGE_KEYS.optionsIntegrationTab;
export const OPTIONS_SETUP_DISMISSED_KEY = STORAGE_KEYS.optionsSetupDismissed;
export const OPTIONS_SETUP_PRESETS_VISITED_KEY = STORAGE_KEYS.optionsSetupPresetsVisited;

/** chrome.storage.session: a news notification was clicked (ms). */
export const OPEN_NEWS_KEY = 'skuldsightOpenNews';
/** chrome.storage.session: what was known when the current visit to the news began. */
export const NEWS_VISIT_KEY = 'skuldsightNewsVisit';
/** chrome.storage.session: a CVE to open in the Heimdal tab, `{ cve, ts }`; an empty CVE opens the inbox. */
export const OPEN_VULN_KEY = 'skuldsightOpenVuln';
