// Scan istatistikleri, recent/batch geçmişi ve tek yazım kuyruğu ile storage günceller.

import { buildRecentHistoryItem } from '@/shared/scan/history-trim';
import type { RecentHistoryItem, ScanPayload } from '@/shared/scan/legacy-payload';
import { refreshRecentItem } from '@/shared/scan/refresh-stored-result';
import { resolveAbuseDetail } from '@/shared/scan/peer-slot-read';
import {
  BATCH_HISTORY_KEY,
  localStorage,
  RECENT_HISTORY_KEY,
  storageGet,
  storageSet,
} from '@/services/storage';
import {
  dayKeyFromTs,
  STORAGE_KEYS,
} from '@/shared/core';
import { gzipToBase64, truncateCsvAtRowBoundary } from '@/shared/csv-pack';
import { logBackgroundError } from '@/shared/log-background-error';
import {
  DEFAULT_ANALYTICS_DAYS_KEEP,
  DEFAULT_ANALYTICS_VERSION,
  defaultAnalytics,
  normalizeAnalytics,
  pruneByDay,
  type Analytics,
} from '@/shared/analytics';

export const MAX_RECENT_ENTRIES = 100;
export const MAX_BATCH_HISTORY_ENTRIES = 10;
/** Batch history CSV body cap (chars, plain or gzip+base64) — keeps vtBatchHistory under quota. */
export const MAX_BATCH_HISTORY_CSV_CHARS = 100_000;

export const ANALYTICS_KEY = STORAGE_KEYS.analytics;
export const ANALYTICS_DAYS_KEEP = DEFAULT_ANALYTICS_DAYS_KEEP;
export const ANALYTICS_VERSION = DEFAULT_ANALYTICS_VERSION;

export interface ScanStatEntry {
  ts?: number;
  kind: string;
  threatLevel?: string;
  abuseScore?: number;
}

export interface BatchSummaryCounts {
  malicious: number;
  suspicious: number;
  clean: number;
  unknown?: number;
  error: number;
  empty: number;
}

export interface BatchSummaryByKind {
  ip: number;
  domain: number;
  url: number;
  file: number;
}

export interface BatchTopRiskItem {
  ioc: string;
  threatLevel: 'malicious' | 'suspicious' | 'clean';
  kind: string;
}

export interface BatchSummary {
  id: string;
  ts: number;
  fileName: string;
  total: number;
  /** Present only for a run that stopped early: how many lines were requested. */
  planned?: number;
  counts: BatchSummaryCounts;
  byKind: BatchSummaryByKind;
  topRiskItems: BatchTopRiskItem[];
  /** Plain CSV, used only when the packed form does not fit (row-boundary truncated). */
  csv: string;
  /** gzip+base64 CSV (full export); preferred over `csv` when present. */
  csvGz?: string;
  csvTruncated?: boolean;
  csvFileName: string;
}

export interface BatchRecentSummaryItem {
  type: 'batch-summary';
  id: string;
  ts: number;
  fileName: string;
  total: number;
  counts: BatchSummaryCounts;
}

let localDataWriteChain: Promise<void> = Promise.resolve();

// Storage yazımlarını sıraya alarak eşzamanlı güncellemelerde veri kaybını önler.
// Hata çağırana döner ve tam o anda bir kez loglanır (bir sonraki yazımı beklemez).
export function enqueueLocalDataWrite(run: () => Promise<void>): Promise<void> {
  const result = localDataWriteChain.then(run);
  localDataWriteChain = result.catch((err) => {
    logBackgroundError('analytics:writeChain', err);
  });
  return result;
}

