// USOM zararlı bağlantılar (address) API — arama ve IOC tarama zenginleştirmesi.

import {
  USOM_ADDRESS_INDEX_URL,
  USOM_ADDRESS_PORTAL_URL,
  USOM_DESC_MAX_LEN,
  usomThreatFromCriticality,
} from '@/shared/feeds/usom-address';

import { integrationRequest } from '@/services/http-client';
import { getCatalogEntry } from '@/shared/integrations/catalog';
import { toLookupError } from '@/core/integrations/provider-error';
import { PEER_LOOKUP_TIMEOUT_MS } from '@/shared/scan/timeouts';

export { USOM_ADDRESS_INDEX_URL, USOM_ADDRESS_PORTAL_URL, usomThreatFromCriticality };

const USOM_ADDRESS_MAX_RESULTS = 50;
const USOM_URL_MAX_LEN = 2048;

function usomHttpTimeoutMs(): number {
  const fromCatalog = getCatalogEntry('usom')?.httpTimeoutMs;
  if (typeof fromCatalog === 'number' && fromCatalog > 0) {
    return fromCatalog;
  }
  // Keep under PEER_LOOKUP_TIMEOUT_MS budget with retries
  return Math.min(12_000, PEER_LOOKUP_TIMEOUT_MS);
}

/** USOM HTTP durum → i18n errorKey. */
export function classifyUsomHttpError(status: unknown): string {
  const st = Number(status) || 0;
  if (st === 401 || st === 403) {
    return 'errorUsomUnauthorized';
  }
  if (st === 429) {
    return 'errorUsomRateLimit';
  }
  return 'errorUsomGeneric';
}

export type UsomAddressType = 'domain' | 'url' | 'ip' | 'ip6' | 'ip6net';

export interface UsomAddress {
  id: number;
  url: string;
  type: string;
  desc: string;
  source: string;
  date: string;
  criticality_level: number | null;
  connectiontype: string;
}

export interface UsomAddressSearchQuery {
  q?: string;
  type?: UsomAddressType | '';
  criticality?: number;
  page?: number;
}

