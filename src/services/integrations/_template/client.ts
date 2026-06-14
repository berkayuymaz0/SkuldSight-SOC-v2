// Yeni entegrasyonlar için API istemci şablonu: anahtar storage, throttle ve fetch.

import { integrationFetchWithRetry } from '@/services/http-client';
import { throttle, type IntegrationId } from '@/services/rate-limiter';
import { storageGet } from '@/services/storage';

/** Kopyalandıktan sonra IntegrationId ile değiştirin. */
export const INTEGRATION_ID = 'vt' satisfies IntegrationId;

/** Sağlayıcının API taban URL'si. */
export const API_BASE = 'https://example.com/api/v1';

const API_KEY = 'exampleApiKey';
const API_KEY_SAVED_AT = 'exampleApiKeySavedAt';

export interface IntegrationApiError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
  httpStatus?: number;
}

// chrome.storage.local'dan API anahtarını okur.
async function getStoredKey(): Promise<string> {
  const data = await storageGet([API_KEY, API_KEY_SAVED_AT]);
  return String(data[API_KEY] ?? '').trim();
}

// API anahtarı yapılandırılmış mı diye kontrol eder.
export async function hasApiKey(): Promise<boolean> {
  return !!(await getStoredKey());
}

// Geçerli API anahtarını döner; yoksa i18n anahtarlı hata fırlatır.
export async function getApiKey(): Promise<string> {
  const key = await getStoredKey();
  if (!key) {
    const err = new Error('Configure your API key in extension options.') as IntegrationApiError;
    err.errorKey = 'errorNoKey';
    err.errorVars = {};
    throw err;
  }
  return key;
}

// Rate limit ve retry ile sağlayıcı API çağrısı yapar.
export async function integrationFetch(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  return throttle(INTEGRATION_ID, async () => {
    const key = await getApiKey();
    const { response, text } = await integrationFetchWithRetry(INTEGRATION_ID, API_BASE + path, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        ...(init?.headers as Record<string, string> | undefined),
      },
      body: init?.body ?? undefined,
    });
    if (!response.ok) {
      const err = new Error(text.slice(0, 500)) as IntegrationApiError;
      err.httpStatus = response.status;
      err.errorKey = 'errorGeneric';
      err.errorVars = { status: String(response.status) };
      throw err;
    }
    return JSON.parse(text) as unknown;
  });
}

// Sağlayıcı bağlantısını test isteği ile doğrular.
export async function testApiConnection(overrideKey?: string): Promise<{ ok: boolean; error?: string }> {
  const key = String(overrideKey ?? (await getStoredKey())).trim();
  if (!key) {
    return { ok: false, error: 'no_api_key' };
  }
  try {
    await integrationFetch('/health', {
      headers: { Authorization: `Bearer ${key}` },
    });
    return { ok: true };
  } catch {
    return { ok: false, error: 'connection_failed' };
  }
}
