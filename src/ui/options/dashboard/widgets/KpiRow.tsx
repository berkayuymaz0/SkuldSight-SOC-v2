import type { ReactElement } from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';

import { Sparkline, type SparklineTone } from '../charts/Sparkline';
import type { KpiView } from '../data/selectors';
import { Card, CardContent } from '../components/ui/card';
import type { TranslateFn } from '../lib/i18n';
import { cn } from '../lib/utils';

/** Whether a rising value is bad news (threat counters) or just activity. */
type DeltaTone = 'threat' | 'neutral';

const formatPercent = (n: number): string => `${n > 0 ? '+' : ''}${n.toFixed(0)}%`;

function DeltaChip({
  delta,
  tone,
  format,
}: {
  delta: number | null;
  tone: DeltaTone;
  format: (n: number) => string;
}): ReactElement {
  const up = delta != null && delta > 0;
  const down = delta != null && delta < 0;
  const bad = tone === 'threat' && up;
  const good = tone === 'threat' && down;

  return (
    <span
      className={cn(
        'dash-kpi-delta',
        bad && 'dash-kpi-delta-bad',
        good && 'dash-kpi-delta-good',
        !bad && !good && 'dash-kpi-delta-neutral',
      )}
      aria-hidden={delta == null}
    >
      {up ? (
        <TrendingUp className="dash-kpi-delta-icon" aria-hidden="true" />
      ) : down ? (
        <TrendingDown className="dash-kpi-delta-icon" aria-hidden="true" />
      ) : (
        <Minus className="dash-kpi-delta-icon" aria-hidden="true" />
      )}
      {delta == null ? '—' : format(delta)}
    </span>
  );
}

function KpiCard({
  label,
  value,
  delta,
  sparkline,
  spark,
  tone,
  format = (n) => String(Math.round(n)),
  formatDelta = formatPercent,
}: {
  label: string;
  value: number;
  delta: number | null;
  sparkline: number[];
  spark: SparklineTone;
  tone: DeltaTone;
  format?: (n: number) => string;
  formatDelta?: (n: number) => string;
}): ReactElement {
  return (
    <Card className="tw:min-w-0">
      <CardContent className="tw:flex tw:flex-col tw:gap-1.5">
        <span className="dash-kpi-label tw:truncate">
          {label}
        </span>
        <div className="tw:flex tw:items-end tw:justify-between tw:gap-2">
          <strong className="tw:text-2xl tw:leading-none tw:font-semibold tw:tracking-tighter tw:tabular-nums tw:text-text">
            {format(value)}
          </strong>
          <DeltaChip delta={delta} tone={tone} format={formatDelta} />
        </div>
        <Sparkline values={sparkline} tone={spark} />
      </CardContent>
    </Card>
  );
}

export function KpiRow({
  kpi,
  note,
  t,
}: {
  kpi: KpiView;
  /** What the changes are measured against. */
  note: string;
  t: TranslateFn;
}): ReactElement {
  return (
    <div>
    <div className="tw:grid tw:grid-cols-2 tw:gap-4 tw:sm:grid-cols-3 tw:lg:grid-cols-5">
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
        spark="danger"
        tone="threat"
      />
      <KpiCard
        label={t('optDashKpiSuspicious')}
        value={kpi.suspicious.value}
        delta={kpi.suspicious.pct}
        sparkline={kpi.suspicious.sparkline}
        spark="warn"
        tone="threat"
      />
      <KpiCard
        label={t('optDashKpiErrorRate')}
        value={kpi.errorRate.value}
        delta={kpi.errorRate.pct}
        sparkline={kpi.errorRate.sparkline}
        spark="muted"
        tone="threat"
        format={(n) => `${n.toFixed(0)}%`}
        formatDelta={(n) => t('optDashKpiPoints', { n: `${n > 0 ? '+' : ''}${n.toFixed(0)}` })}
      />
      <KpiCard
        label={t('optDashKpiAbuse')}
        value={kpi.abuseLookups.value}
        delta={kpi.abuseLookups.pct}
        sparkline={kpi.abuseLookups.sparkline}
        spark="info"
        tone="neutral"
      />
    </div>
    {note ? <p className="dash-sub tw:mt-2">{note}</p> : null}
    </div>
  );
}
