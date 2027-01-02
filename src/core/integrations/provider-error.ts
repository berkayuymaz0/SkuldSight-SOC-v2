// Lookup / provider hata tipi (entegrasyon-nötr, Chrome-free).

export interface ProviderError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string | number>;
}

export function makeProviderError(
  message: string,
  errorKey?: string,
  errorVars?: Record<string, string | number>,
): ProviderError {
  const err = new Error(message) as ProviderError;
  if (errorKey) {
    err.errorKey = errorKey;
  }
  if (errorVars) {
    err.errorVars = errorVars;
  }
  return err;
}

/** The answer did not come from the provider, or none came: proxy, block page, lost connection. */
const NETWORK_ERRORS = {
  dropped: ['Connection to the source failed', 'errorNetworkFailed'],
  page: ['Received a web page instead of data', 'errorNetworkPage'],
  proxyAuth: ['The proxy server requires sign-in', 'errorNetworkProxyAuth'],
} as const;
export type NetworkErrorKind = keyof typeof NETWORK_ERRORS;

export function makeNetworkError(kind: NetworkErrorKind): ProviderError {
  const [message, errorKey] = NETWORK_ERRORS[kind];
  return makeProviderError(message, errorKey);
}

/** Provider clients rethrow these unchanged instead of blaming the source or the API key. */
export function isNetworkError(err: unknown): err is ProviderError {
  const key = (err as ProviderError | undefined)?.errorKey;
  return Object.values(NETWORK_ERRORS).some(([, errorKey]) => errorKey === key);
}

/**
 * Tells a proxy sign-in or a web page (block page, login page, bot check) from an answer
 * of the API. 429 and 5xx keep their own meaning whatever their body looks like.
 */
export function detectIntercepted(
  status: number,
  contentType: string | null | undefined,
  text: string,
): 'page' | 'proxyAuth' | null {
  if (status === 407) return 'proxyAuth';
  if (status === 429 || status >= 500) return null;
  const start = text.slice(0, 200).trimStart();
  const isPage = /^<(?:!doctype html|html|head|body)\b/i.test(start) ||
    (start.startsWith('<') && /^text\/html\b/i.test(contentType ?? ''));
  return isPage ? 'page' : null;
}

/** Catch → lookup error fields; preserves errorKey/errorVars when present. */
export function isLookupTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const e = err as { name?: string; message?: string; code?: string };
  if (e.name === 'TimeoutError') {
    return true;
  }
  // AbortSignal.timeout often surfaces as AbortError with timeout wording
  if (e.name === 'AbortError') {
    const msg = String(e.message || '').toLowerCase();
    if (msg.includes('timeout') || msg.includes('timed out')) {
      return true;
    }
  }
  return false;
}

export function toLookupError(
  err: unknown,
  fallback = 'lookup failed',
): { error: string; errorKey?: string; errorVars?: Record<string, string | number> } {
  const e = err as ProviderError | undefined;
  const message =
    e?.message && String(e.message).trim() ? String(e.message) : fallback;
  const out: {
    error: string;
    errorKey?: string;
    errorVars?: Record<string, string | number>;
  } = {
    error: message,
  };
  if (e?.errorKey) {
    out.errorKey = e.errorKey;
  }
  if (e?.errorVars) {
    out.errorVars = e.errorVars;
  }
  if (isLookupTimeoutError(err)) {
    out.errorKey = out.errorKey ?? 'errorPeerTimeout';
  }
  return out;
}
