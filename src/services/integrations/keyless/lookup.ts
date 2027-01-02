import { peerData, type IntegrationLookupResult, type PeerSignals } from '@/core/integrations';
import { toLookupError } from '@/core/integrations/provider-error';
import { assertPublicRoutableIp } from '@/core/ioc/detect';
import { parseIpNumber } from '@/core/ioc/cidr';
import { getKevIds, matchSpamhausDrop } from '@/services/reference-lists';
import type { LookupContext } from '@/services/integrations/types';
import { getCatalogEntry, type IocKindId } from '@/shared/integrations/catalog';
import type { KeylessSourceId, SpamhausResult } from '@/shared/integrations/keyless';
import { keylessGet } from './client';
import { lookupLayer3Report } from './layer3-report';
import { cveIds, HASH_FIELDS, parseDshield, parseHashlookup, parseInternetdb, parseLayer3Intel, withCves } from './parse';

type Answer = { detail: object; signals: PeerSignals } | null;

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

async function internetdb(ip: string, signal?: AbortSignal): Promise<Answer> {
  const data = await keylessGet('internetdb', `https://internetdb.shodan.io/${encodeURIComponent(ip)}`, signal);
  const result = parseInternetdb(data, ip);
  const ids = cveIds(data?.vulns);
  let kev = null;
  if (ids.length > 0) {
    try {
      const list = await getKevIds(signal);
      kev = { ids: list.ids, stale: list.stale, date: isoDay(list.fetchedAt) };
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return { detail: withCves(result, ids, kev), signals: { threatLevel: 'unknown' } };
}

async function hashlookup(hash: string, signal?: AbortSignal): Promise<Answer> {
  const path = HASH_FIELDS[hash.length]?.path;
  if (!path) return null;
  const detail = parseHashlookup(
    await keylessGet('hashlookup', `https://hashlookup.circl.lu/lookup/${path}/${encodeURIComponent(hash)}`, signal),
    hash,
  );
  // Suspicious, not malicious: the flag also covers harmless test files such as EICAR.
  return { detail, signals: { threatLevel: detail.knownMalicious ? 'suspicious' : 'unknown' } };
}

async function dshield(ip: string, signal?: AbortSignal): Promise<Answer> {
  // The API has no IPv6 records and answers with unrelated totals.
  if (ip.includes(':')) return null;
  const data = await keylessGet('dshield', `https://isc.sans.edu/api/ip/${ip}?json`, signal);
  return { detail: parseDshield(data, ip), signals: { threatLevel: 'unknown' } };
}

async function layer3intel(ip: string, signal?: AbortSignal): Promise<Answer> {
  if (ip.includes(':')) return null;
  const data = await keylessGet('layer3intel', `https://api.layer3intel.com/open/${encodeURIComponent(ip)}`, signal);
  const detail = parseLayer3Intel(data, ip);
  const report = await lookupLayer3Report(ip, signal);
  return { detail: { ...detail, ...report }, signals: { threatLevel: 'unknown' } };
}

async function spamhaus(ip: string, signal?: AbortSignal): Promise<Answer> {
  if (!parseIpNumber(ip)) return null;
  const { match, fetchedAt, stale } = await matchSpamhausDrop(ip, signal);
  const detail: SpamhausResult = {
    ok: true, found: !!match, listed: !!match, indicator: ip,
    cidr: match?.cidr ?? '', sbl: match?.sbl ?? '', listDate: isoDay(fetchedAt), stale,
  };
  return { detail, signals: { threatLevel: match ? 'suspicious' : 'unknown', listed: !!match } };
}

const LOOKUPS: Record<KeylessSourceId, (value: string, signal?: AbortSignal) => Promise<Answer>> = {
  internetdb, hashlookup, dshield, layer3intel, spamhaus,
};

export async function lookupKeyless(id: KeylessSourceId, ctx: LookupContext): Promise<IntegrationLookupResult> {
  const { kind, value } = ctx.detected;
  if (!getCatalogEntry(id)!.capabilities.iocKinds.includes(kind as IocKindId)) {
    return { integrationId: id, status: 'skipped' };
  }
  try {
    if (kind === 'ip') assertPublicRoutableIp(value);
    const answer = await LOOKUPS[id](value, ctx.signal);
    if (!answer) return { integrationId: id, status: 'skipped' };
    return { integrationId: id, status: 'ok', data: peerData(answer.detail, answer.signals) };
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    return { integrationId: id, status: 'error', ...toLookupError(error, 'Lookup failed') };
  }
}
