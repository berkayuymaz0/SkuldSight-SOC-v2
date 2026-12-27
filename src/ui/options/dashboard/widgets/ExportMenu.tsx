import { useEffect, useRef, useState, type ReactElement } from 'react';

import { defangText } from '@/core/ioc/defang';
import { escapeCsvField } from '@/shared/csv-escape';
import { storageGet } from '@/shared/storage-gateway';
import { STORAGE_KEYS } from '@/shared/storage-keys';
import { isSectionEnabled, resolveCopySummaryConfigFromStorage } from '@/shared/summary';
import type { ScanEvent, ScanEventKind } from '@/shared/scan-events';
import { rankScannedIocs, type DashboardSelectors, type TopListItem } from '../data/selectors';
import { Button } from '../components/ui/button';
import type { TranslateFn } from '../lib/i18n';

/** How many IoCs to include in file exports (CSV / JSON). */
export const EXPORT_TOP_IOC_LIMIT = 25;
/** Clipboard summary stays short for pasting into tickets. */
export const SUMMARY_TOP_IOC_LIMIT = 10;
const COPY_FEEDBACK_MS = 2500;

const KIND_KEYS = {
  ip: 'optDashKindIp',
  domain: 'optDashKindDomain',
  url: 'optDashKindUrl',
  file: 'optDashKindFile',
} as const;

const RANGE_KEYS = {
  '24h': 'optDashRange24h',
  '7d': 'optDashRange7d',
  '30d': 'optDashRange30d',
  all: 'optDashRangeAll',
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

/** Most scanned IoCs in the filtered range, with their worst verdict. */
export function buildTopScannedIocs(
  events: ScanEvent[],
  limit = EXPORT_TOP_IOC_LIMIT,
): TopListItem[] {
  return rankScannedIocs(events).slice(0, limit);
}

function formatTopListBlock(
  title: string,
  items: TopListItem[],
  emptyLabel: string,
  t: TranslateFn,
  defang: boolean,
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
      return `  ${i + 1}. ${defang ? defangText(item.ioc, item.kind === 'ip' || item.kind === 'domain' ? [item.ioc] : []) : item.ioc} (${meta}) ×${item.count}`;
    }),
  ];
}

export function eventsToCsv(selectors: DashboardSelectors): string {
  const header = ['ts', 'id', 'ioc', 'kind', 'verdict', 'source', 'durationMs', 'errorKey', 'time'];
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
      // `ts` is epoch ms, which spreadsheets show as 1.78E+12.
      escapeCsvField(new Date(e.ts).toISOString()),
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
      range: selectors.rangeId,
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

/** Same switch as the scan summary: addresses are not clickable unless the user turned it off. */
async function readDefangPreference(): Promise<boolean> {
  try {
    const config = resolveCopySummaryConfigFromStorage(
      await storageGet([STORAGE_KEYS.copySummaryConfig, STORAGE_KEYS.copySummaryFields]),
    );
    return isSectionEnabled(config, config.activeProfile, 'defang');
  } catch {
    return true;
  }
}

export function buildSocSummary(selectors: DashboardSelectors, t: TranslateFn, defang = true): string {
  const topScanned = buildTopScannedIocs(selectors.filtered, SUMMARY_TOP_IOC_LIMIT);
  const empty = t('optDashNoMatches');
  const lines = [
    t('optDashExportSummaryTitle'),
    `${t('optDashTimeRange')}: ${t(RANGE_KEYS[selectors.rangeId])}`,
    `${t('optDashKpiTotal')}: ${selectors.kpi.total.value}`,
    `${t('optDashKpiMalicious')}: ${selectors.kpi.malicious.value}`,
    `${t('optDashKpiSuspicious')}: ${selectors.kpi.suspicious.value}`,
    `${t('optDashKpiErrorRate')}: ${selectors.kpi.errorRate.value.toFixed(0)}%`,
    `${t('optDashKpiAbuse')}: ${selectors.kpi.abuseLookups.value}`,
    `${t('optDashExportEvents')}: ${selectors.filtered.length}`,
    '',
    ...formatTopListBlock(t('optDashExportTopScanned'), topScanned, empty, t, defang),
    '',
    ...formatTopListBlock(t('optDashTopDomains'), selectors.topDomains, empty, t, defang),
    '',
    ...formatTopListBlock(t('optDashTopRiskyIps'), selectors.topRiskyIps, empty, t, defang),
    '',
    ...formatTopListBlock(t('optDashTopRepeats'), selectors.topRepeats, empty, t, defang),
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
  /** Shown on the button itself: the menu is closed by then. */
  const [feedback, setFeedback] = useState('');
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
        {feedback || t('optDashExport')}
      </Button>
      <span role="status" className="sr-only">{feedback}</span>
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
              void readDefangPreference()
                .then((defang) => navigator.clipboard.writeText(buildSocSummary(selectors, t, defang)))
                .then(() => t('optDashExportCopied'))
                .catch((err) => {
                  console.error('[SkuldSight:dashboard:copy]', err instanceof Error ? err.name : 'Error');
                  return t('optDashExportCopyFailed');
                })
                .then((text) => {
                  setFeedback(text);
                  setTimeout(() => setFeedback(''), COPY_FEEDBACK_MS);
                });
              setOpen(false);
            }}
          >
            {t('optDashExportClipboard')}
          </button>
        </div>
      )}
    </div>
  );
}
