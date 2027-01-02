// AbuseIPDB yanıtlarını ayrıştırır; skor, kategori özeti ve IP payload birleştirmesi yapar.

import type { SummaryDetailRow } from '@/shared/summary';
import {
  abuseThreatFromScore as abuseThreatFromScoreShared,
  combineIpThreatLevel as combineIpThreatLevelShared,
} from '@/shared/threat-level';

export const ABUSE_CATEGORIES: Record<number, string> = {
  1: 'DNS Compromise',
  2: 'DNS Poisoning',
  3: 'Fraud Orders',
  4: 'DDoS Attack',
  5: 'FTP Brute-Force',
  6: 'Ping of Death',
  7: 'Phishing',
  8: 'Fraud VoIP',
  9: 'Open Proxy',
  10: 'Web Spam',
  11: 'Email Spam',
  12: 'Blog Spam',
  13: 'VPN IP',
  14: 'Port Scan',
  15: 'Hacking',
  16: 'SQL Injection',
  17: 'Spoofing',
  18: 'Brute-Force',
  19: 'Bad Web Bot',
  20: 'Exploited Host',
  21: 'Web App Attack',
  22: 'SSH',
  23: 'IoT Targeted',
};

export type ThreatLevel = 'clean' | 'suspicious' | 'malicious' | 'unknown';

export interface AbuseReport {
  reportedAt?: string;
  categories?: number[];
}

export interface AbuseCategoryBreakdownItem {
  categoryId: number;
  categoryName: string;
  count: number;
}

export interface AbuseCategorySummary {
  categoryBreakdown: AbuseCategoryBreakdownItem[];
  lastReportedAt: string | null;
}

export interface AbuseLookupSuccess {
  ok: true;
  score: number | null;
  totalReports: number;
  windowDays: number;
  overallDays: number;
  includeReports: boolean;
  /** Reports were requested but could not be fetched (e.g. the separate /reports quota). */
  reportsUnavailable?: true;
  /** Undefined when /reports was not fetched — never a fabricated 0. */
  windowReportTotal?: number;
  fetchedReports?: number;
  lastReportedAt: string | null;
  countryCode: string | null;
  countryName: string | null;
  isp: string | null;
  domain: string | null;
  categoryBreakdown: AbuseCategoryBreakdownItem[];
  abuseLink: string;
}

export interface AbuseLookupFailure {
  ok: false;
  error: string;
  errorKey?: string;
  errorVars?: Record<string, string | number>;
  abuseStatus?: number | null;
}

export type AbuseLookupResult = AbuseLookupSuccess | AbuseLookupFailure;

export interface AbuseNotConfigured {
  ok: false;
  error: 'not_configured';
}

export type AbuseEnrichmentResult = AbuseLookupResult | AbuseNotConfigured;

// Rapor listesinden kategori sayımı ve en son rapor tarihini hesaplar.
export function buildAbuseCategorySummary(
  results: unknown,
  categoriesMap: Record<number, string> = ABUSE_CATEGORIES,
): AbuseCategorySummary {
  const counts = new Map<number, number>();
  let lastReportedAt: string | null = null;
  const list = Array.isArray(results) ? (results as AbuseReport[]) : [];

  for (let i = 0; i < list.length; i++) {
    const report = list[i];
    if (report?.reportedAt) {
      const currentDate = new Date(report.reportedAt);
      if (!Number.isNaN(currentDate.getTime())) {
        if (!lastReportedAt || currentDate > new Date(lastReportedAt)) {
          lastReportedAt = report.reportedAt;
        }
      }
    }
    const categories = Array.isArray(report?.categories) ? report.categories : [];
    for (let j = 0; j < categories.length; j++) {
      const categoryId = categories[j]!;
      counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
    }
  }

  return {
    categoryBreakdown: Array.from(counts.entries())
      .map(([categoryId, count]) => ({
        categoryId,
        categoryName: categoriesMap[categoryId] ?? `Unknown Category ${categoryId}`,
        count,
      }))
      .sort((a, b) => b.count - a.count || a.categoryId - b.categoryId),
    lastReportedAt,
  };
}

// AbuseIPDB HTTP durum kodunu i18n errorKey string'ine eşler.
export function classifyAbuseHttpError(status: unknown): string {
  const st = Number(status) || 0;
  if (st === 401 || st === 403) {
    return 'errorAbuseUnauthorized';
  }
  if (st === 429) {
    return 'errorAbuseRateLimit';
  }
  return 'errorAbuseGeneric';
}

// Abuse confidence score'u clean | suspicious | malicious seviyesine çevirir.
export function abuseThreatFromScore(score: unknown): ThreatLevel {
  return abuseThreatFromScoreShared(score) as ThreatLevel;
}

// VT ve AbuseIPDB tehdit seviyelerini birleşik IP threat level olarak döner.
export function combineIpThreatLevel(vtLevel: unknown, abuseScore: unknown): ThreatLevel {
  return combineIpThreatLevelShared(vtLevel, abuseScore) as ThreatLevel;
}

// AbuseIPDB başarılı yanıtından popup detay satırları üretir.
export function buildAbuseDetailRows(abuse: AbuseLookupSuccess | null | undefined): SummaryDetailRow[] {
  if (!abuse || abuse.ok !== true) {
    return [];
  }
  const rows: SummaryDetailRow[] = [];
  if (abuse.score != null && Number.isFinite(abuse.score)) {
    rows.push({ id: 'detailAbuseScore', value: `${abuse.score}/100` });
  }
  if (abuse.totalReports != null) {
    rows.push({
      id: 'detailAbuseReports',
      value: `${abuse.totalReports} (${abuse.overallDays || 365}d)`,
    });
  }
  if (abuse.lastReportedAt) {
    rows.push({ id: 'detailAbuseLastReported', value: String(abuse.lastReportedAt) });
  }
  const top = abuse.categoryBreakdown?.[0] ?? null;
  if (top) {
    rows.push({
      id: 'detailAbuseTopCategory',
      value: `#${top.categoryId} ${top.categoryName} (${top.count})`,
    });
  }
  return rows;
}
