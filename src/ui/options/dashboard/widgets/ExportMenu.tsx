import { useEffect, useRef, useState, type ReactElement } from 'react';

import { escapeCsvField } from '@/shared/csv-escape';
import type { ScanEvent, ScanEventKind, ScanEventVerdict } from '@/shared/scan-events';
import type { DashboardSelectors, TopListItem } from '../data/selectors';
import { Button } from '../components/ui/button';
import type { TranslateFn } from '../lib/i18n';

/** How many IoCs to include in file exports (CSV / JSON). */
export const EXPORT_TOP_IOC_LIMIT = 25;
/** Clipboard summary stays short for pasting into tickets. */
export const SUMMARY_TOP_IOC_LIMIT = 10;
const COPY_FEEDBACK_MS = 1500;

const KIND_KEYS = {
  ip: 'optDashKindIp',
  domain: 'optDashKindDomain',
  url: 'optDashKindUrl',
  file: 'optDashKindFile',
} as const;

const VERDICT_KEYS = {
  malicious: 'optDashVerdictMalicious',
  suspicious: 'optDashVerdictSuspicious',
  clean: 'optDashVerdictClean',
  error: 'optDashVerdictError',
  unknown: 'optDashVerdictUnknown',
} as const;

function downloadBlob(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const VERDICT_RANK: Record<ScanEventVerdict, number> = {
  malicious: 4,
  suspicious: 3,
  unknown: 2,
  clean: 1,
  error: 0,
};

function worseVerdict(a: ScanEventVerdict | undefined, b: ScanEventVerdict): ScanEventVerdict {
  if (!a) return b;
  return VERDICT_RANK[b] > VERDICT_RANK[a] ? b : a;
}

/**
 * Rank IoCs by scan frequency in the filtered range. Errors are skipped so a
 * flaky lookup does not inflate the "most scanned" report.
 */
export function buildTopScannedIocs(
  events: ScanEvent[],
  limit = EXPORT_TOP_IOC_LIMIT,
): TopListItem[] {
  const counts = new Map<string, TopListItem>();
  for (const e of events) {
    if (e.verdict === 'error') continue;
    const key = `${e.kind}|${e.ioc}`;
    const cur = counts.get(key);
    if (cur) {
      cur.count += 1;
      cur.verdict = worseVerdict(cur.verdict, e.verdict);
    } else {
      counts.set(key, { ioc: e.ioc, kind: e.kind, count: 1, verdict: e.verdict });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.ioc.localeCompare(b.ioc))
    .slice(0, limit);
}

function formatTopListBlock(
  title: string,
  items: TopListItem[],
  emptyLabel: string,
  t: TranslateFn,
): string[] {
  if (items.length === 0) return [`${title}: ${emptyLabel}`];
  return [
    title,
    ...items.map((item, i) => {
      const kindLabel = t(KIND_KEYS[item.kind as ScanEventKind] ?? KIND_KEYS.ip);
      const verdictLabel = item.verdict
        ? t(VERDICT_KEYS[item.verdict] ?? VERDICT_KEYS.unknown)
        : '';
      const meta = verdictLabel ? `${kindLabel}, ${verdictLabel}` : kindLabel;
      return `  ${i + 1}. ${item.ioc} (${meta}) ×${item.count}`;
    }),
  ];
}

export function eventsToCsv(selectors: DashboardSelectors): string {
  const header = ['ts', 'id', 'ioc', 'kind', 'verdict', 'source', 'durationMs', 'errorKey'];
  const rows = selectors.filtered.map((e) =>
    [
      escapeCsvField(e.ts),
      escapeCsvField(e.id),
      escapeCsvField(e.ioc),
      escapeCsvField(e.kind),
      escapeCsvField(e.verdict),
      escapeCsvField(e.source),
      escapeCsvField(e.durationMs ?? ''),
      escapeCsvField(e.errorKey ?? ''),
    ].join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

/** Dedicated report of most-scanned IoCs in the selected range. */
export function topIocsToCsv(
  selectors: DashboardSelectors,
  limit = EXPORT_TOP_IOC_LIMIT,
): string {
  const items = buildTopScannedIocs(selectors.filtered, limit);
  const header = ['rank', 'ioc', 'kind', 'count', 'verdict'];
  const rows = items.map((item, i) =>
    [
      escapeCsvField(i + 1),
      escapeCsvField(item.ioc),
      escapeCsvField(item.kind),
      escapeCsvField(item.count),
      escapeCsvField(item.verdict ?? ''),
    ].join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function eventsToJson(selectors: DashboardSelectors): string {
  const topScanned = buildTopScannedIocs(selectors.filtered, EXPORT_TOP_IOC_LIMIT);
  return JSON.stringify(
    {
      exportedAt: Date.now(),
      total: selectors.filtered.length,
      kpi: {
        total: selectors.kpi.total.value,
        malicious: selectors.kpi.malicious.value,
        suspicious: selectors.kpi.suspicious.value,
        errorRate: selectors.kpi.errorRate.value,
        abuseLookups: selectors.kpi.abuseLookups.value,
      },
      topScanned,
      topLists: {
        domains: selectors.topDomains,
        riskyIps: selectors.topRiskyIps,
        repeats: selectors.topRepeats,
      },
      events: selectors.filtered,
    },
    null,
    2,
  );
}

export function buildSocSummary(selectors: DashboardSelectors, t: TranslateFn): string {
  const topScanned = buildTopScannedIocs(selectors.filtered, SUMMARY_TOP_IOC_LIMIT);
  const empty = t('optDashNoMatches');
  const lines = [
    t('optDashExportSummaryTitle'),
    `${t('optDashKpiTotal')}: ${selectors.kpi.total.value}`,
    `${t('optDashKpiMalicious')}: ${selectors.kpi.malicious.value}`,
    `${t('optDashKpiSuspicious')}: ${selectors.kpi.suspicious.value}`,
    `${t('optDashKpiErrorRate')}: ${selectors.kpi.errorRate.value.toFixed(0)}%`,
    `${t('optDashKpiAbuse')}: ${selectors.kpi.abuseLookups.value}`,
    `${t('optDashExportEvents')}: ${selectors.filtered.length}`,
    '',
    ...formatTopListBlock(t('optDashExportTopScanned'), topScanned, empty, t),
    '',
    ...formatTopListBlock(t('optDashTopDomains'), selectors.topDomains, empty, t),
    '',
    ...formatTopListBlock(t('optDashTopRiskyIps'), selectors.topRiskyIps, empty, t),
    '',
    ...formatTopListBlock(t('optDashTopRepeats'), selectors.topRepeats, empty, t),
  ];
  return lines.join('\n');
}

export function ExportMenu({
  selectors,
  t,
}: {
  selectors: DashboardSelectors;
  t: TranslateFn;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="tw:relative" ref={wrapRef}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {t('optDashExport')}
      </Button>
      {open && (
        <div className="dash-menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="dash-menu-item dash-focusable"
            onClick={() => {
              downloadBlob('skuldsight-events.csv', eventsToCsv(selectors), 'text/csv');
              setOpen(false);
            }}
          >
            {t('optDashExportCsvEvents')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dash-menu-item dash-focusable"
            onClick={() => {
              downloadBlob('skuldsight-top-iocs.csv', topIocsToCsv(selectors), 'text/csv');
              setOpen(false);
            }}
          >
            {t('optDashExportCsvTopIocs')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dash-menu-item dash-focusable"
            onClick={() => {
              downloadBlob('skuldsight-report.json', eventsToJson(selectors), 'application/json');
              setOpen(false);
            }}
          >
            {t('optDashExportJson')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dash-menu-item dash-focusable"
            onClick={() => {
              const text = buildSocSummary(selectors, t);
              void navigator.clipboard.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
              });
              setOpen(false);
            }}
          >
            {copied ? t('optDashExportCopied') : t('optDashExportClipboard')}
          </button>
        </div>
      )}
    </div>
  );
}
