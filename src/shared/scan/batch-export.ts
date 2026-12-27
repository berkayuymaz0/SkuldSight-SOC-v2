// Toplu tarama satırları, CSV ve geçmiş özeti — popup ve arka plan aynı kaydı üretir.

import type { ScanResultPayload } from '@/core/schemas/ui-scan-payload';
import { resolveErrorMessage, t } from '@/i18n';
import { escapeCsvField } from '@/shared/csv-escape';
import { INTEGRATION_CATALOG } from '@/shared/integrations/catalog';
import {
  peerSignals,
  resolveAbuseDetail,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';

export interface BatchExportRow {
  source_file: string;
  line_no: number;
  input_raw: string;
  input_scanned: string;
  status: string;
  ioc: string;
  type: string;
  threat: string;
  /** Names of the sources behind the overall threat. */
  flagged_by: string;
  mal: string | number;
  susp: string | number;
  und: string | number;
  harmless: string | number;
  timeout: string | number;
  failure: string | number;
  detected_engines: string | number;
  total_engines: string | number;
  ratio: string;
  rep: string | number;
  permalink: string;
  error: string;
  detail_creation_date: string;
  detail_first_seen: string;
  detail_last_seen: string;
  detail_last_analysis: string;
  detail_registrar: string;
  detail_country: string;
  detail_asn: string;
  detail_as_owner: string;
  detail_tags: string;
  suggested_label: string;
  threat_severity: string;
  details_summary: string;
  abuse_enabled: string;
  abuse_confidence_score: string | number;
  abuse_total_reports: string | number;
  abuse_overall_window_days: string | number;
  abuse_recent_reports: string | number;
  abuse_top_category: string;
  abuse_last_reported_utc: string;
  vt_threat_level: string;
  abuse_threat_level: string;
  scanned_at: string;
}

export interface BatchSummaryRow {
  status: string;
  threat: string;
  ioc: string;
  type: string;
}

export interface BatchExportContext {
  fileName: string;
  useAbuse: boolean;
}

const BATCH_CSV_COLUMN_DEFS: Array<[string, keyof BatchExportRow]> = [
  ['batchCsvSourceFile', 'source_file'],
  ['batchCsvRowNo', 'line_no'],
  ['batchCsvInputOriginal', 'input_raw'],
  ['batchCsvInputNormalized', 'input_scanned'],
  ['batchCsvScanStatus', 'status'],
  ['batchCsvIoc', 'ioc'],
  ['batchCsvIocType', 'type'],
  ['batchCsvOverallThreat', 'threat'],
  ['batchCsvFlaggedBy', 'flagged_by'],
  ['batchCsvVtThreat', 'vt_threat_level'],
  ['batchCsvAbuseThreat', 'abuse_threat_level'],
  ['batchCsvVtMalicious', 'mal'],
  ['batchCsvVtSuspicious', 'susp'],
  ['batchCsvVtUndetected', 'und'],
  ['batchCsvVtHarmless', 'harmless'],
  ['batchCsvVtTimeout', 'timeout'],
  ['batchCsvVtFailure', 'failure'],
  ['batchCsvDetectedEngines', 'detected_engines'],
  ['batchCsvTotalEngines', 'total_engines'],
  ['batchCsvDetectionRatio', 'ratio'],
  ['batchCsvReputationScore', 'rep'],
  ['batchCsvAbuseEnabled', 'abuse_enabled'],
  ['batchCsvAbuseConfidence', 'abuse_confidence_score'],
  ['batchCsvAbuseReportsOverall', 'abuse_total_reports'],
  ['batchCsvAbuseWindow', 'abuse_overall_window_days'],
  ['batchCsvAbuseReportsRecent', 'abuse_recent_reports'],
  ['batchCsvAbuseTopCategory', 'abuse_top_category'],
  ['batchCsvAbuseLastReported', 'abuse_last_reported_utc'],
  ['batchCsvSuggestedLabel', 'suggested_label'],
  ['batchCsvThreatSeverity', 'threat_severity'],
  ['batchCsvCreationDate', 'detail_creation_date'],
  ['batchCsvFirstSeen', 'detail_first_seen'],
  ['batchCsvLastSeen', 'detail_last_seen'],
  ['batchCsvLastAnalysis', 'detail_last_analysis'],
  ['batchCsvCountry', 'detail_country'],
  ['batchCsvAsn', 'detail_asn'],
  ['batchCsvAsOwner', 'detail_as_owner'],
  ['batchCsvRegistrar', 'detail_registrar'],
  ['batchCsvTags', 'detail_tags'],
  ['batchCsvSummaryDetails', 'details_summary'],
  ['batchCsvReportUrl', 'permalink'],
  ['batchCsvError', 'error'],
  ['batchCsvScannedAt', 'scanned_at'],
];

/** The sources that called the indicator malicious or suspicious, by name. */
function flaggedBy(msg: ScanResultPayload): string {
  return INTEGRATION_CATALOG.filter(({ id }) =>
    ['malicious', 'suspicious'].includes(peerSignals(msg, id)?.threatLevel ?? ''))
    .map(({ displayNameKey }) => t(displayNameKey))
    .join(', ');
}

// Tarama sonucundan AbuseIPDB ve VT tehdit alanlarını CSV satırı için hazırlar.

function abuseCsvFields(msg: ScanResultPayload) {
  const abuse = resolveAbuseDetail(msg);
  const top =
    abuse && abuse.ok === true && Array.isArray(abuse.categoryBreakdown)
      ? (abuse.categoryBreakdown as Array<{ categoryId?: number; categoryName?: string }>)[0]
      : null;
  return {
    abuse_confidence_score:
      abuse && abuse.ok === true && abuse.score != null && Number.isFinite(Number(abuse.score)) ? abuse.score : '',
    abuse_total_reports: abuse && abuse.ok === true && abuse.totalReports != null ? abuse.totalReports : '',
    abuse_overall_window_days: abuse && abuse.ok === true && abuse.overallDays != null ? abuse.overallDays : '',
    abuse_recent_reports:
      abuse && abuse.ok === true && abuse.windowReportTotal != null ? abuse.windowReportTotal : '',
    abuse_top_category: top?.categoryName ? `#${top.categoryId} ${top.categoryName}` : '',
    abuse_last_reported_utc:
      abuse && abuse.ok === true && abuse.lastReportedAt
        ? String(abuse.lastReportedAt).slice(0, 19).replace('T', ' ')
        : '',
    vt_threat_level:
      peerSignals(msg, 'vt')?.threatLevel ||
      resolveVtUiField<string>(msg, 'threatLevelVt') ||
      msg.threatLevelVt ||
      '',
    abuse_threat_level:
      peerSignals(msg, 'abuse')?.threatLevel || msg.threatLevelAbuse || '',
  };
}
// Henüz taranmamış bir satır için boş detay ve tehdit alanları şablonu döndürür.

function emptyBatchDetailFields(): Partial<BatchExportRow> {
  return {
    detail_creation_date: '',
    detail_first_seen: '',
    detail_last_seen: '',
    detail_last_analysis: '',
    detail_registrar: '',
    detail_country: '',
    detail_asn: '',
    detail_as_owner: '',
    detail_tags: '',
    suggested_label: '',
    threat_severity: '',
    details_summary: '',
    abuse_enabled: '',
    abuse_confidence_score: '',
    abuse_total_reports: '',
    abuse_overall_window_days: '',
    abuse_recent_reports: '',
    abuse_top_category: '',
    abuse_last_reported_utc: '',
    vt_threat_level: '',
    abuse_threat_level: '',
  };
}
// Kaynak satır ve sıra numarasından temel CSV dışa aktarma satırı iskeleti oluşturur.

function buildBatchExportBaseRow(src: string, idx: number, nowIso: string, ctx: BatchExportContext): BatchExportRow {
  return {
    source_file: ctx.fileName || '',
    line_no: idx + 1,
    input_raw: src,
    input_scanned: '',
    status: '',
    ioc: '',
    type: '',
    threat: '',
    flagged_by: '',
    mal: '',
    susp: '',
    und: '',
    harmless: '',
    timeout: '',
    failure: '',
    detected_engines: '',
    total_engines: '',
    ratio: '',
    rep: '',
    permalink: '',
    error: '',
    ...emptyBatchDetailFields(),
    abuse_enabled: ctx.useAbuse ? 'yes' : 'no',
    scanned_at: nowIso,
  } as BatchExportRow;
}
// Dışa aktarma satırlarından yerelleştirilmiş başlıklı CSV metni üretir.

export function buildBatchCsv(rows: BatchExportRow[]): string {
  const columns = BATCH_CSV_COLUMN_DEFS.map((col) => [t(col[0]), col[1]] as const);
  const lines = [columns.map((col) => escapeCsvField(col[0])).join(',')];
  rows.forEach((r) => {
    lines.push(columns.map((col) => escapeCsvField(r[col[1]])).join(','));
  });
  return lines.join('\r\n');
}
/** Splits CSV text written by buildBatchCsv back into cells. */
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (csv[i + 1] === '"') cell += csv[++i];
      else quoted = false;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',' || ch === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  rows.at(-1)!.push(cell);
  return rows;
}

