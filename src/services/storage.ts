// chrome.storage.local erişimini merkezileştirir; API anahtarı TTL ve içerik ayarları okuma.

import { defineExtensionStorage } from '@webext-core/storage';

import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import type { IntegrationRateLimits } from '@/shared/rate-limits';
import { STORAGE_KEYS } from '@/shared/core';
import type { Analytics } from '@/shared/analytics';
import { CONTENT_SETTINGS_KEYS, type ContentSettingsKey } from '@/shared/storage-keys';
import { isApiKeyExpired } from '@/shared/core';
import { storageGet, storageSet } from '@/shared/storage-gateway';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  BATCH_HISTORY_KEY,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  RECENT_HISTORY_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import type { NewsSourceCategory } from '@/shared/news-sources';

export {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  BATCH_HISTORY_KEY,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  RECENT_HISTORY_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
export { storageGet, storageRemove, storageSet } from '@/shared/storage-gateway';

export interface ContextScanPayload {
  ok: boolean;
  error?: string;
  ioc?: string;
  [key: string]: unknown;
}

export interface ContextScanResult {
  ioc: string;
  ts: number;
  payload: ContextScanPayload;
}

export interface FeedItem {
  title: string;
  link: string;
  pubDate: string;
  source: string;
  summary?: string;
  category?: NewsSourceCategory;
}

export interface UsomItem {
  id: number;
  slug: string;
  title: string;
  desc: string;
  date: string;
  language: string;
  active: boolean;
  tags: string[];
}

export interface ApiKeyState {
  key: string;
  expired: boolean;
}

export interface ApiKeys {
  vt: ApiKeyState;
  abuse: ApiKeyState;
}

export interface ContentSettings {
  vtUiLang?: string;
  vtDomainBadgeBlacklist?: string;
  vtDomainBadgeWhitelist?: string;
  vtContentIocListMode?: 'blacklist' | 'whitelist';
  vtPopupTheme?: string;
  vtContentIocBadges?: boolean;
  vtContentIocKinds?: {
    ip?: boolean;
    domain?: boolean;
    url?: boolean;
    file?: boolean;
  };
  vtContentIocDensity?: 'subtle' | 'normal' | 'strong';
  vtContentIocChip?: 'hover' | 'off';
  vtCopySummaryFields?: unknown;
  vtCopySummaryConfig?: unknown;
}

export interface StorageSchema {
  [STORAGE_KEYS.contextScanResult]: ContextScanResult;
  [STORAGE_KEYS.scanPreset]: string;
  [STORAGE_KEYS.scanPresets]: unknown;
  [STORAGE_KEYS.copySummaryFields]: unknown;
  [STORAGE_KEYS.copySummaryConfig]: unknown;
  [STORAGE_KEYS.newsReadMap]: Record<string, unknown>;
  [STORAGE_KEYS.newsCache]: FeedItem[];
  [STORAGE_KEYS.newsFetchedAt]: number;
  [STORAGE_KEYS.newsSourcePrefs]: { order: string[]; disabled: string[] };
  [STORAGE_KEYS.popupActiveTab]: string;
  [STORAGE_KEYS.analytics]: Analytics;
  [STORAGE_KEYS.uiMode]: 'popup' | 'sidepanel';
  [STORAGE_KEYS.scanFullUrls]: boolean;
  [INTEGRATION_RATE_LIMITS_KEY]: IntegrationRateLimits;
  [VT_API_KEY]: string;
  [VT_API_KEY_SAVED_AT]: number;
  [ABUSE_API_KEY]: string;
  [ABUSE_API_KEY_SAVED_AT]: number;
  [RECENT_HISTORY_KEY]: unknown[];
  [BATCH_HISTORY_KEY]: unknown[];
  [NOTIFY_QUEUED_KEY]: boolean;
  [NOTIFY_NEWS_KEY]: boolean;
  [NOTIFY_CONTEXT_KEY]: boolean;
  vtUiLang: string;
  vtDomainBadgeBlacklist: string;
  vtDomainBadgeWhitelist: string;
  vtContentIocListMode: 'blacklist' | 'whitelist';
  vtPopupTheme: string;
  vtContentIocBadges: boolean;
  vtContentIocKinds: {
    ip: boolean;
    domain: boolean;
    url: boolean;
    file: boolean;
  };
  vtContentIocDensity: 'subtle' | 'normal' | 'strong';
  vtContentIocChip: 'hover' | 'off';
}

export const localStorage = defineExtensionStorage<StorageSchema>(chrome.storage.local);

// Tek bir API anahtarını ve kayıt zamanını okuyup 14 günlük TTL süresi dolmuş mu kontrol eder.
async function readStoredKey(keyName: string, savedAtName: string): Promise<ApiKeyState> {
  const data = await storageGet([keyName, savedAtName]);
  const key = String(data[keyName] ?? '').trim();
  const savedAt = Number(data[savedAtName]);
  const expired = !!(
    key &&
    Number.isFinite(savedAt) &&
    savedAt > 0 &&
    isApiKeyExpired(savedAt)
  );
  return { key, expired };
}

// Süresi dolmuş API anahtarını storage'dan temizler.
async function clearStoredKey(keyName: string, savedAtName: string): Promise<void> {
  await storageSet({ [keyName]: '', [savedAtName]: 0 });
}

// VT ve Abuse entegrasyonları için rate limit yapılandırmasını okur.
export async function getIntegrationRateLimits(): Promise<IntegrationRateLimits | null> {
  return localStorage.getItem(INTEGRATION_RATE_LIMITS_KEY);
}

// Content script'e güvenle gönderilebilecek UI tercihlerini döndürür (API anahtarları hariç).
export async function getContentSettings(): Promise<ContentSettings> {
  const data = await storageGet([...CONTENT_SETTINGS_KEYS]);
  const settings: ContentSettings = {};
  for (const key of CONTENT_SETTINGS_KEYS) {
    const value = data[key as ContentSettingsKey];
    if (value !== undefined) {
      (settings as Record<string, unknown>)[key] = value;
    }
  }
  return settings;
}

// VT ve Abuse API anahtarlarını okur; süresi dolanları storage'dan temizleyip expired bayrağı döner.
export async function getApiKeys(): Promise<ApiKeys> {
  const [vt, abuse] = await Promise.all([
    readStoredKey(VT_API_KEY, VT_API_KEY_SAVED_AT),
    readStoredKey(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT),
  ]);

  if (vt.expired) {
    await clearStoredKey(VT_API_KEY, VT_API_KEY_SAVED_AT);
    vt.key = '';
  }
  if (abuse.expired) {
    await clearStoredKey(ABUSE_API_KEY, ABUSE_API_KEY_SAVED_AT);
    abuse.key = '';
  }

  return { vt, abuse };
}
