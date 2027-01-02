// USOM zararlı bağlantılar (address) API — arama ve IOC tarama zenginleştirmesi.

import {
  USOM_ADDRESS_INDEX_URL,
  USOM_ADDRESS_PORTAL_URL,
  USOM_DESC_MAX_LEN,
  usomThreatFromCriticality,
} from '@/shared/feeds/usom-address';

import { getDomain } from 'tldts';

import { assertPublicRoutableIp, canonicalIp } from '@/core/ioc/detect';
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
    criticality_level: crit == null || crit === '' || !Number.isFinite(Number(crit)) ? null : Number(crit),
    connectiontype: src.connectiontype ? String(src.connectiontype).trim() : '',
  };
}

// IOC türünü USOM address type parametresine eşler (IPv6 kayıtları ayrı `ip6` tipindedir).
function iocKindToAddressType(kind: string, value = ''): UsomAddressType | null {
  switch (kind) {
    case 'ip':
      return value.includes(':') ? 'ip6' : 'ip';
    case 'domain':
      return 'domain';
    case 'url':
      return 'url';
    default:
      return null;
  }
}

function stripWww(host: string): string {
  return host.replace(/^www\./, '');
}

function canonicalDomain(value: string): string {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProto = raw.includes('://') ? raw : `http://${raw}`;
    return stripWww(new URL(withProto).hostname.replace(/\.$/, ''));
  } catch {
    return stripWww(raw.replace(/\/+$/, ''));
  }
}

/**
 * Scheme-less URL key: lower-case host (no www) + path (no trailing slash) + query.
 * USOM `url` records carry no scheme (`host/path/?q`), and a listed URL is hostile
 * over either scheme, so the scheme is not part of the identity.
 */