/**
 * The rows of a saved table. Headers are in the language of that day, so columns go by
 * position; a table with other columns (saved by an older version) gives null.
 */
export function parseBatchCsv(csv: string): BatchExportRow[] | null {
  const [header, ...rows] = parseCsv(csv);
  if (header?.length !== BATCH_CSV_COLUMN_DEFS.length) {
    return null;
  }
  return rows
    .filter((cells) => cells.length === header.length)
    .map((cells) =>
      Object.fromEntries(
        // escapeCsvField puts ' before text that a spreadsheet would run as a formula.
        BATCH_CSV_COLUMN_DEFS.map(([, key], i) => [key, cells[i]!.replace(/^'(?=\s*[=+\-@])/, '')]),
      ) as unknown as BatchExportRow,
    );
}
// Tek bir toplu tarama satırının sonucunu CSV dışa aktarma satırına çevirir.

export function batchExportRowFromMessage(
  msg: ScanResultPayload,
  src: string,
  idx: number,
  ctx: BatchExportContext,
): BatchExportRow {
  const nowIso = new Date().toISOString();
  if (msg.status === 'empty') {
    return { ...buildBatchExportBaseRow(src, idx, nowIso, ctx), status: 'empty' };
  }
  if (!msg.ok) {
    return {
      ...buildBatchExportBaseRow(src, idx, nowIso, ctx),
      input_scanned: msg.line != null ? msg.line : src,
      status: 'error',
      ioc: msg.line != null ? msg.line : '',
      error: resolveErrorMessage(msg),
    };
  }
  const s = resolveVtStats(msg) || msg.stats || {};
  const total =
    (Number(s.malicious) || 0) +
    (Number(s.suspicious) || 0) +
    (Number(s.undetected) || 0) +
    (Number(s.harmless) || 0) +
    (Number(s.timeout) || 0) +
    (Number(s.failure) || 0) +
    (Number(s.confirmedTimeout) || 0) +
    (Number(s.typeUnsupported) || 0);
  const detected = (Number(s.malicious) || 0) + (Number(s.suspicious) || 0);
  const details = resolveVtUiField<Array<{ id?: string; value?: string }>>(msg, 'details') ||
    (Array.isArray(msg.details) ? msg.details : []);
  const detailById: Record<string, string> = {};
  const detailSummary: string[] = [];
  details.forEach((row) => {
    if (!row?.id) {
      return;
    }
    const value = row.value != null ? String(row.value) : '';
    if (!value) {
      return;
    }
    detailById[row.id] = value;
    detailSummary.push(`${row.id}: ${value}`);
  });
  const threatContext =
    resolveVtUiField<ScanResultPayload['threatContext']>(msg, 'threatContext') || msg.threatContext;
  const threatSeverity =
    resolveVtUiField<ScanResultPayload['threatSeverity']>(msg, 'threatSeverity') || msg.threatSeverity;
  const hero = resolveVtUiField<ScanResultPayload['hero']>(msg, 'hero') || msg.hero;
  const suggestedLabel = threatContext?.suggestedLabel ? String(threatContext.suggestedLabel) : '';
  const threatSeverityLevel = threatSeverity?.level
    ? String(threatSeverity.level).replace(/^SEVERITY_/, '')
    : '';
  const abuseFields = abuseCsvFields(msg);
  const permalink =
    resolveVtUiField<string>(msg, 'permalink') || msg.permalink || '';
  const reputation =
    resolveVtUiField<ScanResultPayload['reputation']>(msg, 'reputation') ?? msg.reputation;
  return {
    ...buildBatchExportBaseRow(src, idx, nowIso, ctx),
    input_scanned: msg.line != null ? msg.line : src,
    status: 'ok',
    ioc: msg.ioc || '',
    type: msg.iocKind || '',
    threat: msg.threatLevel || '',
    flagged_by: flaggedBy(msg),
    mal: s.malicious != null ? s.malicious : '',
    susp: s.suspicious != null ? s.suspicious : '',
    und: s.undetected != null ? s.undetected : '',
    harmless: s.harmless != null ? s.harmless : '',
    timeout: s.timeout != null ? s.timeout : '',
    failure: s.failure != null ? s.failure : '',
    detected_engines: detected,
    total_engines: total,
    ratio: total > 0 ? `${detected}/${total}` : '',
    rep: reputation !== undefined && reputation !== null && reputation !== '' ? reputation : '',
    abuse_enabled: ctx.useAbuse ? 'yes' : 'no',
    ...abuseFields,
    detail_creation_date: detailById.detailCreationDate || '',
    detail_first_seen: detailById.detailFirstSeen || '',
    detail_last_seen: detailById.detailLastSeen || '',
    detail_last_analysis: detailById.detailLastAnalysis || '',
    detail_registrar: detailById.detailRegistrar || '',
    detail_country: detailById.detailCountry || '',
    detail_asn: detailById.detailAsn || '',
    detail_as_owner: detailById.detailAsOwner || '',
    detail_tags:
      hero && Array.isArray(hero.tagChips) && hero.tagChips.length
        ? hero.tagChips
            .map((c) => (c?.value ? String(c.value) : ''))
            .filter(Boolean)
            .join(', ')
        : '',
    suggested_label: suggestedLabel,
    threat_severity: threatSeverityLevel,
    details_summary: detailSummary.join(' | '),
    permalink,
    error: '',
  } as BatchExportRow;
}
/** Kısa özet satırı. */
export function batchSummaryRowFromMessage(msg: ScanResultPayload): BatchSummaryRow {
  if (msg.status === 'empty') {
    return { status: 'empty', threat: '', ioc: '', type: '' };
  }
  if (!msg.ok) {
    return { status: 'error', threat: '', ioc: msg.line != null ? String(msg.line) : '', type: '' };
  }
  return {
    status: 'ok',
    threat: msg.threatLevel || 'unknown',
    ioc: msg.ioc || (msg.line != null ? String(msg.line) : ''),
    type: msg.iocKind || '',
  };
}
// Toplu tarama satırlarından tehdit sayıları, tür dağılımı ve riskli öğeler özetini hesaplar.

export function summarizeBatchRows(
  rows: BatchSummaryRow[],
  ctx: { id?: string; fileName?: string; planned?: number } = {},
) {
  const counts = { malicious: 0, suspicious: 0, clean: 0, unknown: 0, error: 0, empty: 0 };
  const byKind = { ip: 0, domain: 0, url: 0, file: 0 };
  const topRiskItems: Array<{ ioc: string; threatLevel: string; kind: string }> = [];
  rows.forEach((row) => {
    const status = String(row.status || '');
    const threat = String(row.threat || '');
    if (status === 'empty') {
      counts.empty += 1;
      return;
    }
    if (status === 'error') {
      counts.error += 1;
      return;
    }
    if (threat === 'malicious') counts.malicious += 1;
    else if (threat === 'suspicious') counts.suspicious += 1;
    else if (threat === 'clean') counts.clean += 1;
    else counts.unknown += 1;
    const kind = row.type ? String(row.type) : '';
    if (Object.prototype.hasOwnProperty.call(byKind, kind)) {
      byKind[kind as keyof typeof byKind] += 1;
    }
    if ((threat === 'malicious' || threat === 'suspicious') && topRiskItems.length < 8) {
      topRiskItems.push({ ioc: row.ioc || '', threatLevel: threat, kind });
    }
  });
  return {
    id: ctx.id || `batch-${Date.now()}`,
    ts: Date.now(),
    fileName: ctx.fileName || '',
    total: rows.length,
    ...(ctx.planned && ctx.planned > rows.length ? { planned: ctx.planned } : {}),
    counts,
    byKind,
    topRiskItems,
  };
}

/** Geçmişe yazılacak tam kayıt (özet + CSV). */
export function buildBatchHistorySummary(
  rows: BatchSummaryRow[],
  exportRows: BatchExportRow[],
  ctx: { id?: string; fileName?: string; planned?: number },
) {
  const summary = summarizeBatchRows(rows, ctx);
  if (!exportRows.length) {
    return summary;
  }
  return {
    ...summary,
    csv: buildBatchCsv(exportRows),
    csvFileName: `vt-batch-${new Date(summary.ts).toISOString().replace(/[:.]/g, '-')}.csv`,
  };
}
