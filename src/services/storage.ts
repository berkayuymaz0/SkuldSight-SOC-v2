// chrome.storage.local erişimini merkezileştirir; API anahtarı TTL ve içerik ayarları okuma.

import { defineExtensionStorage } from '@webext-core/storage';
import { ensureTrustedStorageAccess } from './storage-access';

import { INTEGRATION_RATE_LIMITS_KEY } from '@/shared/rate-limits';
import type { IntegrationRateLimits } from '@/shared/rate-limits';
import {
  STORAGE_KEYS,
  apiKeyTtlMs,
  isApiKeyExpired,
  normalizeApiKeyTtlDays,
  type ApiKeyTtlDays,
} from '@/shared/core';
import type { Analytics } from '@/shared/analytics';
import type { ScanEvent } from '@/shared/scan-events';
import { CONTENT_SETTINGS_KEYS, type ContentSettingsKey } from '@/shared/storage-keys';
import {
  isVaultIntegrationId,
  type VaultIntegrationId,
} from '@/shared/integrations/catalog';
import { storageGet, storageSet, storageRemove } from '@/shared/storage-gateway';
import { isAbusechSourceId } from '@/shared/integrations/abusech';
import {
  ABUSE_API_KEY,
  ABUSE_API_KEY_SAVED_AT,
  API_KEY_TTL_DAYS_KEY,
  BATCH_HISTORY_KEY,
  NOTIFY_CONTEXT_KEY,
  NOTIFY_NEWS_KEY,
  NOTIFY_QUEUED_KEY,
  RECENT_HISTORY_KEY,
  VT_API_KEY,
  VT_API_KEY_SAVED_AT,
  VT_USER_HANDLE,
  URLSCAN_API_KEY,
  URLSCAN_API_KEY_SAVED_AT,
  OTX_API_KEY,
  OTX_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';
import type { FeedItem } from '@/core/schemas/feeds';
import type { NewsSourcePrefs } from '@/shared/news-sources';
import {
  ABUSECH_API_KEY, ABUSECH_API_KEY_SAVED_AT,
  THREATFOX_API_KEY, THREATFOX_API_KEY_SAVED_AT,
  URLHAUS_API_KEY, URLHAUS_API_KEY_SAVED_AT,
  MALWAREBAZAAR_API_KEY, MALWAREBAZAAR_API_KEY_SAVED_AT,
} from '@/shared/storage-keys';

export type { FeedItem } from '@/core/schemas/feeds';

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
  urlscan: ApiKeyState;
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
  vtContentPanelScale?: number;
  vtCopySummaryFields?: unknown;
  vtCopySummaryConfig?: unknown;
}

export interface StorageSchema {
  [ABUSECH_API_KEY]: string;
  [ABUSECH_API_KEY_SAVED_AT]: number;
  [THREATFOX_API_KEY]: string;
  [THREATFOX_API_KEY_SAVED_AT]: number;
  [URLHAUS_API_KEY]: string;
  [URLHAUS_API_KEY_SAVED_AT]: number;
  [MALWAREBAZAAR_API_KEY]: string;
  [MALWAREBAZAAR_API_KEY_SAVED_AT]: number;
  [STORAGE_KEYS.contextScanResult]: ContextScanResult;
  [STORAGE_KEYS.scanPreset]: string;
  [STORAGE_KEYS.scanPresets]: unknown;
  [STORAGE_KEYS.copySummaryFields]: unknown;
  [STORAGE_KEYS.copySummaryConfig]: unknown;
  [STORAGE_KEYS.newsReadMap]: Record<string, boolean>;
  [STORAGE_KEYS.newsCache]: FeedItem[];
  [STORAGE_KEYS.newsFetchedAt]: number;
  [STORAGE_KEYS.newsSourcePrefs]: NewsSourcePrefs;
  [STORAGE_KEYS.newsLastNotifyAt]: number;
  [STORAGE_KEYS.popupActiveTab]: string;
  [STORAGE_KEYS.analytics]: Analytics;
  [STORAGE_KEYS.scanEvents]: ScanEvent[];
  [STORAGE_KEYS.uiMode]: 'popup' | 'sidepanel';
  [STORAGE_KEYS.apiKeyTtlDays]: ApiKeyTtlDays;
  [STORAGE_KEYS.scanFullUrls]: boolean;
  [STORAGE_KEYS.heimdallEnabled]: boolean;
  [STORAGE_KEYS.batchUseAbuse]: boolean;
  [STORAGE_KEYS.optionsActiveTab]: string;
  [STORAGE_KEYS.optionsIntegrationTab]: string;
  [STORAGE_KEYS.optionsSetupDismissed]: boolean;
  [INTEGRATION_RATE_LIMITS_KEY]: IntegrationRateLimits;
  [STORAGE_KEYS.integrationEnabled]: Record<string, boolean>;
  [STORAGE_KEYS.vaultEpoch]: number;
  [STORAGE_KEYS.optionsSetupPresetsVisited]: boolean;
  [VT_API_KEY]: string;
  [VT_API_KEY_SAVED_AT]: number;
  [VT_USER_HANDLE]: string;
  [ABUSE_API_KEY]: string;
  [ABUSE_API_KEY_SAVED_AT]: number;
  [URLSCAN_API_KEY]: string;
  [URLSCAN_API_KEY_SAVED_AT]: number;
  [OTX_API_KEY]: string;
  [OTX_API_KEY_SAVED_AT]: number;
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
  [STORAGE_KEYS.contentPanelScale]: number;
}

