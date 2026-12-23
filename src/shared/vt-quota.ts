// VirusTotal daily quota warning — one threshold for popup and options.

/** True when a tenth or less of the daily allowance is left. */
export function isVtQuotaLow(remaining: number, allowed: number): boolean {
  return remaining <= Math.max(1, Math.floor(allowed * 0.1));
}