export interface UsomAddressSearchResult {
  ok: boolean;
  models: UsomAddress[];
  totalCount: number;
  page: number;
  pageCount: number;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

export interface UsomLookupResult {
  ok: boolean;
  applicable: boolean;
  listed: boolean;
  match?: UsomAddress;
  totalCount?: number;
  criticality?: number | null;
  error?: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

// API satırını güvenli sınırlarla UsomAddress struct'ına dönüştürür.
export function normalizeUsomAddress(row: unknown): UsomAddress | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  const src = row as Record<string, unknown>;
  const url = src.url ? String(src.url).trim().slice(0, USOM_URL_MAX_LEN) : '';
  if (!url) {
    return null;
  }
  const crit = src.criticality_level;
  return {
    id: Number(src.id) || 0,
    url,
    type: src.type ? String(src.type).trim() : '',
    desc: src.desc ? String(src.desc).slice(0, USOM_DESC_MAX_LEN) : '',
    source: src.source ? String(src.source).trim() : '',
    date: src.date ? String(src.date).trim() : '',
    criticality_level:
      typeof crit === 'number' && Number.isFinite(crit) ? crit : crit != null ? Number(crit) : null,
    connectiontype: src.connectiontype ? String(src.connectiontype).trim() : '',
  };
}

// IOC türünü USOM address type parametresine eşler.
function iocKindToAddressType(kind: string): UsomAddressType | null {
  switch (kind) {
    case 'ip':
      return 'ip';
    case 'domain':
      return 'domain';
    case 'url':
      return 'url';
    default:
      return null;
  }
}

// Karşılaştırma için URL/domain değerini normalize eder.
function normalizeAddressValue(value: string, kind: string): string {
  let s = String(value || '').trim().toLowerCase();
  if (!s) {
    return '';
  }
  if (kind === 'url') {
    s = s.replace(/\/+$/, '');
    try {
      const parsed = new URL(s);
      return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
    } catch {
      return s;
    }
  }
  if (kind === 'domain') {
    return s.replace(/^www\./, '').replace(/\/+$/, '');
  }
  return s;
}

// USOM address kaydının url alanını normalize eder.
function normalizeAddressUrlField(url: string, kind: string): string {
  const raw = String(url || '').trim().toLowerCase();
  if (!raw) {
    return '';
  }
  if (kind === 'domain') {
    try {
      const withProto = raw.includes('://') ? raw : `https://${raw}`;
      const parsed = new URL(withProto);
      return parsed.hostname.replace(/^www\./, '');
    } catch {
      return raw.replace(/^www\./, '').replace(/\/+$/, '');
    }
  }
  if (kind === 'url') {
    return normalizeAddressValue(raw, 'url');
  }
  return raw;
}

// IOC değeri ile USOM address kaydının eşleşip eşleşmediğini kontrol eder.
function addressMatchesIoc(address: UsomAddress, iocValue: string, kind: string): boolean {
  const needle = normalizeAddressValue(iocValue, kind);
  const hay = normalizeAddressUrlField(address.url, kind);
  if (!needle || !hay) {
    return false;
  }
  if (needle === hay) {
    return true;
  }
  if (kind === 'domain') {
    return hay === needle || hay.endsWith(`.${needle}`) || needle.endsWith(`.${hay}`);
  }
  if (kind === 'ip') {
    return hay === needle;
  }
  if (kind === 'url') {
    // Exact or path-segment prefix only (no bare substring — G5).
    return (
      hay === needle ||
      hay.startsWith(`${needle}/`) ||
      needle.startsWith(`${hay}/`)
    );
  }
  return false;
}

/** @internal Test / debug: IOC ↔ USOM address eşleşmesi. */
export function usomAddressMatchesIoc(
  address: UsomAddress,
  iocValue: string,
  kind: string,
): boolean {
  return addressMatchesIoc(address, iocValue, kind);
}

// USOM zararlı bağlantılar API'sinde arama yapar.
export async function searchUsomAddresses(
  query: UsomAddressSearchQuery = {},
  opts: { signal?: AbortSignal } = {},
): Promise<UsomAddressSearchResult> {
  const q = String(query.q ?? '').trim();
  const url = new URL(USOM_ADDRESS_INDEX_URL);
  if (q) {
    url.searchParams.set('q', q);
  }
  if (query.type) {
    url.searchParams.set('type', String(query.type));
  }
  if (query.criticality != null && Number.isFinite(query.criticality)) {
    url.searchParams.set('criticality_level', String(query.criticality));
  }
  const page = Number(query.page) || 1;
  if (page > 1) {
    url.searchParams.set('page', String(page));
  }
  url.searchParams.set('per-page', String(USOM_ADDRESS_MAX_RESULTS));

  try {
    const { ok, status, text } = await integrationRequest({
      id: 'usom',
      url: url.toString(),
      method: 'GET',
      signal: opts.signal,
      responseType: 'text',
      timeoutMs: usomHttpTimeoutMs(),
    });
    if (!ok) {
      return {
        ok: false,
        models: [],
        totalCount: 0,
        page: 0,
        pageCount: 0,
        error: `HTTP ${status}`,
        errorKey: classifyUsomHttpError(status),
      };
    }
    let json: {
      models?: unknown[];
      totalCount?: number;
      page?: number;
      pageCount?: number;
    } | null = null;
    try {
      json = JSON.parse(text) as {
        models?: unknown[];
        totalCount?: number;
        page?: number;
        pageCount?: number;
      };
    } catch {
      return { ok: false, models: [], totalCount: 0, page: 0, pageCount: 0, error: 'Invalid JSON', errorKey: 'errorUsomGeneric' };
    }
    const list = Array.isArray(json?.models) ? json.models : [];
    const models = list
      .map(normalizeUsomAddress)
      .filter((x): x is UsomAddress => !!x)
      .slice(0, USOM_ADDRESS_MAX_RESULTS);
    return {
      ok: true,
      models,
      totalCount: Number(json?.totalCount) || models.length,
      page: Number(json?.page) || 0,
      pageCount: Number(json?.pageCount) || 0,
    };
  } catch (err) {
    if (opts.signal?.aborted) {
      throw err;
    }
    const mapped = toLookupError(err, 'USOM address search failed');
    return {
      ok: false,
      models: [],
      totalCount: 0,
      page: 0,
      pageCount: 0,
      error: mapped.error,
      ...(mapped.errorKey ? { errorKey: mapped.errorKey } : {}),
      ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
    };
  }
}

// IOC taraması için USOM zararlı bağlantı listesinde eşleşme arar.
export async function lookupUsomForIoc(
  value: string,
  kind: string,
  opts: { signal?: AbortSignal } = {},
): Promise<UsomLookupResult> {
  const addressType = iocKindToAddressType(kind);
  if (!addressType) {
    return { ok: true, applicable: false, listed: false };
  }

  const q = String(value || '').trim();
  if (!q) {
    return { ok: false, applicable: true, listed: false, error: 'empty_ioc' };
  }

  try {
    const result = await searchUsomAddresses({ q, type: addressType }, { signal: opts.signal });
    if (!result.ok) {
      return {
        ok: false,
        applicable: true,
        listed: false,
        error: result.error || 'search_failed',
        ...(result.errorKey ? { errorKey: result.errorKey } : {}),
        ...(result.errorVars ? { errorVars: result.errorVars } : {}),
      };
    }

    const match = result.models.find((item) => addressMatchesIoc(item, q, kind));
    return {
      ok: true,
      applicable: true,
      listed: !!match,
      match,
      totalCount: result.totalCount,
      criticality: match?.criticality_level ?? null,
    };
  } catch (err) {
    if (opts.signal?.aborted) {
      throw err;
    }
    const mapped = toLookupError(err, 'lookup_failed');
    return {
      ok: false,
      applicable: true,
      listed: false,
      error: mapped.error,
      ...(mapped.errorKey ? { errorKey: mapped.errorKey } : {}),
      ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
    };
  }
}