export const localStorage = defineExtensionStorage<StorageSchema>(chrome.storage.local);

// Tek bir API anahtarını ve kayıt zamanını okuyup yapılandırılabilir TTL süresi dolmuş mu kontrol eder.
type StoredKeySnapshot = ApiKeyState & { savedAtMs: number; ttlMs: number };

async function readStoredKey(
  keyName: string,
  savedAtName: string,
  ttlMs?: number,
): Promise<StoredKeySnapshot> {
  const needTtl = ttlMs === undefined;
  const data = await storageGet(
    needTtl ? [keyName, savedAtName, API_KEY_TTL_DAYS_KEY] : [keyName, savedAtName],
  );
  const resolvedTtl =
    ttlMs ?? apiKeyTtlMs(normalizeApiKeyTtlDays(data[API_KEY_TTL_DAYS_KEY]));
  const key = String(data[keyName] ?? '').trim();
  let savedAt = Number(data[savedAtName]);
  if (key && (!Number.isFinite(savedAt) || savedAt <= 0)) {
    // Legacy kayıt: savedAt hiç yazılmamış (savedAt<=0) — TTL takibini bugünden başlat (one-time migration).
    savedAt = Date.now();
    void storageSet({ [savedAtName]: savedAt });
  }
  // Empty key + past savedAt = durable expired marker after TTL wipe (HAS_API_KEY UX).
  const expired = !!(
    Number.isFinite(savedAt) &&
    savedAt > 0 &&
    isApiKeyExpired(savedAt, resolvedTtl)
  );
  return {
    key,
    expired,
    savedAtMs: Number.isFinite(savedAt) ? savedAt : 0,
    ttlMs: resolvedTtl,
  };
}

/**
 * API anahtarını ve kayıt zamanını storage'dan temizler (TTL veya kullanıcı silme).
 * Tek yazıcı: UI TTL wipe yapmaz; yalnızca bu helper / `getApiKeys` temizler.
 */
export async function clearStoredKey(keyName: string, savedAtName: string): Promise<void> {
  await ensureTrustedStorageAccess();
  const patch: Record<string, string | number> = { [keyName]: '', [savedAtName]: 0 };
  if (keyName === VT_API_KEY) {
    patch[VT_USER_HANDLE] = '';
  }
  await storageSet(patch);
}

/** Storage key pairs for catalog vault peers (`requiresApiKey`). */
const API_KEY_STORAGE = {
  vt: { key: VT_API_KEY, savedAt: VT_API_KEY_SAVED_AT },
  abuse: { key: ABUSE_API_KEY, savedAt: ABUSE_API_KEY_SAVED_AT },
  urlscan: { key: URLSCAN_API_KEY, savedAt: URLSCAN_API_KEY_SAVED_AT },
  otx: { key: OTX_API_KEY, savedAt: OTX_API_KEY_SAVED_AT },
  threatfox: { key: ABUSECH_API_KEY, savedAt: ABUSECH_API_KEY_SAVED_AT },
  urlhaus: { key: ABUSECH_API_KEY, savedAt: ABUSECH_API_KEY_SAVED_AT },
  malwarebazaar: { key: ABUSECH_API_KEY, savedAt: ABUSECH_API_KEY_SAVED_AT },
} as const satisfies Record<string, { key: string; savedAt: string }>;

