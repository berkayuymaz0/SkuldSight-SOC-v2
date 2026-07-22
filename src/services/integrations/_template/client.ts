// Yeni peer entegrasyon şablonu: client + parse + plugin.

import { integrationRequest } from '@/services/integrations/http';
import { getCatalogEntry } from '@/shared/integrations/catalog';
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

/** Catalog `httpTimeoutMs` → `integrationRequest({ timeoutMs })` (USOM modeli). */
function catalogHttpTimeoutMs(): number | undefined {
  const fromCatalog = getCatalogEntry(INTEGRATION_ID)?.httpTimeoutMs;
  if (typeof fromCatalog === 'number' && fromCatalog > 0) {
    return fromCatalog;
  }
  return undefined;
}

/** İskelet only — production peer’da SW vault + getStoredApiKeyState (ADR-012); UI/services raw storageGet key okuma yok. */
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
  const timeoutMs = catalogHttpTimeoutMs();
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
    ...(timeoutMs != null ? { timeoutMs } : {}),
  });
  if (!ok) {
    const err = new Error(text || `HTTP ${status}`) as IntegrationApiError;
    err.httpStatus = status;
    throw err;
  }
  return data;
}