// Ham batch özet verisini güvenli sınırlar ve varsayılanlarla normalize eder.
export function normalizeBatchSummary(raw: unknown): BatchSummary {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const counts =
    src.counts && typeof src.counts === 'object'
      ? (src.counts as Record<string, unknown>)
      : {};
  const byKind =
    src.byKind && typeof src.byKind === 'object'
      ? (src.byKind as Record<string, unknown>)
      : {};
  return {
    id: src.id ? String(src.id).slice(0, 120) : `batch-${Date.now()}`,
    ts: Number(src.ts) || Date.now(),
    fileName: src.fileName ? String(src.fileName).slice(0, 220) : '',
    total: Math.max(0, Number(src.total) || 0),
    ...(Number(src.planned) > (Number(src.total) || 0) ? { planned: Number(src.planned) } : {}),
    counts: {
      malicious: Math.max(0, Number(counts.malicious) || 0),
      suspicious: Math.max(0, Number(counts.suspicious) || 0),
      clean: Math.max(0, Number(counts.clean) || 0),
      unknown: Math.max(0, Number(counts.unknown) || 0),
      error: Math.max(0, Number(counts.error) || 0),
      empty: Math.max(0, Number(counts.empty) || 0),
    },
    byKind: {
      ip: Math.max(0, Number(byKind.ip) || 0),
      domain: Math.max(0, Number(byKind.domain) || 0),
      url: Math.max(0, Number(byKind.url) || 0),
      file: Math.max(0, Number(byKind.file) || 0),
    },
    topRiskItems: Array.isArray(src.topRiskItems)
      ? src.topRiskItems
          .slice(0, 8)
          .map((it) => {
            if (!it || typeof it !== 'object') {
              return null;
            }
            const row = it as Record<string, unknown>;
            return {
              ioc: row.ioc ? String(row.ioc).slice(0, 400) : '',
              threatLevel:
                row.threatLevel === 'malicious'
                  ? 'malicious'
                  : row.threatLevel === 'suspicious'
                    ? 'suspicious'
                    : 'clean',
              kind: row.kind ? String(row.kind).slice(0, 40) : '',
            } satisfies BatchTopRiskItem;
          })
          .filter((x): x is BatchTopRiskItem => x !== null)
      : [],
    ...(() => {
      const cut = truncateCsvAtRowBoundary(src.csv ? String(src.csv) : '', MAX_BATCH_HISTORY_CSV_CHARS);
      return { csv: cut.csv, csvTruncated: src.csvTruncated === true || cut.truncated };
    })(),
    csvFileName: src.csvFileName ? String(src.csvFileName).slice(0, 240) : '',
  };
}

// Batch tarama özetini geçmiş listelerine ekler ve recent geçmişe özet satırı yazar.
export async function appendBatchHistoryAndRecent(summaryRaw: unknown): Promise<void> {
  const summary = normalizeBatchSummary(summaryRaw);
  // Compress outside the write chain; the full CSV usually fits once packed (~10× smaller).
  const rawCsv = (summaryRaw as { csv?: unknown } | null)?.csv;
  if (typeof rawCsv === 'string' && rawCsv && summaryRaw && (summaryRaw as { csvTruncated?: unknown }).csvTruncated !== true) {
    try {
      const packed = await gzipToBase64(rawCsv);
      if (packed.length <= MAX_BATCH_HISTORY_CSV_CHARS) {
        summary.csvGz = packed;
        summary.csv = '';
        summary.csvTruncated = false;
      }
    } catch (err) {
      logBackgroundError('analytics:batchCsvPack', err);
    }
  }
  return enqueueLocalDataWrite(async () => {
    const data = await storageGet([BATCH_HISTORY_KEY, RECENT_HISTORY_KEY]);
    const batchList = Array.isArray(data[BATCH_HISTORY_KEY]) ? data[BATCH_HISTORY_KEY] : [];
    const recentList = Array.isArray(data[RECENT_HISTORY_KEY]) ? data[RECENT_HISTORY_KEY] : [];
    const nextBatch = [summary]
      .concat(
        batchList.filter((item) => {
          return item && (item as BatchSummary).id !== summary.id;
        }),
      )
      .slice(0, MAX_BATCH_HISTORY_ENTRIES);
    const summaryItem: BatchRecentSummaryItem = {
      type: 'batch-summary',
      id: summary.id,
      ts: summary.ts,
      fileName: summary.fileName,
      total: summary.total,
      counts: summary.counts,
    };
    const restRecent = recentList.filter((e) => {
      const entry = e as BatchRecentSummaryItem;
      return !(entry && entry.type === 'batch-summary' && entry.id === summaryItem.id);
    });
    const nextRecent = [summaryItem].concat(restRecent).slice(0, MAX_RECENT_ENTRIES);
    await storageSet({
      [BATCH_HISTORY_KEY]: nextBatch,
      [RECENT_HISTORY_KEY]: nextRecent,
    });
  });
}

