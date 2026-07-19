// Scan provider hata tipi (entegrasyon-nötr).

export interface ProviderError extends Error {
  errorKey?: string;
  errorVars?: Record<string, string>;
}

export function makeProviderError(
  message: string,
  errorKey?: string,
  errorVars?: Record<string, string>,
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
