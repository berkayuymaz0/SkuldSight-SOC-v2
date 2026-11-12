/** Harici linki yalnız http(s) protokolüne izin vererek normalize eder; aksi `#`. */
export function normalizeExternalHttpUrl(rawUrl: string): string {
  const href = String(rawUrl || '').trim();
  if (!href) {
    return '#';
  }
  try {
    const parsed = new URL(href);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch {
    /* ignore */
  }
  return '#';
}
