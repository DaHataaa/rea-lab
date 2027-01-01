import * as echarts from "echarts/core";
import type { EChartsType } from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

// Register only the ECharts pieces Studio actually renders.  This keeps the
// desktop bundle small and startup fast compared with importing all of ECharts.
echarts.use([
  LineChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  CanvasRenderer,
]);

/** Shared qualitative palette for every chart in Time Lab. */
export const CHART_PALETTE = [
  "#4cc9f0",
  "#f472b6",
  "#fbbf24",
  "#34d399",
  "#a78bfa",
  "#fb7185",
  "#60a5fa",
  "#f97316",
];

export function speciesColor(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length];
}

/** Imperative zoom handle exposed by chart components to the Time Lab toolbar. */
export interface ChartController {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

interface ZoomState {
  start?: number;
  end?: number;
}

function currentZoom(chart: EChartsType): { start: number; end: number } {
  const option = chart.getOption() as { dataZoom?: ZoomState[] } | undefined;
  const dz = option?.dataZoom?.[0];
  const start = typeof dz?.start === "number" && Number.isFinite(dz.start) ? dz.start : 0;
  const end = typeof dz?.end === "number" && Number.isFinite(dz.end) ? dz.end : 100;
  return { start: Math.max(0, Math.min(100, start)), end: Math.max(0, Math.min(100, end)) };
}

/** Visible window as percent of the full data range (100% = fit). */
export function chartZoomPercent(chart: EChartsType): number {
  const { start, end } = currentZoom(chart);
  const span = Math.max(0.02, end - start);
  return Math.max(1, Math.round(10000 / span));
}

/** Zoom the chart's inside dataZoom window around its centre. */
export function zoomChart(chart: EChartsType, factor: number): void {
  const { start, end } = currentZoom(chart);
  const span = Math.max(0.02, Math.min(100, end - start));
  const nextSpan = Math.max(2, Math.min(100, span / factor));
  const center = (start + end) / 2;
  let nextStart = center - nextSpan / 2;
  let nextEnd = center + nextSpan / 2;
  if (nextStart < 0) {
    nextEnd -= nextStart;
    nextStart = 0;
  }
  if (nextEnd > 100) {
    nextStart -= nextEnd - 100;
    nextEnd = 100;
  }
  nextStart = Math.max(0, Math.min(100, nextStart));
  nextEnd = Math.max(nextStart + 2, Math.min(100, nextEnd));
  chart.dispatchAction({ type: "dataZoom", start: nextStart, end: nextEnd });
}

export function resetChartZoom(chart: EChartsType): void {
  chart.dispatchAction({ type: "dataZoom", start: 0, end: 100 });
}

export function makeChartController(
  chart: EChartsType,
  step = 1.35,
  onChange?: (percent: number) => void,
): ChartController {
  const notify = () => onChange?.(chartZoomPercent(chart));
  return {
    zoomIn: () => {
      zoomChart(chart, step);
      notify();
    },
    zoomOut: () => {
      zoomChart(chart, 1 / step);
      notify();
    },
    resetZoom: () => {
      resetChartZoom(chart);
      notify();
    },
  };
}

/** Common inside dataZoom config: wheel zoom + drag pan, x-axis by default. */
export function insideZoomConfig(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "inside",
    xAxisIndex: 0,
    filterMode: "none",
    start: 0,
    end: 100,
    zoomOnMouseWheel: true,
    moveOnMouseMove: true,
    moveOnMouseWheel: false,
    ...extra,
  };
}

export default echarts;
