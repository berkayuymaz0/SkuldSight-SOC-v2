import type { ReactElement } from 'react';

import type { HeatmapCell } from '../data/selectors';
import { heatmapDayNames, useUiLang } from '../lib/ui-lang';
import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';

export function ActivityHeatmap({
  cells,
  emptyLabel,
}: {
  cells: HeatmapCell[];
  emptyLabel: string;
}): ReactElement {
  const colors = useThemeColors();
  const uiLang = useUiLang();
  const dayNames = heatmapDayNames(uiLang);
  const hasData = cells.some((c) => c.count > 0);
  const end = cells[cells.length - 1]?.date;
  const start = cells[0]?.date;
  const emptyCell = colors.theme === 'light' ? '#e8edf4' : '#152033';
  const midCell = colors.theme === 'light' ? '#9fd9c0' : '#2f6b58';

  const option: EChartsOption | null =
    hasData && start && end
      ? {
          textStyle: baseChartTextStyle(colors),
          tooltip: {
            formatter: (params: unknown) => {
              const p = params as { data?: [string, number] };
              if (!p?.data) return '';
              return `${p.data[0]}: ${p.data[1]}`;
            },
          },
          visualMap: {
            show: false,
            min: 0,
            max: Math.max(1, ...cells.map((c) => c.count)),
            inRange: {
              color: [emptyCell, midCell, colors.accent],
            },
          },
          calendar: {
            // Centred both ways so the card can absorb the column's leftover
            // height without stranding the calendar at the top edge.
            top: 'middle',
            left: 'center',
            // Fixed square cells: an 'auto' width would stretch the ~10 week
            // columns across the whole card and read as a bar chart. 28px is
            // the largest size that still fits the narrow column.
            cellSize: [28, 28],
            range: [start, end],
            itemStyle: {
              borderWidth: 2,
              borderColor: colors.surface,
              borderRadius: 4,
            },
            splitLine: { show: false },
            yearLabel: { show: false },
            monthLabel: { color: colors.muted, fontSize: 11 },
            dayLabel: { color: colors.muted, fontSize: 11, nameMap: dayNames },
          },
          series: [
            {
              type: 'heatmap',
              coordinateSystem: 'calendar',
              data: cells.map((c) => [c.date, c.count] as [string, number]),
            },
          ],
        }
      : null;

  return (
    <ChartFrame
      option={option}
      deps={[cells, uiLang]}
      empty={emptyLabel}
      className="tw:min-h-52 tw:flex-1"
    />
  );
}