// Analytics nesnesini okuyup mutator ile günceller ve storage'a yazar.
function updateAnalytics(mutator: (current: Analytics) => Analytics | void): Promise<void> {
  return enqueueLocalDataWrite(async () => {
    const stored = await localStorage.getItem(ANALYTICS_KEY);
    const current = normalizeAnalytics(stored, {
      version: ANALYTICS_VERSION,
      daysKeep: ANALYTICS_DAYS_KEEP,
    });
    const next = mutator(current) || current;
    next.byDay = pruneByDay(next.byDay, ANALYTICS_DAYS_KEEP);
    next.lastUpdated = Date.now();
    next.version = ANALYTICS_VERSION;
    await localStorage.setItem(ANALYTICS_KEY, next);
  });
}

// Başarılı scan payload'ından analitik sayaç girdisi üretir.
export function analyticsEntryFromPayload(payload: ScanPayload): ScanStatEntry {
  const entry: ScanStatEntry = {
    ts: Date.now(),
    kind: String(payload.iocKind ?? ''),
    threatLevel: payload.threatLevel,
  };
  if (payload.iocKind === 'ip') {
    const abuse =
      resolveAbuseDetail(payload) ||
      (payload.abuseipdb as { ok?: boolean; score?: number } | undefined);
    if (abuse && abuse.ok === true) {
      const score = abuse.score;
      if (score != null && Number.isFinite(Number(score))) {
        entry.abuseScore = Number(score);
      }
    }
  }
  return entry;
}

// Tek bir scan istatistiğini analytics sayaçlarına (tür, tehdit, günlük, abuse) uygular.
export function applyScanStatEntryToAnalytics(a: Analytics, entry: ScanStatEntry): void {
  if (!entry || !entry.kind) {
    return;
  }
  const kind = entry.kind;
  const level =
    entry.threatLevel === 'malicious'
      ? 'malicious'
      : entry.threatLevel === 'suspicious'
        ? 'suspicious'
        : entry.threatLevel === 'clean' ? 'clean' : 'unknown';
  const dayKey = dayKeyFromTs(entry.ts || Date.now());
  a.totalScans += 1;
  a.threats[level] = (a.threats[level] || 0) + 1;
  if (Object.prototype.hasOwnProperty.call(a.byKind, kind)) {
    a.byKind[kind as keyof typeof a.byKind] =
      (a.byKind[kind as keyof typeof a.byKind] || 0) + 1;
  }
  a.byDay[dayKey] = (a.byDay[dayKey] || 0) + 1;
  if (kind === 'ip') {
    if (!a.abuse || typeof a.abuse !== 'object') {
      a.abuse = { lookups: 0, high: 0, elevated: 0 };
    }
    if (entry.abuseScore != null && Number.isFinite(entry.abuseScore)) {
      a.abuse.lookups += 1;
      const sc = Number(entry.abuseScore);
      if (sc >= 75) {
        a.abuse.high += 1;
      } else if (sc >= 50) {
        a.abuse.elevated += 1;
      }
    }
  }
}

// Tek scan istatistiğini analytics storage'ına kaydeder.
export function recordScanStat(entry: ScanStatEntry): Promise<void> {
  if (!entry || !entry.kind) {
    return Promise.resolve();
  }
  return updateAnalytics((a) => {
    applyScanStatEntryToAnalytics(a, entry);
    return a;
  });
}

// Toplu scan istatistiklerini tek yazımda analytics'e işler.
export function recordScanStatsMany(entries: ScanStatEntry[]): Promise<void> {
  if (!entries || !entries.length) {
    return Promise.resolve();
  }
  return updateAnalytics((a) => {
    for (let i = 0; i < entries.length; i++) {
      applyScanStatEntryToAnalytics(a, entries[i]!);
    }
    return a;
  });
}

// Başarılı tek tarama sonucunu recent geçmişe ve analytics sayaçlarına atomik olarak yazar.
export async function persistSingleScanSuccess(payload: ScanPayload): Promise<void> {
  const item = buildRecentHistoryItem(payload);
  if (!item) {
    return;
  }
  return enqueueLocalDataWrite(async () => {
    const data = await storageGet([RECENT_HISTORY_KEY, ANALYTICS_KEY]);
    const list = Array.isArray(data[RECENT_HISTORY_KEY]) ? data[RECENT_HISTORY_KEY] : [];
    const rest = list.filter((e) => {
      const entry = e as { ioc?: string };
      return entry && entry.ioc !== item.ioc;
    });
    const nextList = [item].concat(rest).slice(0, MAX_RECENT_ENTRIES);
    const current = normalizeAnalytics(data[ANALYTICS_KEY], {
      version: ANALYTICS_VERSION,
      daysKeep: ANALYTICS_DAYS_KEEP,
    });
    applyScanStatEntryToAnalytics(current, analyticsEntryFromPayload(payload));
    current.byDay = pruneByDay(current.byDay, ANALYTICS_DAYS_KEEP);
    current.lastUpdated = Date.now();
    current.version = ANALYTICS_VERSION;
    await storageSet({
      [RECENT_HISTORY_KEY]: nextList,
      [ANALYTICS_KEY]: current,
    });
  });
}

