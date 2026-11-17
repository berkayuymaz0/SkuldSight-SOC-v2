import { z } from 'zod';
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
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) return malformed();
  const status = parsed.data.query_status;
  if (['no_result', 'no_results', 'hash_not_found', 'ioc_not_found'].includes(status)) return null;
  if (['no_api_key', 'auth_failed', 'invalid_auth_key', 'user_blacklisted'].includes(status)) {
    throw makeProviderError('abuse.ch authentication failed', 'errorAbusechUnauthorized');
  }
  if (['rate_limit', 'rate_limited', 'quota_exceeded'].includes(status)) {
    throw makeProviderError('abuse.ch rate limit reached', 'errorAbusechRateLimit');
  }
  if (['invalid_host', 'invalid_url', 'illegal_hash', 'no_hash_provided', 'invalid_search_term'].includes(status)) {
    throw makeProviderError('Invalid abuse.ch indicator', 'errorAbusechInvalidIoc');
  }
  if (status !== 'ok') return malformed();
  return parsed.data;
}

function normalizeMatch(row: Record<string, unknown>): AbusechMatch {
  const confidence = typeof row.confidence_level === 'number' && Number.isFinite(row.confidence_level)
    ? Math.min(100, Math.max(0, row.confidence_level)) : undefined;
  return {
    indicator: text(row.ioc || row.url || row.sha256_hash, 2048),
    malware: text(row.malware_printable || row.malware || row.signature),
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

export function parseAbusechResponse(
  id: AbusechSourceId, raw: unknown, ioc: string, kind: IocKindId,
): AbusechResult {
  const envelope = abusechEnvelope(raw);
  if (!envelope) return { ok: true, found: false, matches: [] };
  const matches: AbusechMatch[] = [];
  if (id === 'urlhaus') {
    // Host lookup returns matching URLs; URL lookup returns the record itself.
    const urlLookup = kind === 'url';
    const rows = urlLookup ? [envelope] : envelope.urls;
    if (!Array.isArray(rows)) return malformed();
    for (const value of rows.slice(0, 1000)) {
      const parsed = recordSchema.safeParse(value);
      if (!parsed.success || typeof parsed.data.url !== 'string') return malformed();
      const row = parsed.data;
      try {
        const url = new URL(String(row.url));
        if (!['http:', 'https:'].includes(url.protocol)) return malformed();
        if (urlLookup ? url.href !== new URL(ioc).href : url.hostname.toLowerCase() !== ioc.toLowerCase()) continue;
      } catch { return malformed(); }
      const match = normalizeMatch(row);
      match.reportUrl = sanitizeAbusechReportUrl(row.urlhaus_reference, id);
      matches.push(match);
      if (matches.length >= MAX_MATCHES) break;
    }
  } else {
    if (!Array.isArray(envelope.data)) return malformed();
    for (const value of envelope.data.slice(0, 1000)) {
      const parsed = recordSchema.safeParse(value);
      if (!parsed.success) return malformed();
      const row = parsed.data;
      if (id === 'threatfox') {
        if (typeof row.ioc !== 'string' || !row.ioc || typeof row.threat_type !== 'string') return malformed();
        // IP queries can yield ip:port records. Never accept substring/domain wildcard hits.
        if (kind !== 'file') {
          const returned = kind === 'ip' && row.ioc_type === 'ip:port'
            ? row.ioc.replace(/:\d+$/, '') : row.ioc;
          if (kind === 'url') {
            try {
              // URL host/scheme are case-insensitive; paths and queries are not.
              if (new URL(returned).href !== new URL(ioc).href) continue;
            } catch { return malformed(); }
          } else if (returned.toLowerCase() !== ioc.toLowerCase()) continue;
        }
      } else {
        if (typeof row.sha256_hash !== 'string' || !/^[a-f0-9]{64}$/i.test(row.sha256_hash)) return malformed();
        const hashField = ioc.length === 32 ? row.md5_hash : ioc.length === 40 ? row.sha1_hash : row.sha256_hash;
        if (typeof hashField !== 'string' || hashField.toLowerCase() !== ioc.toLowerCase()) continue;
      }
      const match = normalizeMatch(row);
      match.reportUrl = sanitizeAbusechReportUrl(
        id === 'threatfox' && /^\d+$/.test(String(row.id))
          ? `https://threatfox.abuse.ch/ioc/${String(row.id)}/`
          : id === 'malwarebazaar' ? `https://bazaar.abuse.ch/sample/${String(row.sha256_hash)}/` : '', id,
      );
      matches.push(match);
      if (matches.length >= MAX_MATCHES) break;
    }
  }
  return { ok: true, found: matches.length > 0, matches };
}
