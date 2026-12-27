import { detectIntercepted, isNetworkError, makeNetworkError } from '@/core/integrations/provider-error';
import { detectIoc, assertPublicRoutableIp } from '@/core/ioc/detect';
import { httpClient } from '@/services/http-client';
import { readProviderResponseText } from '@/services/http-response';
import { integrationRequest, type IntegrationRequestResult } from '@/services/integrations/http';
import { throttle } from '@/services/rate-limiter';
import { getStoredApiKeyState, storageGet } from '@/services/storage';
import { normalizeApiKeyTtlDays } from '@/shared/core';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { urlscanResultUrl } from '@/shared/integrations/urlscan';
import { API_KEY_TTL_DAYS_KEY } from '@/shared/storage-keys';
import { z } from 'zod';

import {
  parseUrlscanResultResponse,
  scopeUrlscanVerdictToTarget,
  type UrlscanSearchResult,
} from './parse';
import { urlscanHttpErrorFields } from './urlscan';

const URLSCAN_SCAN_ENDPOINT = 'https://urlscan.io/api/v1/scan';
const URLSCAN_RESULT_ENDPOINT = 'https://urlscan.io/api/v1/result';
function urlscanHttpTimeoutMs(): number {
  const fromCatalog = getCatalogEntry('urlscan')?.httpTimeoutMs;
  if (typeof fromCatalog === 'number' && fromCatalog > 0) {
    return fromCatalog;
  }
  return 12_000;
}
const SUBMISSION_CACHE_TTL_MS = 10 * 60_000;
const SUBMISSION_CACHE_MAX = 10;
const SUBMISSION_SESSION_KEY = 'urlscanPendingSubmissions';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UrlscanScanVisibility = 'public' | 'unlisted' | 'private';

export type UrlscanSubmissionResult =
  | {
      ok: true;
      uuid: string;
      resultUrl: string;
      submittedUrl: string;
      visibility: UrlscanScanVisibility;
      reused: boolean;
    }
  | {
      ok: false;
      errorKey: string;
      errorVars?: Record<string, string | number>;
    };

export type UrlscanScanResult =
  | { ok: true; status: 'pending' }
  | { ok: true; status: 'complete'; result: UrlscanSearchResult }
  | {
      ok: false;
      errorKey: string;
      errorVars?: Record<string, string | number>;
    };

type SubmissionSuccess = Extract<UrlscanSubmissionResult, { ok: true }>;
type SubmissionCacheRow = { expiresAt: number; value: SubmissionSuccess };
type PersistedSubmissionRow = {
  target: string;
  expiresAt: number;
  uuid: string;
  submittedUrl: string;
  visibility: UrlscanScanVisibility;
};

const submissionResponseSchema = z
  .object({
    uuid: z.string().regex(UUID_RE),
    url: z.string().url(),
    visibility: z.enum(['public', 'unlisted', 'private']),
  })
  .passthrough();

const submissionCache = new Map<string, SubmissionCacheRow>();

function sessionArea(): chrome.storage.StorageArea | null {
  try {
    return chrome?.storage?.session ?? null;
  } catch {
    return null;
  }
}

