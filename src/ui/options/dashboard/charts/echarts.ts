// Tree-shaken ECharts kurulum + tema yardımcıları.

import { useEffect, useRef, type RefObject } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts';
import {
  CalendarComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';

import { useThemeColors, type DashboardThemeColors } from '../lib/theme';

echarts.use([
  BarChart,
  HeatmapChart,
  LineChart,
  PieChart,
  CalendarComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

export type { EChartsOption };
export { echarts };

export function baseChartTextStyle(colors: DashboardThemeColors) {
  return {
    color: colors.text,
    fontFamily: 'inherit',
  };
}

/**
 * Mounts an ECharts instance on the returned ref.
 *
 * Initialisation is deferred until the host element actually has a box: the
 * Dashboard can mount while its tab panel is `display:none`, and ECharts
 * silently produces a 0x0 canvas in that case. A null `option` renders an
 * empty chart rather than skipping init, so the instance survives the
 * no-data -> data transition.
 */
export function useEcharts(
  option: EChartsOption | null,
  deps: unknown[] = [],
): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null);
  const colors = useThemeColors();
  const chartRef = useRef<echarts.EChartsType | null>(null);
  const optionRef = useRef<EChartsOption | null>(option);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const ensureChart = (): echarts.EChartsType | null => {
      if (chartRef.current) return chartRef.current;
      if (el.clientWidth === 0 || el.clientHeight === 0) return null;
      const chart = echarts.init(el, undefined, { renderer: 'canvas' });
      chartRef.current = chart;
      if (optionRef.current) chart.setOption(optionRef.current, { notMerge: true });
      return chart;
    };

    ensureChart();
    const ro = new ResizeObserver(() => {
      ensureChart()?.resize();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    optionRef.current = option;
    const chart = chartRef.current;
    if (!chart) return;
    if (!option) {
      chart.clear();
      return;
    }
    chart.setOption(option, { notMerge: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- explicit deps + colors
  }, [option, colors.theme, colors.text, colors.accent, ...deps]);

  return ref;
}
