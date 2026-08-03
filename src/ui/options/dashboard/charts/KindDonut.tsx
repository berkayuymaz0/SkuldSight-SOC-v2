import type { ReactElement } from 'react';

import type { KindDonutSlice } from '../data/selectors';
import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';

const KIND_COLORS: Record<string, string> = {
  ip: '#38bdf8',
  domain: '#a78bfa',
  url: '#34d399',
  file: '#fbbf24',
};

export function KindDonut({
  slices,
  emptyLabel,
  labels,
}: {
  slices: KindDonutSlice[];
  emptyLabel: string;
  labels: Record<string, string>;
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
        graphic: {
          type: 'text',
          left: 'center',
          top: '40%',
          style: {
            text: String(total),
            fill: colors.text,
            fontSize: 22,
            fontWeight: 600,
            align: 'center',
          },
        },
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
              itemStyle: { color: KIND_COLORS[s.kind] ?? colors.accent },
            })),
          },
        ],
      }
    : null;

  return (
    <ChartFrame
      option={option}
      deps={[slices, labels]}
      empty={emptyLabel}
      className="tw:h-56"
    />
  );
}
