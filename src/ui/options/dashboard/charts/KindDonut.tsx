import type { ReactElement } from 'react';

import type { KindDonutSlice } from '../data/selectors';
import { kindChartColor, useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';

export function KindDonut({
  slices,
  emptyLabel,
  labels,
  totalLabel,
  title,
}: {
  slices: KindDonutSlice[];
  emptyLabel: string;
  labels: Record<string, string>;
  /** Center subtitle under the total count (e.g. optDashKpiTotal). */
  totalLabel: string;
  title: string;
}): ReactElement {
  const colors = useThemeColors();
  const hasData = slices.some((s) => s.value > 0);
  const total = slices.reduce((acc, s) => acc + s.value, 0);

  const option: EChartsOption | null = hasData
    ? {
        textStyle: baseChartTextStyle(colors),
        tooltip: { trigger: 'item', valueFormatter: (v) => String(v) },
        legend: {
          bottom: 0,
          icon: 'circle',
          itemWidth: 9,
          itemHeight: 9,
          textStyle: { color: colors.muted },
        },
        // Center readout replaces the per-slice labels we suppress below.
        graphic: [
          {
            type: 'text',
            left: 'center',
            top: '36%',
            style: {
              text: String(total),
              fill: colors.text,
              fontSize: 22,
              fontWeight: 650,
              align: 'center',
              verticalAlign: 'middle',
            },
          },
          {
            type: 'text',
            left: 'center',
            top: '48%',
            style: {
              text: totalLabel,
              fill: colors.muted,
              fontSize: 11,
              fontWeight: 500,
              align: 'center',
              verticalAlign: 'middle',
            },
          },
        ],
        series: [
          {
            type: 'pie',
            radius: ['52%', '74%'],
            center: ['50%', '45%'],
            avoidLabelOverlap: true,
            itemStyle: { borderRadius: 4, borderColor: colors.surface, borderWidth: 2 },
            label: { show: false },
            emphasis: { scaleSize: 4 },
            data: slices.map((s) => ({
              name: labels[s.kind] ?? s.kind,
              value: s.value,
              itemStyle: {
                color: kindChartColor(colors, s.kind) || colors.accent,
              },
            })),
          },
        ],
      }
    : null;

  return (
    <ChartFrame
      option={option}
      text={`${title}: ${slices.map((s) => `${labels[s.kind] ?? s.kind} ${s.value}`).join(', ')}`}
      deps={[slices, labels, totalLabel]}
      empty={emptyLabel}
      className="dash-chart-h"
    />
  );
}
