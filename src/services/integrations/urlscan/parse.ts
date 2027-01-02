import { getDomain } from 'tldts';
import { z } from 'zod';
import { urlscanResultUrl } from '@/shared/integrations/urlscan';

export type UrlscanClassification = 'malicious' | 'legitimate' | 'unknown';

export interface UrlscanLatestScan {
  uuid: string;
  scannedAt: string;
  submittedUrl: string;
  pageUrl: string;
  source: string;
  method: string;
  tags: string[];
  domain: string;
  ip: string;
  title: string;
  country: string;
  server: string;
  redirected: string;
  httpStatus: string;
  domainAgeDays: number | null;
  asn: string;
  asnName: string;
  ptr: string;
  requestCount: number | null;
  uniqueIpCount: number | null;
  uniqueCountryCount: number | null;
  dataLength: number | null;
  tlsIssuer: string;
  tlsValidDays: number | null;
  tlsAgeDays: number | null;
  tlsValidFrom: string;
  score: number | null;
  malicious: boolean | null;
  categories: string[];
  brands: string[];
  resultUrl: string;
}

export interface UrlscanSearchResult {
  ok: true;
  found: boolean;
  total: number;
  classification: UrlscanClassification;
  searchDateLimitDays: number | null;
  latest: UrlscanLatestScan | null;
  /** The scan was found but its Result API verdict could not be fetched. */
  verdictUnavailable?: true;
}

export interface UrlscanVerdict {
  classification: UrlscanClassification;
  score: number | null;
  malicious: boolean | null;
  categories: string[];
  brands: string[];
}

const looseObjectSchema = z.record(z.string(), z.unknown());

const searchResultSchema = z
  .object({
    _id: z.string().optional(),
    _timestamp: z.string().optional(),
    task: looseObjectSchema.optional(),
    page: looseObjectSchema.optional(),
    stats: looseObjectSchema.optional(),
    verdicts: looseObjectSchema.optional(),
  })
  .passthrough();

const searchResponseSchema = z
  .object({
    results: z.array(searchResultSchema).max(100),
    total: z.number().finite().nonnegative().optional(),
    search_date_limit_days: z.number().finite().nonnegative().optional(),
  })
  .passthrough();

const resultResponseSchema = z
  .object({
    verdicts: looseObjectSchema.optional(),
  })
  .passthrough();

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function boundedString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeHttpUrl(value: unknown): string {
  const raw = boundedString(value, 2_048);
  if (!raw) {
    return '';
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function finiteScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(-100, Math.min(100, value));
}

function nonNegativeInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

function booleanOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12);
}

function brandNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value
    .map((item) => {
      const brand = asRecord(item);
      return boundedString(brand?.name, 120) || boundedString(brand?.key, 120);
    })
    .filter(Boolean);
  return [...new Set(names)].slice(0, 8);
}

function normalizeIsoDate(value: unknown): string {
  const raw = boundedString(value, 64);
  if (!raw || !Number.isFinite(Date.parse(raw))) {
    return '';
  }
  return new Date(raw).toISOString();
}

function validUuid(value: unknown): string {
  const raw = boundedString(value, 64).toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(raw)
    ? raw
    : '';
}

function verdictFields(verdicts: Record<string, unknown> | undefined): {
  score: number | null;
  malicious: boolean | null;
  categories: string[];
  brands: string[];
} {
  const urlscan = asRecord(verdicts?.urlscan);
  const urlscanCategories = stringArray(urlscan?.categories);
  return {
    score: finiteScore(urlscan?.score) ?? finiteScore(verdicts?.score),
    malicious: booleanOrNull(urlscan?.malicious) ?? booleanOrNull(verdicts?.malicious),
    categories:
      urlscanCategories.length > 0
        ? urlscanCategories
        : stringArray(verdicts?.categories),
    brands: brandNames(urlscan?.brands),
  };
}

export function classifyUrlscanVerdict(
  malicious: boolean | null,
  score: number | null,
): UrlscanClassification {
  if (malicious === true) {
    return 'malicious';
  }
  if (malicious === false && score != null && score < 0) {
    return 'legitimate';
  }
  return 'unknown';
}

function normalizeLatest(row: z.infer<typeof searchResultSchema>): UrlscanLatestScan {
  const task = row.task ?? {};
  const page = row.page ?? {};
  const stats = row.stats ?? {};
  const verdict = verdictFields(row.verdicts);
  const uuid = validUuid(task.uuid) || validUuid(row._id);
  return {
    uuid,
    scannedAt: normalizeIsoDate(task.time) || normalizeIsoDate(row._timestamp),
    submittedUrl: safeHttpUrl(task.url),
    pageUrl: safeHttpUrl(page.url),
    source: boundedString(task.source, 80),
    method: boundedString(task.method, 40),
    tags: stringArray(task.tags),
    domain: boundedString(page.domain ?? task.domain, 253),
    ip: boundedString(page.ip, 64),
    title: boundedString(page.title, 240),
    country: boundedString(page.country, 8),
    server: boundedString(page.server, 120),
    redirected: boundedString(page.redirected, 40),
    httpStatus: boundedString(page.status, 16),
    domainAgeDays:
      nonNegativeInteger(page.domainAgeDays) ?? nonNegativeInteger(page.apexDomainAgeDays),
    asn: boundedString(page.asn, 40),
    asnName: boundedString(page.asnname, 160),
    ptr: boundedString(page.ptr, 253),
    requestCount: nonNegativeInteger(stats.requests),
    uniqueIpCount: nonNegativeInteger(stats.uniqIPs),
    uniqueCountryCount: nonNegativeInteger(stats.uniqCountries),
    dataLength: nonNegativeInteger(stats.dataLength),
    tlsIssuer: boundedString(page.tlsIssuer, 180),
    tlsValidDays: nonNegativeInteger(page.tlsValidDays),
    tlsAgeDays: nonNegativeInteger(page.tlsAgeDays),
    tlsValidFrom: normalizeIsoDate(page.tlsValidFrom),
    score: verdict.score,
    malicious: verdict.malicious,
    categories: verdict.categories,
    brands: verdict.brands,
    resultUrl: urlscanResultUrl(uuid),
  };
}

