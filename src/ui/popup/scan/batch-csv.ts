// Toplu tarama CSV dışa aktarma satırları ve indirme.

import { t } from '@/i18n';

import {
  peerSignals,
  resolveAbuseDetail,
  resolveVtStats,
  resolveVtUiField,
} from '@/shared/scan/peer-slot-read';
import { popupState, type BatchExportRow, type BatchLineEl, type BatchSummaryRow, type ScanResultPayload } from '@/ui/popup/state';

import { resolveErrorMessage } from '@/ui/popup/helpers';

import { syncBatchDownloadButton, syncFileActionButtonLabel } from './file-input';

const BATCH_CSV_COLUMN_DEFS: Array<[string, keyof BatchExportRow]> = [
  ['batchCsvSourceFile', 'source_file'],
  ['batchCsvRowNo', 'line_no'],
  ['batchCsvInputOriginal', 'input_raw'],
  ['batchCsvInputNormalized', 'input_scanned'],
  ['batchCsvScanStatus', 'status'],
  ['batchCsvIoc', 'ioc'],
  ['batchCsvIocType', 'type'],
  ['batchCsvOverallThreat', 'threat'],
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

export function resetBatchExport(): void {
  popupState.lastBatchExportRows = [];
  popupState.lastBatchSummaryRows = [];
  popupState.lastBatchSourceLines = [];
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}
// Yeni bir toplu tarama için kaynak satırları saklar ve dışa aktarma listelerini sıfırlar.

export function initBatchExport(lines: string[]): void {
  popupState.lastBatchSourceLines = lines.slice();
  popupState.lastBatchExportRows = [];
  popupState.lastBatchSummaryRows = [];
  syncFileActionButtonLabel();
  syncBatchDownloadButton();
}
// CSV hücresinde özel karakter varsa değeri tırnak içine alarak güvenli metin üretir.
// Formula injection guard: leading whitespace/NBSP/LF then =, +, -, @ — Excel/Sheets formül
// olarak yorumlanabilir; başına tek tırnak (') koyarak metin olarak zorlarız (OWASP CSV Injection).

const CSV_FORMULA_PREFIX_RE = /^[\t\r\n \u00a0]*[=+\-@]/;

export function escapeCsvField(val: unknown): string {
  const s = val == null ? '' : String(val);
  const guarded = CSV_FORMULA_PREFIX_RE.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}
// Tarama sonucundan AbuseIPDB ve VT tehdit alanlarını CSV satırı için hazırlar.

export function abuseCsvFields(msg: ScanResultPayload) {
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

export function emptyBatchDetailFields(): Partial<BatchExportRow> {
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

export function buildBatchExportBaseRow(src: string, idx: number, nowIso: string): BatchExportRow {
  return {
    source_file: popupState.lastImportedFileName || '',
    line_no: idx + 1,
    input_raw: src,
    input_scanned: '',
    status: '',
    ioc: '',
    type: '',
    threat: '',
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
    abuse_enabled: popupState.batchUseAbuse ? 'yes' : 'no',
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
// Tek bir toplu tarama satırının sonucunu CSV dışa aktarma listesine ekler.

export function appendBatchExportRow(msg: ScanResultPayload, lines: string[], idx: number): void {
  const src = lines[idx] != null ? lines[idx]! : '';
  const nowIso = new Date().toISOString();
  if (msg.status === 'empty') {
    popupState.lastBatchExportRows.push({ ...buildBatchExportBaseRow(src, idx, nowIso), status: 'empty' });
    return;
  }
  if (!msg.ok) {
    popupState.lastBatchExportRows.push({
      ...buildBatchExportBaseRow(src, idx, nowIso),
      input_scanned: msg.line != null ? msg.line : src,
      status: 'error',
      ioc: msg.line != null ? msg.line : '',
      error: resolveErrorMessage(msg),
    });
    return;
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
  popupState.lastBatchExportRows.push({
    ...buildBatchExportBaseRow(src, idx, nowIso),
    input_scanned: msg.line != null ? msg.line : src,
    status: 'ok',
    ioc: msg.ioc || '',
    type: msg.iocKind || '',
    threat: msg.threatLevel || '',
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
    abuse_enabled: popupState.batchUseAbuse ? 'yes' : 'no',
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
  } as BatchExportRow);
}
// Verilen CSV metnini belirtilen dosya adıyla tarayıcı indirmesi olarak başlatır.

export function downloadCsvBlob(csvText: string, filename: string): void {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
// Son tamamlanan toplu tarama sonuçlarını UTF-8 BOM'lu CSV dosyası olarak indirir.

export function downloadBatchCsv(): void {
  if (!popupState.lastBatchExportRows.length) {
    return;
  }
  downloadCsvBlob(
    `\ufeff${buildBatchCsv(popupState.lastBatchExportRows)}`,
    `vt-batch-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`,
  );
}

// Toplu tarama listesindeki bir satırın durum metnini ve stil sınıfını günceller.

export function setBatchLineStatus(li: BatchLineEl, text: string, cls: string): void {
  const statusEl = li._statusEl || li.querySelector('.batch-line-status');
  if (!statusEl) {
    return;
  }
  statusEl.textContent = text;
  statusEl.className = `batch-line-status ${cls}`;
  const lineText = li._lineTextEl || li.querySelector('.batch-line-text');
  const line = lineText ? lineText.textContent : '';
  li.setAttribute('aria-label', line ? `${line}, ${text}` : text);
}
// Gelen tarama mesajından özet geçmişe eklenecek kısa satır kaydını üretir.

export function appendBatchSummaryRowFromMessage(msg: ScanResultPayload): void {
  if (!msg || msg.type !== 'BATCH_LINE') {
    return;
  }
  if (msg.status === 'empty') {
    popupState.lastBatchSummaryRows.push({ status: 'empty', threat: '', ioc: '', type: '' });
    return;
  }
  if (!msg.ok) {
    popupState.lastBatchSummaryRows.push({
      status: 'error',
      threat: '',
      ioc: msg.line != null ? String(msg.line) : '',
      type: '',
    });
    return;
  }
  popupState.lastBatchSummaryRows.push({
    status: 'ok',
    threat: msg.threatLevel || 'clean',
    ioc: msg.ioc || (msg.line != null ? String(msg.line) : ''),
    type: msg.iocKind || '',
  });
}
// Toplu tarama satırlarından tehdit sayıları, tür dağılımı ve riskli öğeler özetini hesaplar.

export function summarizeBatchRows(rows: BatchSummaryRow[]) {
  const counts = { malicious: 0, suspicious: 0, clean: 0, error: 0, empty: 0 };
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
    else counts.clean += 1;
    const kind = row.type ? String(row.type) : '';
    if (Object.prototype.hasOwnProperty.call(byKind, kind)) {
      byKind[kind as keyof typeof byKind] += 1;
    }
    if ((threat === 'malicious' || threat === 'suspicious') && topRiskItems.length < 8) {
      topRiskItems.push({ ioc: row.ioc || '', threatLevel: threat, kind });
    }
  });
  return {
    id: `batch-${Date.now()}`,
    ts: Date.now(),
    fileName: popupState.lastImportedFileName || '',
    total: rows.length,
    counts,
    byKind,
    topRiskItems,
  };
}
