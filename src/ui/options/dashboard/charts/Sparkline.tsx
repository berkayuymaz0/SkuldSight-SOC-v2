import type { ReactElement } from 'react';

import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { type EChartsOption } from './echarts';

/** ECharts paints on canvas and cannot resolve `var(--token)`, so callers pick
 *  a tone and the resolved theme colour is looked up here. */
export type SparklineTone = 'accent' | 'danger' | 'warn' | 'muted' | 'info';

export function Sparkline({
  values,
  tone = 'accent',
}: {
  values: number[];
  tone?: SparklineTone;
}): ReactElement {
  const colors = useThemeColors();
  const stroke =
    tone === 'danger'
      ? colors.danger
      : tone === 'warn'
        ? colors.warn
        : tone === 'muted'
          ? colors.muted
          : tone === 'info'
            ? colors.info
            : colors.accent;
  const hasData = values.some((v) => v > 0);

  const option: EChartsOption | null = hasData
    ? {
        animation: false,
        grid: { left: 0, right: 0, top: 2, bottom: 2 },
        xAxis: { type: 'category', show: false, data: values.map((_, i) => i) },
        yAxis: { type: 'value', show: false, min: 0 },
        series: [
          {
            type: 'line',
            data: values,
            showSymbol: false,
            smooth: true,
            lineStyle: { width: 1.5, color: stroke },
            areaStyle: { color: stroke, opacity: 0.18 },
          },
        ],
      }
    : null;

  return <ChartFrame option={option} deps={[values, stroke]} className="tw:h-8" />;
}