type VaultStorageId = keyof typeof API_KEY_STORAGE;

const LEGACY_ABUSECH_KEYS = [
  { key: THREATFOX_API_KEY, savedAt: THREATFOX_API_KEY_SAVED_AT },
  { key: URLHAUS_API_KEY, savedAt: URLHAUS_API_KEY_SAVED_AT },
  { key: MALWAREBAZAAR_API_KEY, savedAt: MALWAREBAZAAR_API_KEY_SAVED_AT },
];
const LEGACY_ABUSECH_STORAGE_KEYS = LEGACY_ABUSECH_KEYS.flatMap(({ key, savedAt }) => [key, savedAt]);

// Serialize shared reads/migration/save/clear so parallel peer lookups cannot restore an old key.
let abusechVaultQueue: Promise<void> = Promise.resolve();
function withAbusechVault<T>(run: () => Promise<T>): Promise<T> {
  const result = abusechVaultQueue.then(run, run);
  abusechVaultQueue = result.then(() => undefined, () => undefined);
  return result;
}

async function migrateAbusechKey(): Promise<void> {
  const data = await storageGet([ABUSECH_API_KEY, ABUSECH_API_KEY_SAVED_AT, ...LEGACY_ABUSECH_STORAGE_KEYS]);
  // An explicit empty shared value is authoritative (including a prior clear/TTL wipe).
  if (data[ABUSECH_API_KEY] === undefined && data[ABUSECH_API_KEY_SAVED_AT] === undefined) {
    const candidates = LEGACY_ABUSECH_KEYS.map(({ key, savedAt }) => {
      const value = typeof data[key] === 'string' ? String(data[key]).trim() : '';
      const timestamp = Number(data[savedAt]);
      return { value, timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : value ? Date.now() : 0 };
    }).sort((a, b) => b.timestamp - a.timestamp);
    const latest = candidates[0]!;
    await storageSet({ [ABUSECH_API_KEY]: latest.value, [ABUSECH_API_KEY_SAVED_AT]: latest.timestamp });
  }
  if (LEGACY_ABUSECH_STORAGE_KEYS.some(key => data[key] !== undefined)) {
    await storageRemove(LEGACY_ABUSECH_STORAGE_KEYS);
  }
}

/** Fitness: storage map keys for vault peers (must match catalog requiresApiKey). */
export function vaultStorageIds(): readonly VaultIntegrationId[] {
  return Object.keys(API_KEY_STORAGE) as VaultIntegrationId[];
}

function resolveVaultId(integrationId: string): VaultStorageId {
  if (!isVaultIntegrationId(integrationId)) {
    throw new Error(`Unknown vault integration: ${integrationId}`);
  }
  if (!(integrationId in API_KEY_STORAGE)) {
    throw new Error(`Vault storage mapping missing for: ${integrationId}`);
  }
  return integrationId as VaultStorageId;
}

/** SW-only: persist API key (Options via SAVE_API_KEY). */
export async function saveStoredApiKey(
  integrationId: string,
  apiKey: string,
): Promise<void> {
  await ensureTrustedStorageAccess();
  const id = resolveVaultId(integrationId);
  if (isAbusechSourceId(id)) {
    return withAbusechVault(async () => {
      const value = String(apiKey || '').trim();
      await storageSet({ [ABUSECH_API_KEY]: value, [ABUSECH_API_KEY_SAVED_AT]: value ? Date.now() : 0 });
      await storageRemove(LEGACY_ABUSECH_STORAGE_KEYS);
    });
  }
  const { key, savedAt } = API_KEY_STORAGE[id];
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) {
    await clearStoredKey(key, savedAt);
    return;
  }
  const patch: Record<string, string | number> = {
    [key]: trimmed,
    [savedAt]: Date.now(),
  };
  if (id === 'vt') {
    patch[VT_USER_HANDLE] = '';
  }
  await storageSet(patch);
}

/** SW-only: presence check without returning material (HAS_API_KEY). */
export async function hasStoredApiKey(
  integrationId: string,
): Promise<{ hasKey: boolean; expired: boolean }> {
  const state = await getStoredApiKeyState(integrationId);
  return { hasKey: !!state.key, expired: state.expired };
}

