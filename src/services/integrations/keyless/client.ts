import { isNetworkError, isLookupTimeoutError, makeProviderError } from '@/core/integrations/provider-error';
import { integrationRequest } from '@/services/integrations/http';
import type { KeylessSourceId } from '@/shared/integrations/keyless';

/** JSON object of a keyless GET; null when the source answers 404 "no information". */
export async function keylessGet(
  id: KeylessSourceId,
  url: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  let response;
  try {
    response = await integrationRequest({
      id, url, headers: { Accept: 'application/json' }, signal, redirect: 'error',
    });
  } catch (error) {
    if (signal?.aborted || isNetworkError(error)) throw error;
    throw isLookupTimeoutError(error)
      ? makeProviderError('Provider request timed out', 'errorPeerTimeout')
      : makeProviderError('Source unavailable', 'errorKeylessUnavailable');
  }
  const { data, status } = response;
  const isObject = !!data && typeof data === 'object' && !Array.isArray(data);
  if (status === 404 && isObject) return null;
  if (!response.ok && status !== 404) {
    throw makeProviderError(`HTTP ${status}`, status === 429 ? 'errorKeylessRateLimit'
      : status === 400 || status === 422 ? 'errorKeylessInvalidIoc' : 'errorKeylessUnavailable');
  }
  if (!isObject) throw malformedAnswer();
  return data as Record<string, unknown>;
}

export function malformedAnswer(): Error {
  return makeProviderError('Unexpected response', 'errorKeylessMalformed');
}
