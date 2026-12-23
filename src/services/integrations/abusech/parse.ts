import { z } from 'zod';
import { canonicalIp } from '@/core/ioc/detect';
import { makeProviderError } from '@/core/integrations/provider-error';
import { sanitizeAbusechReportUrl, type AbusechMatch, type AbusechResult, type AbusechSourceId } from '@/shared/integrations/abusech';
import type { IocKindId } from '@/shared/integrations/catalog';

const recordSchema = z.record(z.string(), z.unknown());
const envelopeSchema = z.object({ query_status: z.string() }).passthrough();
const MAX_MATCHES = 10;

function text(value: unknown, max = 256): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

export function abusechDate(value: unknown): string {
  const raw = text(value, 40).trim();
  if (!raw) return '';
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}( UTC)?$/.test(raw)
    ? raw.replace(' UTC', '').replace(' ', 'T') + 'Z' : raw;
  const date = Date.parse(normalized);
  return Number.isFinite(date) ? new Date(date).toISOString() : '';
}

function malformed(): never {
  throw makeProviderError('Unexpected abuse.ch response', 'errorAbusechMalformed');
}

/** Validates application-level errors even when the HTTP status is 200. */
export function abusechEnvelope(raw: unknown): Record<string, unknown> | null {
  // The URLhaus host documentation spells the field `query_staus`; accept either.
  const source = raw && typeof raw === 'object' && !('query_status' in raw) && 'query_staus' in raw
    ? { ...raw, query_status: raw.query_staus } : raw;
  const parsed = envelopeSchema.safeParse(source);
  if (!parsed.success) return malformed();
  const status = parsed.data.query_status;
  if (['no_result', 'no_results', 'hash_not_found', 'ioc_not_found'].includes(status)) return null;
  if (['no_api_key', 'auth_failed', 'invalid_auth_key', 'unknown_auth_key', 'user_blacklisted'].includes(status)) {
    throw makeProviderError('abuse.ch authentication failed', 'errorAbusechUnauthorized');
  }
  if (['rate_limit', 'rate_limited', 'quota_exceeded'].includes(status)) {
    throw makeProviderError('abuse.ch rate limit reached', 'errorAbusechRateLimit');
  }
  if (status === 'no_hash_provided' || /^(invalid|illegal)_/.test(status)) {
    throw makeProviderError('Invalid abuse.ch indicator', 'errorAbusechInvalidIoc');
  }
  if (status !== 'ok') return malformed();
  return parsed.data;
}

/** URLhaus URL records name the malware family only on the payloads they served. */
function payloadSignature(payloads: unknown): unknown {
  if (!Array.isArray(payloads)) return '';
  return payloads.slice(0, 100)
    .map((p: { signature?: unknown } | null) => p?.signature)
    .find((s) => typeof s === 'string' && s) ?? '';
}

function normalizeMatch(row: Record<string, unknown>): AbusechMatch {
  // Other numbers in these APIs arrive as strings ("url_count": "120"); read both forms.
  const rawConfidence = typeof row.confidence_level === 'string' && row.confidence_level.trim()
    ? Number(row.confidence_level) : row.confidence_level;
  const confidence = typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
    ? Math.min(100, Math.max(0, rawConfidence)) : undefined;
  return {
    indicator: text(row.ioc || row.url || row.sha256_hash, 2048),
    malware: text(row.malware_printable || row.malware || row.signature || payloadSignature(row.payloads)),
    threatType: text(row.threat_type || row.threat),
    firstSeen: abusechDate(row.first_seen || row.firstseen || row.date_added),
    lastSeen: abusechDate(row.last_seen || row.last_online),
    ...(confidence != null ? { confidence } : {}),
    tags: Array.isArray(row.tags) ? row.tags.filter((v): v is string => typeof v === 'string').slice(0, 12).map(v => v.slice(0, 80)) : [],
    reporter: text(row.reporter),
    status: text(row.url_status),
    fileName: text(row.file_name),
    fileType: text(row.file_type),
    reportUrl: '',
  };
}