/** Single-integration key read (1× storageGet) — prefer over getApiKeys on hot paths. */
export async function getStoredApiKeyState(
  integrationId: string,
): Promise<ApiKeyState> {
  await ensureTrustedStorageAccess();
  const id = resolveVaultId(integrationId);
  if (isAbusechSourceId(id)) {
    return withAbusechVault(async () => {
      await migrateAbusechKey();
      return readVaultKeyState(id);
    });
  }
  return readVaultKeyState(id);
}

async function readVaultKeyState(id: VaultStorageId): Promise<ApiKeyState> {
  const { key, savedAt } = API_KEY_STORAGE[id];
  const state = await readStoredKey(key, savedAt);
  if (state.expired) {
    if (state.key) {
      // Re-read before wipe so a concurrent SAVE_API_KEY is not deleted (TOCTOU).
      const latest = await readStoredKey(key, savedAt, state.ttlMs);
      if (!latest.expired || latest.savedAtMs !== state.savedAtMs) {
        return latest.expired
          ? { key: '', expired: true }
          : { key: latest.key, expired: false };
      }
      // Wipe secrets but keep savedAt so parallel HAS_API_KEY callers still see expired.
      const patch: Record<string, string | number> = { [key]: '' };
      if (id === 'vt') {
        patch[VT_USER_HANDLE] = '';
      }
      // Signal UI without shipping secret newValue (ADR-012).
      patch[STORAGE_KEYS.vaultEpoch] = Date.now();
      await storageSet(patch);
    }
    return { key: '', expired: true };
  }
  return { key: state.key, expired: state.expired };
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

/**
 * Resolve one vault key from a shared storage snapshot (1× IPC for getApiKeys).
 * Mirrors getStoredApiKeyState expiry wipe semantics without extra gets when possible.
 */
async function apiKeyStateFromSnapshot(
  id: 'vt' | 'abuse' | 'urlscan',
  data: Record<string, unknown>,
  ttlMs: number,
): Promise<ApiKeyState> {
  const { key: keyName, savedAt: savedAtName } = API_KEY_STORAGE[id];
  const key = String(data[keyName] ?? '').trim();
  let savedAt = Number(data[savedAtName]);
  if (key && (!Number.isFinite(savedAt) || savedAt <= 0)) {
    savedAt = Date.now();
    void storageSet({ [savedAtName]: savedAt });
  }
  const expired = !!(
    Number.isFinite(savedAt) &&
    savedAt > 0 &&
    isApiKeyExpired(savedAt, ttlMs)
  );
  if (!expired) {
    return { key, expired: false };
  }
  if (key) {
    // TOCTOU: re-read before wipe so a concurrent SAVE_API_KEY is not deleted.
    const latest = await readStoredKey(keyName, savedAtName, ttlMs);
    if (!latest.expired || latest.savedAtMs !== savedAt) {
      return latest.expired
        ? { key: '', expired: true }
        : { key: latest.key, expired: false };
    }
    const patch: Record<string, string | number> = { [keyName]: '' };
    if (id === 'vt') {
      patch[VT_USER_HANDLE] = '';
    }
    patch[STORAGE_KEYS.vaultEpoch] = Date.now();
    await storageSet(patch);
  }
  return { key: '', expired: true };
}

// Provider API anahtarlarını okur; süresi dolanları storage'dan temizleyip expired bayrağı döner.
// Single storageGet for the three vault peers (avoids N+1 IPC via Promise.all of getStoredApiKeyState).
export async function getApiKeys(): Promise<ApiKeys> {
  await ensureTrustedStorageAccess();
  const data = await storageGet([
    VT_API_KEY,
    VT_API_KEY_SAVED_AT,
    ABUSE_API_KEY,
    ABUSE_API_KEY_SAVED_AT,
    URLSCAN_API_KEY,
    URLSCAN_API_KEY_SAVED_AT,
    API_KEY_TTL_DAYS_KEY,
  ]);
  const ttlMs = apiKeyTtlMs(normalizeApiKeyTtlDays(data[API_KEY_TTL_DAYS_KEY]));
  const [vt, abuse, urlscan] = await Promise.all([
    apiKeyStateFromSnapshot('vt', data, ttlMs),
    apiKeyStateFromSnapshot('abuse', data, ttlMs),
    apiKeyStateFromSnapshot('urlscan', data, ttlMs),
  ]);
  return { vt, abuse, urlscan };
}
