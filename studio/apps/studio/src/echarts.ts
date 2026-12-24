import * as echarts from "echarts/core";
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

export default echarts;