/** Updates an existing recent row in place after a partial refresh; never adds or reorders rows. */
export async function refreshRecentHistoryEntry(
  ioc: string,
  iocKind: string,
  result: ScanPayload,
): Promise<void> {
  return enqueueLocalDataWrite(async () => {
    const data = await storageGet([RECENT_HISTORY_KEY]);
    const list = Array.isArray(data[RECENT_HISTORY_KEY])
      ? (data[RECENT_HISTORY_KEY] as RecentHistoryItem[])
      : [];
    const index = list.findIndex((row) => row?.ioc === ioc && row.kind === iocKind);
    const row = list[index];
    const updated = row ? refreshRecentItem(row, result) : null;
    if (!updated) return;
    await storageSet({ [RECENT_HISTORY_KEY]: list.map((entry, i) => (i === index ? updated : entry)) });
  });
}

// Eski sürüm analytics yoksa recent ve batch geçmişinden sayaçları geriye dönük doldurur.
export async function ensureAnalyticsBackfilled(): Promise<void> {
  return enqueueLocalDataWrite(async () => {
    const stored = await storageGet([
      ANALYTICS_KEY,
      RECENT_HISTORY_KEY,
      BATCH_HISTORY_KEY,
    ]);
    if (
      stored[ANALYTICS_KEY] &&
      Number((stored[ANALYTICS_KEY] as Analytics).version) === ANALYTICS_VERSION
    ) {
      return;
    }
    const recent = Array.isArray(stored[RECENT_HISTORY_KEY]) ? stored[RECENT_HISTORY_KEY] : [];
    const batches = Array.isArray(stored[BATCH_HISTORY_KEY]) ? stored[BATCH_HISTORY_KEY] : [];
    const a = defaultAnalytics(ANALYTICS_VERSION);
    recent.forEach((it) => {
      const row = it as Record<string, unknown>;
      if (!row || row.type === 'batch-summary') {
        return;
      }
      const entry: ScanStatEntry = {
        ts: Number(row.ts),
        kind: String(row.kind ?? ''),
        threatLevel: row.threatLevel as string | undefined,
      };
      const abuse = row.abuseipdb as { ok?: boolean; score?: number } | undefined;
      if (
        row.kind === 'ip' &&
        abuse &&
        abuse.ok === true &&
        abuse.score != null &&
        Number.isFinite(Number(abuse.score))
      ) {
        entry.abuseScore = Number(abuse.score);
      }
      applyScanStatEntryToAnalytics(a, entry);
    });
    batches.forEach((b) => {
      const batch = b as BatchSummary;
      if (!batch) {
        return;
      }
      const c = batch.counts || ({} as BatchSummaryCounts);
      const bk = batch.byKind || ({} as BatchSummaryByKind);
      const total = Math.max(0, Number(batch.total) || 0);
      a.totalScans += total;
      a.threats.malicious += Math.max(0, Number(c.malicious) || 0);
      a.threats.suspicious += Math.max(0, Number(c.suspicious) || 0);
      a.threats.clean += Math.max(0, Number(c.clean) || 0);
      a.threats.unknown += Math.max(0, Number(c.unknown) || 0);
      (['ip', 'domain', 'url', 'file'] as const).forEach((kk) => {
        a.byKind[kk] += Math.max(0, Number(bk[kk]) || 0);
      });
      if (total > 0) {
        const k = dayKeyFromTs(batch.ts);
        a.byDay[k] = (a.byDay[k] || 0) + total;
      }
    });
    a.byDay = pruneByDay(a.byDay, ANALYTICS_DAYS_KEEP);
    a.lastUpdated = Date.now();
    await storageSet({ [ANALYTICS_KEY]: a });
  });
}

// Uzantı başlangıcında analytics backfill işlemini tetikler.
export function initAnalytics(): void {
  void ensureAnalyticsBackfilled().catch((err) => logBackgroundError('analytics:backfill', err));
}
