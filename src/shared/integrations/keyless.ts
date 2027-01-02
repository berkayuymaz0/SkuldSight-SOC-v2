// Keyless sources (Shodan InternetDB, CIRCL hashlookup, SANS ISC, Layer3 Intel, Spamhaus DROP):
// result shapes and the wording shared by the popup card, page panel and copied summary.

import { INTEGRATION_CATALOG, type IocKindId } from '@/shared/integrations/catalog';

export const KEYLESS_TAB_ID = 'keyless';

const DISPLAY_NAMES = {
  internetdb: 'Shodan InternetDB',
  hashlookup: 'CIRCL hashlookup',
  dshield: 'SANS ISC',
  layer3intel: 'Layer3 Intel',
  spamhaus: 'Spamhaus DROP',
} as const;

/** Fits the provider grid, where the result stands next to the name. */
const SHORT_NAMES: Record<keyof typeof DISPLAY_NAMES, string> = {
  internetdb: 'Shodan',
  hashlookup: 'CIRCL',
  dshield: 'SANS ISC',
  layer3intel: 'Layer3',
  spamhaus: 'Spamhaus',
};

export type KeylessSourceId = keyof typeof DISPLAY_NAMES;

export interface KeylessSource {
  id: KeylessSourceId;
  name: string;
  shortName: string;
  labelKey: string;
  kinds: readonly IocKindId[];
  order: number;
}

export function isKeylessSourceId(id: string): id is KeylessSourceId {
  return Object.prototype.hasOwnProperty.call(DISPLAY_NAMES, id);
}

export const KEYLESS_SOURCES: readonly KeylessSource[] = INTEGRATION_CATALOG.flatMap((entry) =>
  isKeylessSourceId(entry.id)
    ? [{
        id: entry.id,
        name: DISPLAY_NAMES[entry.id],
        shortName: SHORT_NAMES[entry.id],
        labelKey: entry.displayNameKey,
        kinds: entry.capabilities.iocKinds,
        order: entry.resultCardOrder ?? 0,
      }]
    : [],
);

interface KeylessBase {
  ok: true;
  /** False means "the source has nothing", never "clean". */
  found: boolean;
  indicator: string;
}

export interface InternetdbResult extends KeylessBase {
  ports: number[];
  hostnames: string[];
  tags: string[];
  /** Exploited ones first, capped; `cveCount` is the full number. */
  cves: string[];
  cveCount: number;
  /** Subset of `cves` in the CISA KEV list. */
  kev: string[];
  kevCount: number;
  /** `unavailable`: the CVEs could not be checked against KEV. */
  kevState: 'none' | 'fresh' | 'stale' | 'unavailable';
  kevDate: string;
}

export interface HashlookupResult extends KeylessBase {
  knownMalicious: string;
  fileName: string;
  product: string;
  database: string;
}

export interface DshieldResult extends KeylessBase {
  reports: number;
  targets: number;
  firstSeen: string;
  lastSeen: string;
  sshAttempts: number;
  sshLastSeen: string;
  torExitSeen: string;
  /** `name (last seen date)`, newest first. */
  feeds: string[];
  network: string;
  asn: string;
  country: string;
}

export interface Layer3IntelResult extends KeylessBase {
  score: number;
  level: string;
  reasons: string[];
  addressType: string;
  flags: string[];
  asn: string;
  network: string;
  country: string;
}

export interface SpamhausResult extends KeylessBase {
  listed: boolean;
  cidr: string;
  sbl: string;
  listDate: string;
  stale: boolean;
}

type Detail = Record<string, unknown>;
type Translate = (key: string, vars?: Record<string, string | number>) => string;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const list = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === 'string' || typeof item === 'number').map(String)
    : [];

