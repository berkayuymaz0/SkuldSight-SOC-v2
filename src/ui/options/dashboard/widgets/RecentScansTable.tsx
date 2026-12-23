import { useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';
import { Search, TableProperties } from 'lucide-react';
import { uiLocale } from '@/i18n';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';

import { applyPasteDefang } from '@/core/ioc/normalize';
import type {
  ScanEvent,
  ScanEventKind,
  ScanEventSource,
  ScanEventVerdict,
} from '@/shared/scan-events';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState } from '../components/EmptyState';
import { SortIndicator } from '../components/SortIndicator';
import type { TranslateFn } from '../lib/i18n';
import { cn } from '../lib/utils';

/** Rendered rows only; search and filters cover every event in the range. */
const MAX_VISIBLE_ROWS = 100;

const VERDICT_KEYS = {
  malicious: 'optDashVerdictMalicious',
  suspicious: 'optDashVerdictSuspicious',
  clean: 'optDashVerdictClean',
  error: 'optDashVerdictError',
  unknown: 'optDashVerdictUnknown',
} as const;

const KIND_KEYS = {
  ip: 'optDashKindIp',
  domain: 'optDashKindDomain',
  url: 'optDashKindUrl',
  file: 'optDashKindFile',
} as const;

const SOURCE_KEYS = {
  popup: 'optDashSourcePopup',
  sidepanel: 'optDashSourceSidepanel',
  content: 'optDashSourceContent',
  context: 'optDashSourceContext',
  batch: 'optDashSourceBatch',
} as const;

function verdictVariant(
  v: ScanEventVerdict,
): 'malicious' | 'suspicious' | 'clean' | 'error' | 'muted' {
  if (v === 'malicious') return 'malicious';
  if (v === 'suspicious') return 'suspicious';
  if (v === 'clean') return 'clean';
  if (v === 'error') return 'error';
  return 'muted';
}

function formatTs(ts: number): string {
  try {
    return new Date(ts).toLocaleString(uiLocale());
  } catch {
    return String(ts);
  }
}

export function RecentScansTable({
  events,
  hasEvents,
  t,
}: {
  events: ScanEvent[];
  hasEvents: boolean;
  t: TranslateFn;
}): ReactElement {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'ts', desc: true }]);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<ScanEventKind | 'all'>('all');
  const [verdictFilter, setVerdictFilter] = useState<ScanEventVerdict | 'all'>('all');

  const filtered = useMemo(() => {
    // Pasted queries may be defanged, like the summaries this extension copies.
    const query = applyPasteDefang(search.trim()).toLowerCase();
    return events.filter((e) => {
      if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
      if (verdictFilter !== 'all' && e.verdict !== verdictFilter) return false;
      return !query || e.ioc.toLowerCase().includes(query);
    });
  }, [events, kindFilter, verdictFilter, search]);

  const columns = useMemo<ColumnDef<ScanEvent>[]>(
    () => [
      {
        accessorKey: 'ts',
        header: t('optDashColTime'),
        cell: (info) => (
          <span className="tw:whitespace-nowrap tw:tabular-nums">
            {formatTs(info.getValue<number>())}
          </span>
        ),
      },
      {
        accessorKey: 'ioc',
        header: t('optDashColIoc'),
        cell: (info) => (
          <span className="tw:font-mono tw:text-xs tw:break-all">{info.getValue<string>()}</span>
        ),
      },
      {
        accessorKey: 'kind',
        header: t('optDashColKind'),
        cell: (info) => t(KIND_KEYS[info.getValue<ScanEventKind>()]),
      },
      {
        accessorKey: 'verdict',
        header: t('optDashColVerdict'),
        cell: (info) => {
          const v = info.getValue<ScanEventVerdict>();
          return <Badge variant={verdictVariant(v)}>{t(VERDICT_KEYS[v])}</Badge>;
        },
      },
      {
        accessorKey: 'source',
        header: t('optDashColSource'),
        cell: (info) => t(SOURCE_KEYS[info.getValue<ScanEventSource>()]),
      },
      {
        accessorKey: 'durationMs',
        header: t('optDashColDuration'),
        cell: (info) => {
          const ms = info.getValue<number | undefined>();
          return (
            <span className="tw:whitespace-nowrap tw:tabular-nums">
              {ms != null ? t('optDashDurationMs', { n: ms }) : '—'}
            </span>
          );
        },
      },
    ],
    [t],
  );

  // TanStack Table returns unstable function identities — React Compiler skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library -- intentional
  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const rows = table.getRowModel().rows;

  return (
    <Card className="tw:flex tw:flex-col">
      <CardHeader>
        <CardTitle>{t('optDashRecentTitle')}</CardTitle>
        <CardDescription>
          {hasEvents ? t('optDashRecentSub') : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
        {hasEvents ? (
          <div className="dash-toolbar tw:mb-3">
            <div className="dash-search-wrap">
              <Search className="dash-search-icon" aria-hidden="true" />
              <input
                className="dash-input dash-focusable dash-search-input"
                placeholder={t('optDashSearch')}
                aria-label={t('optDashSearch')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="dash-select dash-focusable"
              aria-label={t('optDashColKind')}
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as ScanEventKind | 'all')}
            >
              <option value="all">{t('optDashFilterAllKinds')}</option>
              <option value="ip">{t('optDashKindIp')}</option>
              <option value="domain">{t('optDashKindDomain')}</option>
              <option value="url">{t('optDashKindUrl')}</option>
              <option value="file">{t('optDashKindFile')}</option>
            </select>
            <select
              className="dash-select dash-focusable"
              aria-label={t('optDashColVerdict')}
              value={verdictFilter}
              onChange={(e) => setVerdictFilter(e.target.value as ScanEventVerdict | 'all')}
            >
              <option value="all">{t('optDashFilterAllVerdicts')}</option>
              <option value="malicious">{t('optDashVerdictMalicious')}</option>
              <option value="suspicious">{t('optDashVerdictSuspicious')}</option>
              <option value="clean">{t('optDashVerdictClean')}</option>
              <option value="error">{t('optDashVerdictError')}</option>
              <option value="unknown">{t('optDashVerdictUnknown')}</option>
            </select>
          </div>
        ) : null}
        {!hasEvents ? (
          <EmptyState icon={TableProperties} message={t('optDashCollecting')} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Search} message={t('optDashNoMatches')} />
        ) : (
          <div className="dash-scroll">
            <table className="dash-table">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header, index) => {
                      const toggle = header.column.getToggleSortingHandler();
                      const onSortKeyDown = (e: KeyboardEvent<HTMLTableCellElement>) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        toggle?.(e);
                      };
                      return (
                        <th
                          key={header.id}
                          className={cn(
                            'dash-focusable',
                            index === 0 && 'dash-th-sticky',
                          )}
                          tabIndex={0}
                          aria-sort={
                            header.column.getIsSorted() === 'asc'
                              ? 'ascending'
                              : header.column.getIsSorted() === 'desc'
                                ? 'descending'
                                : 'none'
                          }
                          onClick={toggle}
                          onKeyDown={onSortKeyDown}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <SortIndicator dir={header.column.getIsSorted()} />
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.slice(0, MAX_VISIBLE_ROWS).map((row) => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell, index) => (
                      <td
                        key={cell.id}
                        className={cn(index === 0 && 'dash-td-sticky')}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > MAX_VISIBLE_ROWS ? (
              <p className="tw:mt-2 tw:text-xs tw:text-muted">
                {t('optDashRecentTruncated', { shown: MAX_VISIBLE_ROWS, total: rows.length })}
              </p>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
