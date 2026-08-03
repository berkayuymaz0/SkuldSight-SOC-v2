import type { ReactElement } from 'react';

import type { ThreatTrendPoint } from '../data/selectors';
import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';

export interface VerdictLabels {
  malicious: string;
  suspicious: string;
  clean: string;
  unknown: string;
  error: string;
}

export function ThreatTrend({
  points,
  emptyLabel,
  labels,
}: {
  points: ThreatTrendPoint[];
  emptyLabel: string;
  labels: VerdictLabels;
}): ReactElement {
  const colors = useThemeColors();
  const hasData = points.some(
    (p) => p.malicious + p.suspicious + p.clean + p.unknown + p.error > 0,
  );

  const option: EChartsOption | null = hasData
    ? {
        color: [colors.danger, colors.warn, colors.clean, colors.muted, colors.muted],
        textStyle: baseChartTextStyle(colors),
        tooltip: { trigger: 'axis' },
        legend: {
          bottom: 0,
          icon: 'roundRect',
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { color: colors.muted },
        },
        grid: { left: 40, right: 16, top: 24, bottom: 48 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: points.map((p) => p.label),
          axisLabel: { color: colors.muted },
          axisLine: { lineStyle: { color: colors.border } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          minInterval: 1,
          axisLabel: { color: colors.muted },
          splitLine: { lineStyle: { color: colors.border, opacity: 0.4 } },
        },
        series: [
          {
            name: labels.malicious,
            type: 'line',
            stack: 'threat',
            areaStyle: { opacity: 0.55 },
            smooth: true,
            showSymbol: false,
            data: points.map((p) => p.malicious),
          },
          {
            name: labels.suspicious,
            type: 'line',
            stack: 'threat',
            areaStyle: { opacity: 0.55 },
            smooth: true,
            showSymbol: false,
            data: points.map((p) => p.suspicious),
          },
          {
            name: labels.clean,
            type: 'line',
            stack: 'threat',
            areaStyle: { opacity: 0.45 },
            smooth: true,
            showSymbol: false,
            data: points.map((p) => p.clean),
          },
          {
            name: labels.unknown,
            type: 'line',
            stack: 'threat',
            areaStyle: { opacity: 0.35 },
            smooth: true,
            showSymbol: false,
            data: points.map((p) => p.unknown),
          },
          {
            name: labels.error,
            type: 'line',
            stack: 'threat',
            areaStyle: { opacity: 0.35 },
            smooth: true,
            showSymbol: false,
            data: points.map((p) => p.error),
          },
        ],
      }
    : null;

  return (
    <ChartFrame
      option={option}
      deps={[points, labels]}
      empty={emptyLabel}
      className="tw:h-56"
    />
  );
}
