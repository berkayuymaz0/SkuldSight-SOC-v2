import type { CSSProperties, ReactElement } from 'react';

import { Sparkline, type SparklineTone } from '../charts/Sparkline';
import type { KpiView } from '../data/selectors';
import { Card, CardContent } from '../components/ui/card';
import type { TranslateFn } from '../lib/i18n';
import { cn } from '../lib/utils';

/** Whether a rising value is bad news (threat counters) or just activity. */
type DeltaTone = 'threat' | 'neutral';

function formatDelta(pct: number | null): string {
  if (pct == null) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(0)}%`;
}

function KpiCard({
  label,
  value,
  delta,
  sparkline,
  accent,
  spark,
  tone,
  format = (n) => String(Math.round(n)),
}: {
  label: string;
  value: number;
  delta: number | null;
  sparkline: number[];
  accent?: string;
  spark: SparklineTone;
  tone: DeltaTone;
  format?: (n: number) => string;
}): ReactElement {
  const up = delta != null && delta > 0;
  const down = delta != null && delta < 0;
  const bad = tone === 'threat' && up;
  const good = tone === 'threat' && down;

  return (
    <Card
      className="dash-card-kpi tw:min-w-0"
      style={{ '--dash-accent': accent } as CSSProperties}
    >
      <CardContent className="tw:flex tw:flex-col tw:gap-2">
        <span className="tw:truncate tw:text-xs tw:font-medium tw:uppercase tw:tracking-wide tw:text-muted">
          {label}
        </span>
        <div className="tw:flex tw:items-end tw:justify-between tw:gap-2">
          <strong className="tw:text-2xl tw:leading-none tw:font-semibold tw:text-text">
            {format(value)}
          </strong>
          <span
            className={cn(
              'tw:shrink-0 tw:text-xs tw:font-semibold tw:tabular-nums',
              bad && 'tw:text-danger',
              good && 'tw:text-accent',
              !bad && !good && 'tw:text-muted',
            )}
            aria-hidden={delta == null}
          >
            {up ? '▲ ' : down ? '▼ ' : ''}
            {formatDelta(delta)}
          </span>
        </div>
        <Sparkline values={sparkline} tone={spark} />
      </CardContent>
    </Card>
  );
}

export function KpiRow({
  kpi,
  t,
}: {
  kpi: KpiView;
  t: TranslateFn;
}): ReactElement {
  return (
    <div className="tw:grid tw:grid-cols-2 tw:gap-3 tw:sm:grid-cols-3 tw:lg:grid-cols-5">
      <KpiCard
        label={t('optDashKpiTotal')}
        value={kpi.total.value}
        delta={kpi.total.pct}
        sparkline={kpi.total.sparkline}
        spark="accent"
        tone="neutral"
      />
      <KpiCard
        label={t('optDashKpiMalicious')}
        value={kpi.malicious.value}
        delta={kpi.malicious.pct}
        sparkline={kpi.malicious.sparkline}
        accent="var(--danger)"
        spark="danger"
        tone="threat"
      />
      <KpiCard
        label={t('optDashKpiSuspicious')}
        value={kpi.suspicious.value}
        delta={kpi.suspicious.pct}
        sparkline={kpi.suspicious.sparkline}
        accent="var(--warn)"
        spark="warn"
        tone="threat"
      />
      <KpiCard
        label={t('optDashKpiErrorRate')}
        value={kpi.errorRate.value}
        delta={kpi.errorRate.pct}
        sparkline={kpi.errorRate.sparkline}
        accent="var(--muted)"
        spark="muted"
        tone="threat"
        format={(n) => `${n.toFixed(0)}%`}
      />
      <KpiCard
        label={t('optDashKpiAbuse')}
        value={kpi.abuseLookups.value}
        delta={kpi.abuseLookups.pct}
        sparkline={kpi.abuseLookups.sparkline}
        accent="var(--info, var(--accent))"
        spark="info"
        tone="neutral"
      />
    </div>
  );
}