/** Documented fixed values: docs.layer3intel.com/docs/intel-api/vocabularies */
const LAYER3_VALUE_KEYS: Record<string, string> = {
  low: 'layer3LevelLow',
  medium: 'layer3LevelMedium',
  high: 'layer3LevelHigh',
  critical: 'layer3LevelCritical',
  residential: 'layer3Residential',
  business: 'layer3Business',
  mobile: 'layer3Mobile',
  isp: 'layer3Isp',
  hosting: 'layer3Hosting',
  unknown: 'layer3Unknown',
  not_announced: 'layer3NotAnnounced',
  isp_proxy: 'layer3IspProxy',
  datacenter_proxy: 'layer3DatacenterProxy',
  vpn: 'layer3Vpn',
  tor: 'layer3Tor',
  relay: 'layer3Relay',
  corporate_proxy: 'layer3CorporateProxy',
  drop_listed: 'layer3DropListed',
  recent_reassignment: 'layer3RecentReassignment',
  leased_unattributed: 'layer3LeasedUnattributed',
  nearby_vpn: 'layer3NearbyVpn',
  open_proxy_port: 'layer3OpenProxyPort',
  shared_address: 'layer3SharedAddress',
  known_crawler: 'layer3KnownCrawler',
  anonymizer: 'layer3Anonymizer',
  proxy: 'layer3Proxy',
};

/** A value added by the source later is shown as sent. */
const layer3Value = (value: string, t: Translate): string =>
  Object.prototype.hasOwnProperty.call(LAYER3_VALUE_KEYS, value) ? t(LAYER3_VALUE_KEYS[value]!) : value;

/** One short line: the chip, the page panel row and the summary header. */
export function keylessHeadline(id: KeylessSourceId, detail: Detail | undefined, t: Translate): string {
  if (id === 'spamhaus') return t(detail?.listed === true ? 'spamhausListed' : 'spamhausNotListed');
  if (detail?.found !== true) return t('abusechNoDataShort');
  if (id === 'layer3intel') return t('layer3Risk', { count: count(detail.score) });
  if (id === 'hashlookup') return t(text(detail.knownMalicious) ? 'hashlookupFlagged' : 'hashlookupKnown');
  if (id === 'dshield') {
    if (count(detail.reports) > 0) return t('dshieldReportsShort', { count: count(detail.reports) });
    const feeds = list(detail.feeds).length;
    return feeds > 0 ? t('dshieldFeedsShort', { count: feeds }) : t('dshieldActivityShort');
  }
  const parts = [t('internetdbPortsShort', { count: list(detail.ports).length })];
  if (count(detail.cveCount) > 0) parts.push(t('internetdbCvesShort', { count: count(detail.cveCount) }));
  if (count(detail.kevCount) > 0) parts.push(t('internetdbKevShort', { count: count(detail.kevCount) }));
  return parts.join(' · ');
}

/** The narrow provider cell has room for the most telling value only. */
export function keylessChip(id: KeylessSourceId, detail: Detail | undefined, t: Translate): string {
  if (id === 'spamhaus' && detail?.listed !== true) return t('usomNotListedCell');
  if (id === 'internetdb' && count(detail?.kevCount) > 0) return t('internetdbKevShort', { count: count(detail?.kevCount) });
  if (id === 'internetdb' && count(detail?.cveCount) > 0) return t('internetdbCvesShort', { count: count(detail?.cveCount) });
  return keylessHeadline(id, detail, t);
}

export interface KeylessFact {
  labelKey: string;
  value: string;
}

/** Non-empty label/value rows of a found result. */
export function keylessFacts(id: KeylessSourceId, detail: Detail | undefined, t: Translate): KeylessFact[] {
  if (detail?.ok !== true || detail.found !== true) return [];
  const number = (value: unknown): string => (count(value) > 0 ? String(count(value)) : '');
  let rows: [string, string][];
  if (id === 'internetdb') {
    const kev = new Set(list(detail.kev));
    const cves = list(detail.cves).map((cve) => (kev.has(cve) ? `${cve} (${t('internetdbKevMark')})` : cve));
    const more = count(detail.cveCount) - cves.length;
    if (cves.length > 0 && more > 0) cves.push(t('keylessMore', { count: more }));
    rows = [
      ['internetdbPorts', list(detail.ports).join(', ')],
      ['internetdbCves', cves.join(', ')],
      ['abusechTags', list(detail.tags).join(', ')],
      ['internetdbHostnames', list(detail.hostnames).join(', ')],
    ];
  } else if (id === 'hashlookup') {
    rows = [
      ['hashlookupMaliciousBy', text(detail.knownMalicious)],
      ['abusechFileName', text(detail.fileName)],
      ['hashlookupProduct', text(detail.product)],
      ['hashlookupDatabase', text(detail.database)],
    ];
  } else if (id === 'layer3intel') {
    const named = (values: string[]): string => values.map((value) => layer3Value(value, t)).join(', ');
    rows = [
      ['layer3Level', layer3Value(text(detail.level), t)],
      ['layer3Type', layer3Value(text(detail.addressType), t)],
      ['layer3Reasons', named(list(detail.reasons))],
      ['layer3Flags', named(list(detail.flags))],
      ['otxAsn', text(detail.asn)],
      ['dshieldNetwork', text(detail.network)],
      ['otxCountry', text(detail.country)],
    ];
  } else if (id === 'dshield') {
    rows = [
      ['dshieldReports', number(detail.reports)],
      ['dshieldTargets', number(detail.targets)],
      ['abusechFirstSeen', text(detail.firstSeen)],
      ['abusechLastSeen', text(detail.lastSeen)],
      ['dshieldSsh', count(detail.sshAttempts) > 0
        ? [number(detail.sshAttempts), text(detail.sshLastSeen) && `(${text(detail.sshLastSeen)})`].filter(Boolean).join(' ')
        : ''],
      ['dshieldTorExit', text(detail.torExitSeen)],
      ['dshieldFeeds', list(detail.feeds).join(', ')],
      ['dshieldNetwork', text(detail.network)],
      ['otxAsn', text(detail.asn)],
      ['otxCountry', text(detail.country)],
    ];
  } else {
    rows = [
      ['spamhausRange', text(detail.cidr)],
      ['spamhausSbl', text(detail.sbl)],
    ];
  }
  return rows.filter(([, value]) => value).map(([labelKey, value]) => ({ labelKey, value }));
}

