// Yeni peer entegrasyon şablonu: client + parse + plugin.

import { integrationRequest } from '@/services/integrations/http';
import { storageGet } from '@/services/storage';

/** Kopyalandıktan sonra catalog id ile değiştirin (ve shared/integrations/catalog.ts'e ekleyin). */
export const INTEGRATION_ID = 'example';

export const API_BASE = 'https://example.com/api/v1';

const API_KEY = 'exampleApiKey';
const API_KEY_SAVED_AT = 'exampleApiKeySavedAt';

export interface IntegrationApiError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
  httpStatus?: number;
}

async function getStoredKey(): Promise<string> {
  const data = await storageGet([API_KEY, API_KEY_SAVED_AT]);
  return String(data[API_KEY] ?? '').trim();
}

export async function hasApiKey(): Promise<boolean> {
  return !!(await getStoredKey());
}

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

export async function integrationFetch(path: string, init?: RequestInit): Promise<unknown> {
  const key = await getApiKey();
  const { ok, status, text, data } = await integrationRequest<unknown>({
    id: INTEGRATION_ID,
    url: API_BASE + path,
    method: init?.method ?? 'GET',
    headers: {
      ...(init?.headers as Record<string, string> | undefined),
    },
    body: init?.body ?? undefined,
    signal: init?.signal ?? undefined,
    authHeader: { name: 'Authorization', value: `Bearer ${key}` },
  });
  if (!ok) {
    const err = new Error(text || `HTTP ${status}`) as IntegrationApiError;
    err.httpStatus = status;
    throw err;
  }
  return data;
}
