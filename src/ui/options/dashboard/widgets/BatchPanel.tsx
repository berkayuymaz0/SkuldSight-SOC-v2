import type { ReactElement } from 'react';

import { uiLocale } from '@/i18n';
import { BatchCompare } from '../charts/BatchCompare';
import type { VerdictLabels } from '../charts/ThreatTrend';
import type { BatchSummaryView } from '../data/selectors';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { LoadingShell } from '../components/LoadingShell';
import type { TranslateFn } from '../lib/i18n';

export function BatchPanel({
  batches,
  labels,
  loading = false,
  hasLoaded = false,
  t,
}: {
  batches: BatchSummaryView[];
  labels: VerdictLabels;
  loading?: boolean;
  hasLoaded?: boolean;
  t: TranslateFn;
}): ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('optDashBatchTitle')}</CardTitle>
        <CardDescription>{t('optDashBatchSub')}</CardDescription>
      </CardHeader>
      <CardContent>
        <LoadingShell loading={loading} hasLoaded={hasLoaded} variant="chart">
          <BatchCompare
            batches={batches}
            emptyLabel={t('optDashBatchEmpty')}
            labels={labels}
            emptyBucketLabel={t('optDashBatchNoResult')}
          />
          {batches.length > 0 && (
            <ul className="tw:mt-3 tw:space-y-1 tw:text-xs tw:text-muted">
              {batches.map((b) => (
                <li key={b.id} className="tw:flex tw:items-center tw:justify-between tw:gap-2">
                  <span className="tw:truncate">{b.fileName || b.id}</span>
                  <span className="tw:shrink-0 tw:tabular-nums">
                    {new Date(b.ts).toLocaleDateString(uiLocale())} · {b.total}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </LoadingShell>
      </CardContent>
    </Card>
  );
}