/** Comparable URL: scheme/host case, default port and fragment do not change the target. */
function urlKey(value: string): string | null {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

/** Host of a ThreatFox `ip:port` value; IPv6 may be bracketed. */
function ipFromIoc(value: string, hasPort: boolean): string {
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  return canonicalIp(bracketed ? bracketed[1]! : hasPort ? value.replace(/:\d+$/, '') : value);
}

/** true/false: the row does / does not describe the queried indicator; null: unreadable row. */
function rowMatches(
  id: AbusechSourceId, row: Record<string, unknown>, ioc: string, kind: IocKindId,
): boolean | null {
  if (id === 'malwarebazaar') {
    if (typeof row.sha256_hash !== 'string' || !/^[a-f0-9]{64}$/i.test(row.sha256_hash)) return null;
    const hash = ioc.length === 32 ? row.md5_hash : ioc.length === 40 ? row.sha1_hash : row.sha256_hash;
    return typeof hash === 'string' && hash.toLowerCase() === ioc.toLowerCase();
  }
  if (id === 'urlhaus') {
    const key = typeof row.url === 'string' ? urlKey(row.url) : null;
    if (!key) return null;
    return kind === 'url' ? key === urlKey(ioc) : canonicalIp(new URL(key).hostname) === canonicalIp(ioc);
  }
  if (typeof row.ioc !== 'string' || !row.ioc || typeof row.threat_type !== 'string') return null;
  // A hash search returns the indicators linked to that file, not the hash itself.
  if (kind === 'file') return true;
  // IP queries can yield ip:port records. Never accept substring/domain wildcard hits.
  if (kind === 'ip') return ipFromIoc(row.ioc, row.ioc_type === 'ip:port') === canonicalIp(ioc);
  if (kind === 'url') {
    const key = urlKey(row.ioc);
    return key !== null && key === urlKey(ioc);
  }
  return row.ioc.toLowerCase() === ioc.toLowerCase();
}

/** Records that decide the verdict come first, so the MAX_MATCHES cut cannot drop them. */
function relevance(id: AbusechSourceId, match: AbusechMatch): number {
  if (id === 'threatfox') return match.confidence ?? -1;
  return match.status === 'online' ? 1 : 0;
}

export function parseAbusechResponse(
  id: AbusechSourceId, raw: unknown, ioc: string, kind: IocKindId,
): AbusechResult {
  const envelope = abusechEnvelope(raw);
  if (!envelope) return { ok: true, found: false, matches: [] };
  // URLhaus: a host lookup returns matching URLs; a URL lookup returns the record itself.
  const rows = id !== 'urlhaus' ? envelope.data : kind === 'url' ? [envelope] : envelope.urls;
  if (!Array.isArray(rows)) return malformed();
  const matches: AbusechMatch[] = [];
  let unreadable = 0;
  for (const value of rows.slice(0, 1000)) {
    const parsed = recordSchema.safeParse(value);
    const matched = parsed.success ? rowMatches(id, parsed.data, ioc, kind) : null;
    if (!parsed.success || matched === null) {
      unreadable += 1;
      continue;
    }
    if (!matched) continue;
    const row = parsed.data;
    const match = normalizeMatch(row);
    match.reportUrl = sanitizeAbusechReportUrl(
      id === 'urlhaus' ? row.urlhaus_reference
        : id === 'malwarebazaar' ? `https://bazaar.abuse.ch/sample/${String(row.sha256_hash)}/`
          : /^\d+$/.test(String(row.id)) ? `https://threatfox.abuse.ch/ioc/${String(row.id)}/` : '', id,
    );
    matches.push(match);
  }
  // One odd record must not hide the others, but "no data" may not be claimed past unread rows.
  if (!matches.length && unreadable) return malformed();
  matches.sort((a, b) => relevance(id, b) - relevance(id, a));
  return { ok: true, found: matches.length > 0, matches: matches.slice(0, MAX_MATCHES) };
}
