// chrome.storage.local anahtar sabitleri — UI ve services ortak kaynak.

export const VT_API_KEY = 'vtApiKey';
export const VT_API_KEY_SAVED_AT = 'vtApiKeySavedAt';
export const ABUSE_API_KEY = 'abuseipdbApiKey';
export const ABUSE_API_KEY_SAVED_AT = 'abuseipdbApiKeySavedAt';
export const RECENT_HISTORY_KEY = 'vtRecentHistory';
export const BATCH_HISTORY_KEY = 'vtBatchHistory';

export const NOTIFY_QUEUED_KEY = 'vtNotifyQueued';
export const NOTIFY_NEWS_KEY = 'vtNotifyNews';
export const NOTIFY_CONTEXT_KEY = 'vtNotifyContext';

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
  'vtCopySummaryFields',
  'vtCopySummaryConfig',
] as const;

export type ContentSettingsKey = (typeof CONTENT_SETTINGS_KEYS)[number];
