import type { ReactElement } from 'react';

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
  className,
}: {
  option: EChartsOption | null;
  deps: unknown[];
  empty?: string;
  className?: string;
}): ReactElement {
  const ref = useEcharts(option, deps);
  return (
    <div className={cn('dash-chart', className)}>
      <div ref={ref} className="dash-chart-canvas" />
      {option === null && empty ? <div className="dash-empty dash-chart-empty">{empty}</div> : null}
    </div>
  );
}