function canonicalUrlKey(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  try {
    const parsed = new URL(withProto);
    const host = stripWww(parsed.host.toLowerCase());
    return `${host}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
  } catch {
    return raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/+$/, '');
  }
}

/** USOM `q` is a substring search over the stored (scheme-less) address. */
export function usomSearchTerm(value: string, kind: string): string {
  if (kind === 'url') {
    const key = canonicalUrlKey(value);
    const queryAt = key.indexOf('?');
    return queryAt >= 0 ? key.slice(0, queryAt) : key;
  }
  if (kind === 'domain') return canonicalDomain(value);
  if (kind === 'ip') return canonicalIp(value);
  return String(value || '').trim();
}

/**
 * Listed record `hay` vs scanned `needle` (both canonical domains).
 * A subdomain of a listed domain is listed. A parent of a listed subdomain is
 * listed only within the record's own registrable site (PSL incl. private
 * suffixes): login.evil-bank.com ⇒ evil-bank.com, but x.blogspot.com ⇏ blogspot.com.
 */
function domainMatches(hay: string, needle: string): boolean {
  if (!hay || !needle) return false;
  if (hay === needle || needle.endsWith(`.${hay}`)) return true;
  if (!hay.endsWith(`.${needle}`)) return false;
  const site = getDomain(hay, { allowPrivateDomains: true });
  return !!site && (needle === site || needle.endsWith(`.${site}`));
}

function urlMatches(hay: string, needle: string): boolean {
  if (!hay || !needle) return false;
  // Exact, path-segment prefix, or same path with/without a query (no bare substring — G5).
  return (
    hay === needle ||
    hay.startsWith(`${needle}/`) ||
    needle.startsWith(`${hay}/`) ||
    (!needle.includes('?') && hay.startsWith(`${needle}?`)) ||
    (!hay.includes('?') && needle.startsWith(`${hay}?`))
  );
}

// IOC değeri ile USOM address kaydının eşleşip eşleşmediğini kontrol eder.
function addressMatchesIoc(address: UsomAddress, iocValue: string, kind: string): boolean {
  if (kind === 'domain') return domainMatches(canonicalDomain(address.url), canonicalDomain(iocValue));
  if (kind === 'url') return urlMatches(canonicalUrlKey(address.url), canonicalUrlKey(iocValue));
  if (kind === 'ip') {
    const needle = canonicalIp(iocValue);
    return !!needle && canonicalIp(address.url) === needle;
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
    if (!json || typeof json !== 'object' || Array.isArray(json) || !Array.isArray(json.models)) {
      return { ok: false, models: [], totalCount: 0, page: 0, pageCount: 0, error: 'Unexpected USOM response', errorKey: 'errorUsomGeneric' };
    }
    const list = json.models;
    const models = list
      .map(normalizeUsomAddress)
      .filter((x): x is UsomAddress => !!x)
      .slice(0, USOM_ADDRESS_MAX_RESULTS);
    if (list.length > 0 && models.length === 0) {
      return { ok: false, models: [], totalCount: 0, page: 0, pageCount: 0, error: 'Unexpected USOM response', errorKey: 'errorUsomGeneric' };
    }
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

function hostOfUrl(value: string): string {
  try {
    return new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return '';
  }
}

/**
 * A URL whose host USOM lists as a domain/IP is listed too. Only asked when no
 * `url` record matched, so a direct URL hit costs a single request.
 */
async function lookupUrlHost(
  url: string,
  opts: { signal?: AbortSignal },
): Promise<{ match: UsomAddress; totalCount: number } | { failed: UsomAddressSearchResult } | null> {
  const host = hostOfUrl(url);
  if (!host) return null;
  const isIp = /^[\d.]+$/.test(host) || host.includes(':');
  const kind = isIp ? 'ip' : 'domain';
  if (isIp) {
    try {
      assertPublicRoutableIp(host);
    } catch {
      return null;
    }
  }
  const result = await searchUsomAddresses(
    { q: usomSearchTerm(host, kind), type: iocKindToAddressType(kind, host) ?? kind },
    opts,
  );
  if (!result.ok) return { failed: result };
  const match = result.models.find((item) => addressMatchesIoc(item, host, kind));
  return match ? { match, totalCount: result.totalCount } : null;
}

function failedLookup(result: UsomAddressSearchResult): UsomLookupResult {
  return {
    ok: false,
    applicable: true,
    listed: false,
    error: result.error || 'search_failed',
    ...(result.errorKey ? { errorKey: result.errorKey } : {}),
    ...(result.errorVars ? { errorVars: result.errorVars } : {}),
  };
}

// IOC taraması için USOM zararlı bağlantı listesinde eşleşme arar.
export async function lookupUsomForIoc(
  value: string,
  kind: string,
  opts: { signal?: AbortSignal } = {},
): Promise<UsomLookupResult> {
  const raw = String(value || '').trim();
  const addressType = iocKindToAddressType(kind, raw);
  if (!addressType) {
    return { ok: true, applicable: false, listed: false };
  }

  const q = usomSearchTerm(raw, kind);
  if (!q) {
    return { ok: false, applicable: true, listed: false, error: 'empty_ioc' };
  }

  try {
    if (kind === 'ip') {
      assertPublicRoutableIp(raw);
    }
    const result = await searchUsomAddresses({ q, type: addressType }, { signal: opts.signal });
    if (!result.ok) {
      return failedLookup(result);
    }

    let match = result.models.find((item) => addressMatchesIoc(item, raw, kind));
    let totalCount = result.totalCount;
    if (!match && kind === 'url') {
      const hostHit = await lookupUrlHost(raw, opts);
      // Half an answer is not "not listed".
      if (hostHit && 'failed' in hostHit) {
        return failedLookup(hostHit.failed);
      }
      if (hostHit) {
        match = hostHit.match;
        totalCount = hostHit.totalCount;
      }
    }
    return {
      ok: true,
      applicable: true,
      listed: !!match,
      match,
      totalCount,
      criticality: match?.criticality_level ?? null,
    };
  } catch (err) {
    if (opts.signal?.aborted) {
      throw err;
    }
    const mapped = toLookupError(err, 'USOM lookup failed');
    return {
      ok: false,
      applicable: true,
      listed: false,
      error: mapped.error,
      errorKey: mapped.errorKey || 'errorUsomGeneric',
      ...(mapped.errorVars ? { errorVars: mapped.errorVars } : {}),
    };
  }
}
