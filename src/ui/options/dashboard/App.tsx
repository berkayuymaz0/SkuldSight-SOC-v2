import { useMemo, useState, type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';

import { ActivityHeatmap } from './charts/ActivityHeatmap';
import { KindDonut } from './charts/KindDonut';
import { ThreatTrend } from './charts/ThreatTrend';
import { DeferMount } from './components/DeferMount';
import { LoadingShell } from './components/LoadingShell';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { useDashboardData } from './data/use-dashboard-data';
import type { TimeRangeId } from './data/time-range';
import { useT } from './lib/i18n';
import { cn } from './lib/utils';
import { BatchPanel } from './widgets/BatchPanel';
import { ExportMenu } from './widgets/ExportMenu';
import { IntegrationHealth } from './widgets/IntegrationHealth';
import { KpiRow } from './widgets/KpiRow';
import { NewsDigest } from './widgets/NewsDigest';
import { RecentScansTable } from './widgets/RecentScansTable';
import { TopLists } from './widgets/TopLists';

const RANGES: TimeRangeId[] = ['24h', '7d', '30d', 'all'];

const RANGE_KEYS = {
  '24h': 'optDashRange24h',
  '7d': 'optDashRange7d',
  '30d': 'optDashRange30d',
  all: 'optDashRangeAll',
} as const;

export function App(): ReactElement {
  const t = useT();
  const { loading, hasLoaded, selectors, news, refresh, rangeId, setRangeId } =
    useDashboardData();
  const [reloads, setReloads] = useState(0);

  const kindLabels = useMemo(
    () => ({
      ip: t('optDashKindIp'),
      domain: t('optDashKindDomain'),
      url: t('optDashKindUrl'),
      file: t('optDashKindFile'),
    }),
    [t],
  );

  const verdictLabels = useMemo(
    () => ({
      malicious: t('optDashVerdictMalicious'),
      suspicious: t('optDashVerdictSuspicious'),
      clean: t('optDashVerdictClean'),
      unknown: t('optDashVerdictUnknown'),
      error: t('optDashVerdictError'),
    }),
    [t],
  );

  return (
    <section
      className="tw:flex tw:flex-col tw:gap-4 tw:pb-8"
      aria-labelledby="dash-title"
      aria-busy={loading}
    >
      <header className="dash-head tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
        <div className="tw:min-w-0">
          <h1 id="dash-title" className="dash-title">
            {t('optDashTitle')}
          </h1>
          <p className="dash-sub">{t('optDashSub')}</p>
        </div>
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <div className="dash-range" role="group" aria-label={t('optDashTimeRange')}>
            {RANGES.map((id) => (
              <button
                key={id}
                type="button"
                className="dash-range-btn dash-focusable"
                aria-pressed={rangeId === id}
                onClick={() => setRangeId(id)}
              >
                {t(RANGE_KEYS[id])}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              refresh();
              setReloads((n) => n + 1);
            }}
            aria-label={t('optDashRefresh')}
            title={t('optDashRefresh')}
          >
            <RefreshCw className={cn('tw:h-4 tw:w-4', loading && 'tw:animate-spin')} />
          </Button>
          <ExportMenu selectors={selectors} t={t} />
        </div>
      </header>

      <LoadingShell loading={loading} hasLoaded={hasLoaded} variant="kpi">
        <KpiRow
          kpi={selectors.kpi}
          note={rangeId === 'all' || !selectors.hasEvents
            ? ''
            : t(selectors.canCompare ? 'optDashKpiCompare' : 'optDashKpiNoCompare')}
          t={t}
        />
      </LoadingShell>

      <div className="tw:grid tw:gap-4 tw:lg:grid-cols-3">
        <Card className="tw:lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('optDashThreatTrend')}</CardTitle>
            <CardDescription>{t('optDashThreatTrendSub')}</CardDescription>
          </CardHeader>
          <CardContent>
            <LoadingShell loading={loading} hasLoaded={hasLoaded} variant="chart">
              <ThreatTrend
                points={selectors.threatTrend}
                emptyLabel={t('optDashNoData')}
                labels={verdictLabels}
                title={t('optDashThreatTrend')}
                rangeId={rangeId}
              />
            </LoadingShell>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('optDashKindDonut')}</CardTitle>
            <CardDescription>{t('optDashKindDonutSub')}</CardDescription>
          </CardHeader>
          <CardContent>
            <LoadingShell loading={loading} hasLoaded={hasLoaded} variant="chart">
              <KindDonut
                slices={selectors.kindDonut}
                emptyLabel={t('optDashNoData')}
                labels={kindLabels}
                totalLabel={t('optDashKpiTotal')}
                title={t('optDashKindDonut')}
              />
            </LoadingShell>
          </CardContent>
        </Card>
      </div>

      {/* One two-column region rather than two grid rows: the narrow cards are
          shorter than the wide ones, and separate rows leave a dead gap
          between them. Each column's trailing card absorbs the slack instead. */}
      <div className="tw:grid tw:gap-4 tw:lg:grid-cols-3">
        <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-4 tw:lg:col-span-2">
          <DeferMount>
            <RecentScansTable
              events={selectors.filtered}
              hasEvents={selectors.hasEvents}
              t={t}
            />
          </DeferMount>
          <DeferMount>
            <TopLists
              topDomains={selectors.topDomains}
              topRiskyIps={selectors.topRiskyIps}
              topRepeats={selectors.topRepeats}
              hasEvents={selectors.hasEvents}
              t={t}
            />
          </DeferMount>
        </div>
        <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-4">
          <IntegrationHealth peerStats={selectors.peerStats} reloads={reloads} t={t} />
          {/* The calendar only spans ~10 week columns, so it stays in the
              narrow column to keep its cells square instead of stretching flat. */}
          <DeferMount className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
            <Card className="tw:flex tw:flex-1 tw:flex-col">
              <CardHeader>
                <CardTitle>{t('optDashHeatmap')}</CardTitle>
                <CardDescription>{t('optDashHeatmapSub')}</CardDescription>
              </CardHeader>
              <CardContent className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
                <LoadingShell
                  loading={loading}
                  hasLoaded={hasLoaded}
                  variant="chart"
                  className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col"
                >
                  <ActivityHeatmap
                    cells={selectors.heatmap}
                    emptyLabel={t('optDashNoData')}
                    describe={(total, day, count) => t('optDashHeatmapText', { total, day, count })}
                  />
                </LoadingShell>
              </CardContent>
            </Card>
          </DeferMount>
        </div>
      </div>

      <div className="tw:grid tw:gap-4 tw:lg:grid-cols-3">
        <div className="tw:min-w-0 tw:lg:col-span-2">
          <DeferMount>
            <BatchPanel
              batches={selectors.batches}
              labels={verdictLabels}
              loading={loading}
              hasLoaded={hasLoaded}
              t={t}
            />
          </DeferMount>
        </div>
        <div className="tw:min-w-0">
          <DeferMount>
            <NewsDigest items={news} t={t} />
          </DeferMount>
        </div>
      </div>
    </section>
  );
}
