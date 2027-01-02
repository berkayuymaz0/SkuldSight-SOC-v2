import type { ReactElement } from 'react';

import type { BatchSummaryView } from '../data/selectors';
import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';
import type { VerdictLabels } from './ThreatTrend';

export function BatchCompare({
  batches,
  emptyLabel,
  labels,
  emptyBucketLabel,
}: {
  batches: BatchSummaryView[];
  emptyLabel: string;
  labels: VerdictLabels;
  emptyBucketLabel: string;
}): ReactElement {
  const colors = useThemeColors();
  const hasData = batches.length > 0;
  const ordered = hasData ? batches.slice().reverse() : [];
  const rotateLabels = batches.length > 3;
  const errorColor = colors.theme === 'light' ? '#e11d48' : '#fb7185';

  const option: EChartsOption | null = hasData
    ? {
        // Unknown/no-data uses the same neutral token as ThreatTrend.
        color: [colors.danger, colors.warn, colors.clean, colors.muted, errorColor, colors.muted],
        textStyle: baseChartTextStyle(colors),
        tooltip: { trigger: 'axis' },
        legend: {
          bottom: 0,
          icon: 'roundRect',
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { color: colors.muted },
        },
        // Rotated file names need extra room before the legend row.
        grid: { left: 40, right: 16, top: 16, bottom: rotateLabels ? 76 : 52 },
        xAxis: {
          type: 'category',
          data: ordered.map((b) => b.fileName.slice(0, 18) || b.id.slice(0, 10)),
          axisLabel: {
            color: colors.muted,
            rotate: rotateLabels ? 24 : 0,
            fontSize: 10,
            hideOverlap: true,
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
        series: [
          {
            name: labels.malicious,
            type: 'bar',
            stack: 'batch',
            data: ordered.map((b) => b.counts.malicious),
          },
          {
            name: labels.suspicious,
            type: 'bar',
            stack: 'batch',
            data: ordered.map((b) => b.counts.suspicious),
          },
          {
            name: labels.clean,
            type: 'bar',
            stack: 'batch',
            data: ordered.map((b) => b.counts.clean),
          },
          {
            name: labels.unknown,
            type: 'bar',
            stack: 'batch',
            data: ordered.map((b) => b.counts.unknown),
          },
          {
            name: labels.error,
            type: 'bar',
            stack: 'batch',
            data: ordered.map((b) => b.counts.error),
          },
          {
            name: emptyBucketLabel,
            type: 'bar',
            stack: 'batch',
            itemStyle: { borderRadius: [3, 3, 0, 0] },
            data: ordered.map((b) => b.counts.empty),
          },
        ],
      }
    : null;

  return (
    <ChartFrame
      option={option}
      deps={[batches, labels]}
      text={ordered.map((b) => `${b.fileName || b.id}: ${b.total}, ${labels.malicious} ${b.counts.malicious}, ${labels.suspicious} ${b.counts.suspicious}, ${labels.error} ${b.counts.error}`).join('; ')}
      empty={emptyLabel}
      className="dash-chart-h"
    />
  );
}
