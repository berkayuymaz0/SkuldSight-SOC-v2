import type { ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';
import { BarChart3 } from 'lucide-react';

import { EmptyState } from '../components/EmptyState';
import { cn } from '../lib/utils';
import { useEcharts, type EChartsOption } from './echarts';

/**
 * Keeps the ECharts host element mounted at all times. Swapping the canvas
 * out for an empty-state node would detach the ref, and the chart would never
 * initialise once data finally arrives.
 */
export function ChartFrame({
  option,
  deps,
  empty,
  emptyIcon = BarChart3,
  className,
  text,
}: {
  option: EChartsOption | null;
  deps: unknown[];
  empty?: string;
  emptyIcon?: LucideIcon;
  className?: string;
  /** What the drawing shows, for people who cannot see it. */
  text: string;
}): ReactElement {
  const ref = useEcharts(option, deps);
  return (
    <div className={cn('dash-chart', className)}>
      <div ref={ref} className="dash-chart-canvas" aria-hidden="true" />
      {option === null ? null : <p className="sr-only">{text}</p>}
      {option === null && empty ? (
        <EmptyState
          icon={emptyIcon}
          message={empty}
          className="dash-chart-empty"
        />
      ) : null}
    </div>
  );
}
