import { assertPublicRoutableIp, detectIoc, isIpv6 } from '@/core/ioc/detect';
import { isLookupTimeoutError, makeProviderError } from '@/core/integrations/provider-error';
import { integrationRequest } from '@/services/integrations/http';
import { getCatalogEntry, type IocKindId } from '@/shared/integrations/catalog';
import { emptyOtxResult, parseOtxResponse } from './parse';

const meta = getCatalogEntry('otx')!;

export async function otxRequest(path: string, key: string, signal?: AbortSignal) {
  let response;
  try {
    response = await integrationRequest({ id: 'otx', url: meta.origins[0] + path,
      headers: { Accept: 'application/json' }, authHeader: { name: 'X-OTX-API-KEY', value: key },
      timeoutMs: meta.httpTimeoutMs, signal, redirect: 'error' });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (isLookupTimeoutError(error)) throw makeProviderError('OTX request timed out', 'errorPeerTimeout');
    throw makeProviderError('OTX is temporarily unavailable', 'errorOtxUnavailable');
  }
  if (!response.ok && response.status !== 404) {
    const errorKey = response.status === 401 || response.status === 403 ? 'errorOtxUnauthorized'
      : response.status === 429 ? 'errorOtxRateLimit'
      : response.status === 400 ? 'errorOtxInvalidIoc' : 'errorOtxUnavailable';
    throw makeProviderError(`OTX HTTP ${response.status}`, errorKey);
  }
  return response;
}

/** Read-only general context: one request, no URL/file submission or target fetch. */
export async function queryOtx(ioc: string, kind: IocKindId, key: string, signal?: AbortSignal) {
  const detected = detectIoc(ioc);
  if (detected.kind !== kind) throw makeProviderError('Invalid indicator', 'errorOtxInvalidIoc');
  ioc = detected.value;
  if (kind === 'ip') assertPublicRoutableIp(ioc);
  if (kind === 'url') {
    const host = new URL(ioc).hostname;
    if (detectIoc(host).kind === 'ip') assertPublicRoutableIp(host);
  }
  const type = kind === 'ip' ? isIpv6(ioc) ? 'IPv6' : 'IPv4' : kind === 'file' ? 'file' : kind;
  const response = await otxRequest(`/api/v1/indicators/${type}/${encodeURIComponent(ioc)}/general`, key, signal);
  return response.status === 404 ? emptyOtxResult(ioc, type) : parseOtxResponse(response.data, ioc, type);
}
