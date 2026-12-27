import { assertPublicRoutableIp, detectIoc } from '@/core/ioc/detect';
import { isNetworkError, makeProviderError, isLookupTimeoutError } from '@/core/integrations/provider-error';
import { integrationRequest } from '@/services/integrations/http';
import { getCatalogEntry, type IocKindId } from '@/shared/integrations/catalog';
import type { AbusechSourceId } from '@/shared/integrations/abusech';
import { parseAbusechResponse } from './parse';

/** Query only; no submissions, downloads or user-controlled endpoint URLs. */
export async function queryAbusech(
  id: AbusechSourceId, ioc: string, kind: IocKindId, key: string,
  opts: { signal?: AbortSignal; useThrottle?: boolean } = {},
) {
  const meta = getCatalogEntry(id)!;
  const detected = detectIoc(ioc);
  if (detected.kind !== kind || !(meta.capabilities.iocKinds as string[]).includes(kind)) {
    throw makeProviderError('Unsupported indicator', 'errorAbusechInvalidIoc');
  }
  ioc = detected.value;
  if (kind === 'ip') assertPublicRoutableIp(ioc);
  if (kind === 'url') {
    const host = new URL(ioc).hostname;
    if (detectIoc(host).kind === 'ip') assertPublicRoutableIp(host);
  }
  if (kind === 'url') {
    // Exact-match lookups: records carry no fragment, and scheme/host case is not significant.
    ioc = ioc.replace(/#.*$/s, '').replace(/^[a-z]+:\/\/[^/?#]+/i, (origin) => origin.toLowerCase());
  }
  let path = '/api/v1/';
  let body: string | URLSearchParams;
  if (id === 'threatfox') {
    if (kind === 'file' && ioc.length === 40) {
      throw makeProviderError('ThreatFox supports MD5 and SHA256 hashes', 'errorAbusechInvalidIoc');
    }
    body = JSON.stringify(kind === 'file'
      ? { query: 'search_hash', hash: ioc }
      : { query: 'search_ioc', search_term: ioc, exact_match: true });
  } else if (id === 'urlhaus') {
    path = kind === 'url' ? '/v1/url/' : '/v1/host/';
    body = new URLSearchParams(kind === 'url' ? { url: ioc } : { host: ioc });
  } else {
    body = new URLSearchParams({ query: 'get_info', hash: ioc });
  }
  let response;
  try {
    response = await integrationRequest({
      id, url: meta.origins[0] + path, method: 'POST', body,
      headers: { Accept: 'application/json', ...(id === 'threatfox' ? { 'Content-Type': 'application/json' } : {}) },
      authHeader: { name: 'Auth-Key', value: key },
      timeoutMs: meta.httpTimeoutMs, signal: opts.signal, useThrottle: opts.useThrottle,
      redirect: 'error',
    });
  } catch (error) {
    if (opts.signal?.aborted || isNetworkError(error)) throw error;
    if (isLookupTimeoutError(error)) throw makeProviderError('Provider request timed out', 'errorPeerTimeout');
    // Do not forward ky errors containing request headers / key material.
    throw makeProviderError('abuse.ch is temporarily unavailable', 'errorAbusechUnavailable');
  }
  if (!response.ok) {
    const errorKey = response.status === 401 || response.status === 403 ? 'errorAbusechUnauthorized'
      : response.status === 429 ? 'errorAbusechRateLimit'
      : response.status === 400 ? 'errorAbusechInvalidIoc' : 'errorAbusechUnavailable';
    throw makeProviderError(`abuse.ch HTTP ${response.status}`, errorKey);
  }
  return parseAbusechResponse(id, response.data, ioc, kind);
}