function normalizePersistedRows(value: unknown): PersistedSubmissionRow[] {
  if (!Array.isArray(value)) return [];
  const now = Date.now();
  const rows: PersistedSubmissionRow[] = [];
  for (const item of value.slice(0, SUBMISSION_CACHE_MAX)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const target = String(row.target || '').slice(0, 2_048);
    const expiresAt = Number(row.expiresAt);
    const uuid = String(row.uuid || '').toLowerCase();
    const submittedUrl = String(row.submittedUrl || '').slice(0, 2_048);
    const visibility = String(row.visibility || '');
    if (
      !target ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= now ||
      !UUID_RE.test(uuid) ||
      (visibility !== 'public' && visibility !== 'unlisted' && visibility !== 'private')
    ) {
      continue;
    }
    try {
      const parsed = new URL(submittedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    rows.push({
      target,
      expiresAt,
      uuid,
      submittedUrl,
      visibility: visibility as UrlscanScanVisibility,
    });
  }
  return rows;
}

async function readPersistedRows(): Promise<PersistedSubmissionRow[]> {
  const area = sessionArea();
  if (!area) return [];
  try {
    const data = await area.get(SUBMISSION_SESSION_KEY);
    return normalizePersistedRows(data[SUBMISSION_SESSION_KEY]);
  } catch {
    return [];
  }
}

async function getPersistedSubmission(target: string): Promise<SubmissionSuccess | null> {
  const row = (await readPersistedRows()).find((item) => item.target === target);
  if (!row) return null;
  const value: SubmissionSuccess = {
    ok: true,
    uuid: row.uuid,
    resultUrl: urlscanResultUrl(row.uuid),
    submittedUrl: row.submittedUrl,
    visibility: row.visibility,
    reused: true,
  };
  setCachedSubmission(target, value);
  return value;
}

async function persistSubmission(target: string, value: SubmissionSuccess): Promise<void> {
  const area = sessionArea();
  if (!area) return;
  try {
    const rows = (await readPersistedRows()).filter((item) => item.target !== target);
    rows.unshift({
      target,
      expiresAt: Date.now() + SUBMISSION_CACHE_TTL_MS,
      uuid: value.uuid,
      submittedUrl: value.submittedUrl,
      visibility: value.visibility,
    });
    await area.set({ [SUBMISSION_SESSION_KEY]: rows.slice(0, SUBMISSION_CACHE_MAX) });
  } catch {
    // In-memory dedupe remains available when storage.session is unavailable.
  }
}

async function forgetSubmission(uuid: string): Promise<void> {
  for (const [target, row] of submissionCache) {
    if (row.value.uuid === uuid) submissionCache.delete(target);
  }
  const area = sessionArea();
  if (!area) return;
  try {
    const rows = (await readPersistedRows()).filter((item) => item.uuid !== uuid);
    if (rows.length > 0) {
      await area.set({ [SUBMISSION_SESSION_KEY]: rows });
    } else {
      await area.remove(SUBMISSION_SESSION_KEY);
    }
  } catch {
    // Expiry still bounds stale rows if session cleanup fails.
  }
}

function actionError(
  errorKey: string,
  errorVars?: Record<string, string | number>,
): Extract<UrlscanSubmissionResult, { ok: false }> {
  return { ok: false, errorKey, ...(errorVars ? { errorVars } : {}) };
}

async function readApiKey(): Promise<
  { ok: true; key: string } | Extract<UrlscanSubmissionResult, { ok: false }>
> {
  const keyState = await getStoredApiKeyState('urlscan');
  if (keyState.expired) {
    const ttl = await storageGet([API_KEY_TTL_DAYS_KEY]);
    return actionError('errorUrlscanKeyExpired', {
      days: normalizeApiKeyTtlDays(ttl[API_KEY_TTL_DAYS_KEY]),
    });
  }
  if (!keyState.key) return actionError('errorUrlscanNoKey');
  return { ok: true, key: keyState.key };
}

function validateUrlHost(parsed: URL): void {
  if (parsed.username || parsed.password) {
    throw new Error('URL credentials are not allowed');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  const detectedHost = detectIoc(host);
  if (detectedHost.kind === 'ip') {
    assertPublicRoutableIp(detectedHost.value);
    return;
  }
  if (detectedHost.kind !== 'domain') {
    throw new Error('URL hostname is not a public domain');
  }
}

export function normalizeUrlscanScanTarget(ioc: string, kind: 'domain' | 'url'): string {
  const detected = detectIoc(ioc);
  if (kind === 'domain') {
    if (detected.kind !== 'domain') throw new Error('Invalid domain');
    return `https://${detected.value}/`;
  }
  if (detected.kind !== 'url') throw new Error('Invalid URL');
  const parsed = new URL(detected.value);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported URL scheme');
  }
  validateUrlHost(parsed);
  return parsed.href;
}

function getCachedSubmission(target: string): SubmissionSuccess | null {
  const row = submissionCache.get(target);
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    submissionCache.delete(target);
    return null;
  }
  submissionCache.delete(target);
  submissionCache.set(target, row);
  return { ...row.value, reused: true };
}

function setCachedSubmission(target: string, value: SubmissionSuccess): void {
  submissionCache.set(target, {
    expiresAt: Date.now() + SUBMISSION_CACHE_TTL_MS,
    value: { ...value, reused: false },
  });
  while (submissionCache.size > SUBMISSION_CACHE_MAX) {
    const oldest = submissionCache.keys().next().value as string | undefined;
    if (!oldest) break;
    submissionCache.delete(oldest);
  }
}

export async function submitUrlscanScan(
  ioc: string,
  kind: 'domain' | 'url',
): Promise<UrlscanSubmissionResult> {
  let target: string;
  try {
    target = normalizeUrlscanScanTarget(ioc, kind);
  } catch {
    return actionError('errorUrlscanInvalidIoc');
  }

  let keyState: Awaited<ReturnType<typeof readApiKey>>;
  try {
    keyState = await readApiKey();
  } catch {
    return actionError('errorUrlscanUnavailable');
  }
  if (!keyState.ok) return keyState;

  const cached = getCachedSubmission(target);
  if (cached) return cached;
  const persisted = await getPersistedSubmission(target);
  if (persisted) return persisted;

  try {
    return await throttle('urlscan', async () => {
      const queuedCached = getCachedSubmission(target);
      if (queuedCached) return queuedCached;
      const queuedPersisted = await getPersistedSubmission(target);
      if (queuedPersisted) return queuedPersisted;

      const response = await httpClient.post(URLSCAN_SCAN_ENDPOINT, {
        headers: {
          Accept: 'application/json',
          'API-Key': keyState.key,
        },
        json: { url: target, visibility: 'unlisted' },
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        timeout: urlscanHttpTimeoutMs(),
      });
      const text = await readProviderResponseText(response);
      const intercepted = detectIntercepted(response.status, response.headers.get('Content-Type'), text);
      if (intercepted) return actionError(makeNetworkError(intercepted).errorKey!);
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text) as unknown;
        } catch {
          data = null;
        }
      }
      if (!response.ok) {
        const fields = urlscanHttpErrorFields(response.status, data, keyState.key);
        return actionError(fields.errorKey, fields.errorVars);
      }
      if (data == null) return actionError('errorUrlscanMalformed');

      const parsed = submissionResponseSchema.safeParse(data);
      if (!parsed.success) return actionError('errorUrlscanMalformed');
      const value: SubmissionSuccess = {
        ok: true,
        uuid: parsed.data.uuid.toLowerCase(),
        resultUrl: urlscanResultUrl(parsed.data.uuid),
        submittedUrl: parsed.data.url,
        visibility: parsed.data.visibility,
        reused: false,
      };
      setCachedSubmission(target, value);
      await persistSubmission(target, value);
      return value;
    });
  } catch {
    return actionError('errorUrlscanUnavailable');
  }
}

