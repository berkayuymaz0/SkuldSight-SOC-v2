import { useMemo, useState, type ReactElement } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';

import type {
  ScanEvent,
  ScanEventKind,
  ScanEventSource,
  ScanEventVerdict,
} from '@/shared/scan-events';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import type { TranslateFn } from '../lib/i18n';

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
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function sortIndicator(dir: false | 'asc' | 'desc'): string {
  if (dir === 'asc') return ' ▲';
  if (dir === 'desc') return ' ▼';
  return '';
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
  const [globalFilter, setGlobalFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<ScanEventKind | 'all'>('all');
  const [verdictFilter, setVerdictFilter] = useState<ScanEventVerdict | 'all'>('all');

  const filtered = useMemo(() => {
    // Cap before TanStack sort/filter — UI only renders 100 rows.
    const capped = events.slice(0, 200);
    return capped.filter((e) => {
      if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
      if (verdictFilter !== 'all' && e.verdict !== verdictFilter) return false;
      return true;
    });
  }, [events, kindFilter, verdictFilter]);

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
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;

  return (
    <Card className="tw:flex tw:flex-col">
      <CardHeader>
        <CardTitle>{t('optDashRecentTitle')}</CardTitle>
        <CardDescription>
          {hasEvents ? t('optDashRecentSub') : t('optDashCollecting')}
        </CardDescription>
      </CardHeader>
      <CardContent className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
        <div className="tw:mb-3 tw:flex tw:flex-wrap tw:gap-2">
          <input
            className="dash-input dash-focusable tw:min-w-[10rem] tw:flex-1"
            placeholder={t('optDashSearch')}
            aria-label={t('optDashSearch')}
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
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
        {!hasEvents ? (
          <div className="dash-empty">{t('optDashCollecting')}</div>
        ) : rows.length === 0 ? (
          <div className="dash-empty">{t('optDashNoMatches')}</div>
        ) : (
          <div className="dash-scroll">
            <table className="dash-table">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        aria-sort={
                          header.column.getIsSorted() === 'asc'
                            ? 'ascending'
                            : header.column.getIsSorted() === 'desc'
                              ? 'descending'
                              : 'none'
                        }
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sortIndicator(header.column.getIsSorted())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.slice(0, 100).map((row) => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
