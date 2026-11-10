const URLSCAN_RESULT_PATH = /^\/result\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/$/i;

export function urlscanResultUrl(uuid: unknown): string {
  const value = String(uuid ?? '').trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
    ? `https://urlscan.io/result/${value}/`
    : '';
}

export function sanitizeUrlscanResultUrl(rawUrl: unknown): string {
  const href = String(rawUrl ?? '').trim();
  if (!href) return '';
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'urlscan.io') return '';
    const match = URLSCAN_RESULT_PATH.exec(parsed.pathname);
    return match ? urlscanResultUrl(match[1]) : '';
  } catch {
    return '';
  }
}