export function emptyUrlscanResult(): UrlscanSearchResult {
  return {
    ok: true,
    found: false,
    total: 0,
    classification: 'unknown',
    searchDateLimitDays: null,
    latest: null,
  };
}

/** Result API verdicts.urlscan fields — Search API omits these on some plans. */
export function parseUrlscanResultVerdict(value: unknown): UrlscanVerdict {
  const parsed = resultResponseSchema.parse(value);
  const verdicts = parsed.verdicts ?? {};
  const urlscan = asRecord(verdicts.urlscan);
  const score = finiteScore(urlscan?.score);
  const malicious = booleanOrNull(urlscan?.malicious);
  return {
    classification: classifyUrlscanVerdict(malicious, score),
    score,
    malicious,
    categories: stringArray(urlscan?.categories),
    brands: brandNames(urlscan?.brands),
  };
}

/** Result API yanıtını Search API ile aynı kart modeline dönüştürür. */
export function parseUrlscanResultResponse(value: unknown): UrlscanSearchResult {
  const parsed = searchResultSchema.parse(value);
  const latest = normalizeLatest(parsed);
  if (!latest.uuid) {
    throw new Error('URLScan.io result UUID is missing');
  }
  return {
    ok: true,
    found: true,
    total: 1,
    classification: classifyUrlscanVerdict(latest.malicious, latest.score),
    searchDateLimitDays: null,
    latest,
  };
}

export function withUrlscanVerdict(
  result: UrlscanSearchResult,
  verdict: UrlscanVerdict,
): UrlscanSearchResult {
  if (!result.latest) return result;
  return {
    ...result,
    classification: verdict.classification,
    latest: {
      ...result.latest,
      score: verdict.score,
      malicious: verdict.malicious,
      categories:
        verdict.categories.length > 0 ? verdict.categories : result.latest.categories,
      brands: verdict.brands.length > 0 ? verdict.brands : result.latest.brands,
    },
  };
}

export function parseUrlscanSearchResponse(value: unknown): UrlscanSearchResult {
  const parsed = searchResponseSchema.parse(value);
  const latest = parsed.results[0] ? normalizeLatest(parsed.results[0]) : null;
  const total = Math.max(0, Math.floor(parsed.total ?? parsed.results.length));
  return {
    ok: true,
    found: parsed.results.length > 0,
    total,
    classification: latest
      ? classifyUrlscanVerdict(latest.malicious, latest.score)
      : 'unknown',
    searchDateLimitDays:
      parsed.search_date_limit_days == null
        ? null
        : Math.floor(parsed.search_date_limit_days),
    latest,
  };
}

/**
 * True when the first Search API hit already carries the URLScan engine verdict.
 * The Result API returns the same verdict for the same scan UUID, so fetching it
 * again only spends quota and a rate-limiter slot.
 */
export function searchHitHasEngineVerdict(value: unknown): boolean {
  const results = asRecord(value)?.results;
  const first = Array.isArray(results) ? asRecord(results[0]) : undefined;
  const urlscan = asRecord(asRecord(first?.verdicts)?.urlscan);
  return typeof urlscan?.malicious === 'boolean' && finiteScore(urlscan?.score) != null;
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return '';
  }
}

function siteOf(host: string): string {
  const clean = host.trim().toLowerCase().replace(/\.$/, '');
  return clean ? getDomain(clean, { allowPrivateDomains: true }) || clean : '';
}

/**
 * A "legitimate" verdict describes the page the scanner finally landed on. When
 * that page is on another site (cloaking redirect to a well-known brand, or a
 * search hit matched only through task.domain/task.url), the verdict says
 * nothing about the queried target, so it must not become a "clean" claim.
 * Malicious verdicts are kept: a hostile redirect chain is still evidence.
 */
export function scopeUrlscanVerdictToTarget(
  result: UrlscanSearchResult,
  target: { kind: string; value: string },
): UrlscanSearchResult {
  const latest = result.latest;
  if (result.classification !== 'legitimate' || !latest) return result;
  let matches = false;
  if (target.kind === 'ip') {
    matches = !!latest.ip && latest.ip.toLowerCase() === target.value.trim().toLowerCase();
  } else {
    const targetHost = target.kind === 'url' ? hostOf(target.value) : target.value;
    const pageHost = hostOf(latest.pageUrl) || latest.domain;
    const targetSite = siteOf(targetHost);
    matches = !!targetSite && targetSite === siteOf(pageHost);
  }
  return matches ? result : { ...result, classification: 'unknown' };
}
