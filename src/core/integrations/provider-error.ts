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