/** The submitted URL is the target; a redirect elsewhere cannot vouch for it. */
function scopedSubmittedResult(result: UrlscanSearchResult): UrlscanSearchResult {
  const submittedUrl = result.latest?.submittedUrl ?? '';
  return scopeUrlscanVerdictToTarget(result, { kind: 'url', value: submittedUrl });
}

export async function getUrlscanScanResult(uuidInput: string): Promise<UrlscanScanResult> {
  const uuid = String(uuidInput || '').trim().toLowerCase();
  if (!UUID_RE.test(uuid)) return actionError('errorUrlscanInvalidIoc');

  let keyState: Awaited<ReturnType<typeof readApiKey>>;
  try {
    keyState = await readApiKey();
  } catch {
    return actionError('errorUrlscanUnavailable');
  }
  if (!keyState.ok) return keyState;

  let response: IntegrationRequestResult<unknown>;
  try {
    response = await integrationRequest<unknown>({
      id: 'urlscan',
      url: `${URLSCAN_RESULT_ENDPOINT}/${uuid}/`,
      method: 'GET',
      headers: { Accept: 'application/json' },
      authHeader: { name: 'API-Key', value: keyState.key },
      timeoutMs: urlscanHttpTimeoutMs(),
    });
  } catch (error) {
    return actionError(isNetworkError(error) ? error.errorKey! : 'errorUrlscanUnavailable');
  }

  if (response.status === 404) return { ok: true, status: 'pending' };
  if (response.status === 410) {
    await forgetSubmission(uuid);
    return actionError('errorUrlscanScanExpired');
  }
  if (!response.ok) {
    const fields = urlscanHttpErrorFields(response.status, response.data, keyState.key);
    return actionError(fields.errorKey, fields.errorVars);
  }
  if (response.text && response.data == null) return actionError('errorUrlscanMalformed');

  try {
    const result: UrlscanScanResult = {
      ok: true,
      status: 'complete',
      result: scopedSubmittedResult(parseUrlscanResultResponse(response.data ?? {})),
    };
    await forgetSubmission(uuid);
    return result;
  } catch {
    return actionError('errorUrlscanMalformed');
  }
}

export async function resetUrlscanSubmissionCacheForTests(): Promise<void> {
  submissionCache.clear();
  const area = sessionArea();
  if (area) {
    try {
      await area.remove(SUBMISSION_SESSION_KEY);
    } catch {
      // no-op in tests without storage.session
    }
  }
}
