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
}: {
  option: EChartsOption | null;
  deps: unknown[];
  empty?: string;
  emptyIcon?: LucideIcon;
  className?: string;
}): ReactElement {
  const ref = useEcharts(option, deps);
  return (
    <div className={cn('dash-chart', className)}>
      <div ref={ref} className="dash-chart-canvas" />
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
