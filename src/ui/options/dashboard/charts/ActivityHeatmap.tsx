import type { ReactElement } from 'react';

import type { HeatmapCell } from '../data/selectors';
import { heatmapDayNames, useUiLang } from '../lib/ui-lang';
import { useThemeColors } from '../lib/theme';
import { ChartFrame } from './ChartFrame';
import { baseChartTextStyle, type EChartsOption } from './echarts';

export function ActivityHeatmap({
  cells,
  emptyLabel,
  describe,
}: {
  cells: HeatmapCell[];
  emptyLabel: string;
  describe: (total: number, busiestDay: string, count: number) => string;
}): ReactElement {
  const colors = useThemeColors();
  const uiLang = useUiLang();
  const dayNames = heatmapDayNames(uiLang);
  const busiest = cells.reduce<HeatmapCell | undefined>((a, b) => (!a || b.count > a.count ? b : a), undefined);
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
            // Centred so the card can absorb the column's leftover height
            // without stranding the calendar at the top edge.
            top: 'middle',
            // Cell width follows the card (the left inset fits the day labels);
            // .dash-heatmap caps it so the ~10 week columns stay near square.
            left: 36,
            right: 4,
            cellSize: ['auto', 26],
            range: [start, end],
            itemStyle: {
              // ECharts paints white behind the cells by default.
              color: 'transparent',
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
      text={describe(cells.reduce((sum, c) => sum + c.count, 0), busiest?.date ?? '', busiest?.count ?? 0)}
      deps={[cells, uiLang]}
      empty={emptyLabel}
      className="dash-heatmap tw:min-h-60 tw:flex-1"
    />
  );
}
