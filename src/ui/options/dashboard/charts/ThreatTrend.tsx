import type { ReactElement } from 'react';

import type { ThreatTrendPoint } from '../data/selectors';
import type { TimeRangeId } from '../data/time-range';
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
  title,
  rangeId = '7d',
}: {
  points: ThreatTrendPoint[];
  emptyLabel: string;
  labels: VerdictLabels;
  title: string;
  /** 24h renders stacked columns; longer ranges keep the area line. */
  rangeId?: TimeRangeId;
}): ReactElement {
  const colors = useThemeColors();
  const hasData = points.some(
    (p) => p.malicious + p.suspicious + p.clean + p.unknown + p.error > 0,
  );
  const asBars = rangeId === '24h';
  const denseAxis = points.length > 45;

  const seriesBase = [
    { name: labels.malicious, data: points.map((p) => p.malicious), area: 0.38 },
    { name: labels.suspicious, data: points.map((p) => p.suspicious), area: 0.34 },
    { name: labels.clean, data: points.map((p) => p.clean), area: 0.28 },
    { name: labels.unknown, data: points.map((p) => p.unknown), area: 0.22 },
    { name: labels.error, data: points.map((p) => p.error), area: 0.22 },
  ] as const;

  const option: EChartsOption | null = hasData
    ? {
        color: [
          colors.danger,
          colors.warn,
          colors.clean,
          colors.muted,
          colors.theme === 'light' ? '#e11d48' : '#fb7185',
        ],
        textStyle: baseChartTextStyle(colors),
        tooltip: {
          trigger: 'axis',
          axisPointer: {
            type: asBars ? 'shadow' : 'line',
            lineStyle: asBars ? undefined : { color: colors.border, width: 1 },
          },
        },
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
          boundaryGap: asBars,
          data: points.map((p) => p.label),
          axisLabel: {
            color: colors.muted,
            hideOverlap: true,
            interval: asBars ? 'auto' : denseAxis ? 'auto' : 0,
            fontSize: asBars ? 10 : undefined,
          },
          axisLine: { lineStyle: { color: colors.border } },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          minInterval: 1,
          axisLabel: { color: colors.muted },
          splitLine: {
            lineStyle: {
              color: colors.border,
              opacity: 0.28,
              width: 1,
              type: 'dashed',
            },
          },
        },
        series: seriesBase.map((s, index) =>
          asBars
            ? {
                name: s.name,
                type: 'bar' as const,
                stack: 'threat',
                barMaxWidth: 18,
                itemStyle:
                  index === seriesBase.length - 1
                    ? { borderRadius: [3, 3, 0, 0] }
                    : undefined,
                data: s.data,
              }
            : {
                name: s.name,
                type: 'line' as const,
                stack: 'threat',
                areaStyle: { opacity: s.area },
                smooth: true,
                showSymbol: false,
                // A stacked all-zero series would trace the total in its own colour.
                lineStyle: { width: s.data.every((n) => n === 0) ? 0 : index >= 3 ? 1.25 : 1.5 },
                data: s.data,
              },
        ),
      }
    : null;

  return (
    <ChartFrame
      option={option}
      text={`${title}: ${seriesBase.map((s) => `${s.name} ${s.data.reduce((a, b) => a + b, 0)}`).join(', ')}`}
      deps={[points, labels, rangeId]}
      empty={emptyLabel}
      className="dash-chart-h"
    />
  );
}
