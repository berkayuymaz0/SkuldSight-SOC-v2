// Provider JSON → bounded result shapes. Every answer must be about the asked indicator.

import { canonicalIp } from '@/core/ioc/detect';
import type { DshieldResult, HashlookupResult, InternetdbResult, Layer3IntelResult } from '@/shared/integrations/keyless';
import { malformedAnswer } from './client';

type Json = Record<string, unknown>;

const MAX_CVES = 10;

const record = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const text = (value: unknown, max = 200): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const count = (value: unknown): number => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const day = (value: unknown): string => /^\d{4}-\d{2}-\d{2}/.exec(text(value))?.[0] ?? '';
const texts = (value: unknown, max: number): string[] =>
  Array.isArray(value) ? [...new Set(value.map((item) => text(item, 120)).filter(Boolean))].slice(0, max) : [];

/** Valid, unique CVE ids; newest year first. */
export function cveIds(value: unknown): string[] {
  return texts(value, 5_000)
    .filter((id) => /^CVE-\d{4}-\d{4,}$/.test(id))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

export function parseInternetdb(data: Json | null, ip: string): InternetdbResult {
  const base: InternetdbResult = {
    ok: true, found: false, indicator: ip, ports: [], hostnames: [], tags: [],
    cves: [], cveCount: 0, kev: [], kevCount: 0, kevState: 'none', kevDate: '',
  };
  if (!data) return base;
  if (canonicalIp(text(data.ip)) !== canonicalIp(ip) || !Array.isArray(data.ports)) throw malformedAnswer();
  return {
    ...base,
    found: true,
    ports: data.ports.filter((p): p is number => Number.isInteger(p) && p > 0 && p < 65_536).slice(0, 50),
    hostnames: texts(data.hostnames, 5),
    tags: texts(data.tags, 10),
  };
}

/** Exploited CVEs first; `kevIds` null means the KEV list could not be read. */
export function withCves(
  result: InternetdbResult,
  ids: string[],
  kev: { ids: ReadonlySet<string>; stale: boolean; date: string } | null,
): InternetdbResult {
  if (ids.length === 0) return result;
  const exploited = kev ? ids.filter((id) => kev.ids.has(id)) : [];
  const marked = new Set(exploited);
  const cves = [...exploited, ...ids.filter((id) => !marked.has(id))].slice(0, MAX_CVES);
  return {
    ...result,
    cves,
    cveCount: ids.length,
    kev: cves.filter((id) => marked.has(id)),
    kevCount: exploited.length,
    kevState: !kev ? 'unavailable' : kev.stale ? 'stale' : 'fresh',
    kevDate: kev?.date ?? '',
  };
}

export const HASH_FIELDS: Record<number, { path: string; field: string }> = {
  32: { path: 'md5', field: 'MD5' },
  40: { path: 'sha1', field: 'SHA-1' },
  64: { path: 'sha256', field: 'SHA-256' },
};

export function parseHashlookup(data: Json | null, hash: string): HashlookupResult {
  const base: HashlookupResult = {
    ok: true, found: false, indicator: hash, knownMalicious: '', fileName: '', product: '', database: '',
  };
  if (!data) return base;
  if (text(data[HASH_FIELDS[hash.length]?.field ?? '']).toLowerCase() !== hash.toLowerCase()) throw malformedAnswer();
  const flagged = data.KnownMalicious;
  return {
    ...base,
    found: true,
    knownMalicious: Array.isArray(flagged) ? texts(flagged, 5).join(', ') : text(flagged),
    fileName: text(data.FileName),
    product: text(record(data.ProductCode).ProductName),
    database: text(data.db) || text(data.source),
  };
}

export function parseLayer3Intel(data: Json | null, ip: string): Layer3IntelResult {
  const risk = record(data?.risk);
  const score = risk.score;
  const level = text(risk.level, 16);
  const addressType = text(data?.type, 60);
  if (!data || data.ip !== ip || !addressType || typeof score !== 'number' ||
      !Number.isInteger(score) || score < 0 || score > 100 ||
      !['low', 'medium', 'high', 'critical'].includes(level)) throw malformedAnswer();

  const flags = record(data.flags);
  const location = record(data.location);
  const map = record(data.proxy_map);
  // Counts describe the entire /24. Only an explicit per-address flag identifies an exit.
  const exits = map.exits_24;
  const regular = map.always_on_24;
  const validExits = typeof exits === 'number' && Number.isInteger(exits) && exits >= 0 && exits <= 256;
  const operators = record(data.privacy).operators;
  const network = record(data.network);
  const asn = count(network.asn);
  return {
    ok: true, found: true, indicator: ip, score, level, addressType,
    reasons: texts(risk.reasons, 10),
    sharing: text(data.sharing, 32),
    prefix: text(network.prefix, 32),
    rpki: text(network.rpki, 24),
    networkType: text(network.type, 50),
    city: text(location.city, 80),
    region: text(location.region, 80),
    registered: day(network.registered),
    ...(typeof flags.residential_proxy === 'boolean' && { residentialProxy: flags.residential_proxy }),
    ...(validExits && { exits24: exits }),
    ...(validExits && typeof regular === 'number' && Number.isInteger(regular) &&
      regular >= 0 && regular <= exits && { alwaysOn24: regular }),
    operators: Array.isArray(operators)
      ? texts(operators.slice(0, 10).map(item => record(item).name), 10) : [],
    flags: ['anonymizer', 'proxy', 'vpn', 'tor', 'relay', 'hosting'].filter((flag) => flags[flag] === true),
    asn: asn ? `AS${asn}` : '',
    network: text(network.name, 120),
    country: text(record(data.location).country, 2),
  };
}

export function parseDshield(data: Json | null, ip: string): DshieldResult {
  const row = record(data?.ip);
  // Unknown spellings are answered with another record's totals and `number: false`.
  if (row.number !== ip) throw malformedAnswer();
  const ssh = record(row.ssh);
  const feeds = Object.entries(record(row.threatfeeds))
    .map(([name, seen]) => ({ name: text(name, 40), last: day(record(seen).lastseen) }))
    .filter((feed) => feed.name)
    .sort((a, b) => b.last.localeCompare(a.last));
  const reports = count(row.count);
  const sshAttempts = count(ssh.attempts);
  const asn = count(row.as);
  return {
    ok: true,
    found: reports > 0 || sshAttempts > 0 || feeds.length > 0 || count(record(row.weblogs).count) > 0,
    indicator: ip,
    reports,
    targets: count(row.attacks),
    firstSeen: day(row.mindate),
    lastSeen: day(row.maxdate),
    sshAttempts,
    sshLastSeen: day(ssh.end),
    torExitSeen: feeds.find((feed) => feed.name === 'torexit')?.last ?? '',
    feeds: feeds.slice(0, 8).map((feed) => (feed.last ? `${feed.name} (${feed.last})` : feed.name)),
    network: text(row.network, 60),
    asn: asn ? [`AS${asn}`, text(row.asname, 80)].filter(Boolean).join(' ') : '',
    country: asn ? text(row.ascountry, 3) : '',
  };
}