/** What the reader must know to weigh the result: limits, inference, list age. */
export function keylessNotes(id: KeylessSourceId, detail: Detail | undefined, t: Translate): string[] {
  if (detail?.ok !== true) return [];
  if (id === 'spamhaus') {
    const notes = [t(detail.listed === true ? 'spamhausListedNote' : 'spamhausNotListedNote')];
    if (detail.stale === true) notes.push(t('keylessStaleList', { date: text(detail.listDate) }));
    return notes;
  }
  if (detail.found !== true) return [t('abusechNoData')];
  if (id === 'layer3intel') return [t('layer3Note')];
  if (id === 'dshield') return [t('dshieldNote')];
  if (id === 'hashlookup') return [t(text(detail.knownMalicious) ? 'hashlookupFlaggedNote' : 'hashlookupKnownNote')];
  if (count(detail.cveCount) === 0) return [];
  const notes = [t('internetdbCveNote')];
  if (detail.kevState === 'unavailable') notes.push(t('internetdbKevUnavailable'));
  if (detail.kevState === 'stale') notes.push(t('internetdbKevStale', { date: text(detail.kevDate) }));
  return notes;
}

/** Source page, built here from checked values; provider-supplied links are never used. */
export function keylessSourceUrl(id: KeylessSourceId, detail: Detail | undefined): string {
  const indicator = text(detail?.indicator);
  const ip = /^[0-9a-f.:]{3,45}$/i.test(indicator) ? encodeURIComponent(indicator) : '';
  if (id === 'internetdb') return ip ? `https://www.shodan.io/host/${ip}` : 'https://internetdb.shodan.io/';
  if (id === 'dshield') return ip ? `https://isc.sans.edu/ipinfo/${ip}` : 'https://isc.sans.edu/';
  if (id === 'layer3intel') return ip ? `https://layer3intel.com/context/${ip}` : 'https://layer3intel.com/context';
  if (id === 'hashlookup') return 'https://www.circl.lu/services/hashlookup/';
  const sbl = text(detail?.sbl);
  return /^SBL\d{1,12}$/.test(sbl)
    ? `https://check.spamhaus.org/sbl/query/${sbl}`
    : 'https://www.spamhaus.org/blocklists/do-not-route-or-peer/';
}

/** Details are flat, so stored scans keep a bounded copy of the same fields. */
export function trimKeylessDetail(raw: unknown): Detail | null {
  if (!raw || typeof raw !== 'object' || (raw as Detail).ok !== true) return null;
  const out: Detail = {};
  for (const [key, value] of Object.entries(raw as Detail).slice(0, 20)) {
    if (typeof value === 'string') out[key] = value.slice(0, 200);
    else if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) out[key] = value;
    else if (Array.isArray(value)) {
      out[key] = value
        .filter((item) => typeof item === 'string' || typeof item === 'number')
        .slice(0, 50)
        .map((item) => (typeof item === 'string' ? item.slice(0, 120) : item));
    }
  }
  return out;
}
