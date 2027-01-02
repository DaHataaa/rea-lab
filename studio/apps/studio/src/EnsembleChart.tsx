import { useEffect, useRef, type MutableRefObject } from "react";
import type { EChartsCoreOption } from "echarts/core";
import type { EnsemblePoint, EnsembleResult } from "@rea/protocol";
import echarts, {
  CHART_PALETTE,
  chartZoomPercent,
  insideZoomConfig,
  makeChartController,
  resetChartZoom,
  speciesColor,
  type ChartController,
} from "./echarts";
import { useI18n } from "./i18n";

interface EnsembleChartProps {
  ensemble: EnsembleResult;
  /** Species index whose p10–p90 band is highlighted. */
  focus: number;
  controllerRef: MutableRefObject<ChartController | null>;
  onZoomChange: (percent: number) => void;
}

function nearestPoint(ensemble: EnsembleResult, time: number): EnsemblePoint {
  const last = ensemble.points.length - 1;
  if (last <= 0 || ensemble.horizon <= 0) return ensemble.points[0];
  const ratio = Math.min(1, Math.max(0, time / ensemble.horizon));
  return ensemble.points[Math.round(ratio * last)] ?? ensemble.points[0];
}

/** Ensemble mean trajectories with a p10–p90 band for the focused species. */
export function EnsembleChart({
  ensemble,
  focus,
  controllerRef,
  onZoomChange,
}: EnsembleChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomCallbackRef = useRef(onZoomChange);
  zoomCallbackRef.current = onZoomChange;
  const { lang } = useI18n();
  const focusIndex = Math.min(Math.max(0, focus), Math.max(0, ensemble.species.length - 1));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    const timeName = lang === "en" ? "time" : "время";
    const meanName = lang === "en" ? "molecules (mean)" : "молекулы (среднее)";
    const runsWord = lang === "en" ? "runs" : "прогонов";
    const focusColor = speciesColor(focusIndex);
    const series: Array<Record<string, unknown>> = [];

    // Invisible stacked lower bound + visible delta form a translucent band
    // behind the mean lines.  Both helpers are excluded from the legend.
    series.push({
      name: "__band_lo",
      type: "line",
      stack: "focusBand",
      symbol: "none",
      silent: true,
      showSymbol: false,
      lineStyle: { opacity: 0 },
      areaStyle: { opacity: 0 },
      emphasis: { disabled: true },
      data: ensemble.points.map((p) => [Number(p.time.toFixed(6)), p.p10[focusIndex] ?? 0]),
      z: 1,
    });
    series.push({
      name: "__band_hi",
      type: "line",
      stack: "focusBand",
      symbol: "none",
      silent: true,
      showSymbol: false,
      lineStyle: { opacity: 0 },
      areaStyle: { color: focusColor, opacity: 0.18 },
      emphasis: { disabled: true },
      data: ensemble.points.map((p) => [
        Number(p.time.toFixed(6)),
        Math.max(0, (p.p90[focusIndex] ?? 0) - (p.p10[focusIndex] ?? 0)),
      ]),
      z: 1,
    });

    ensemble.species.forEach((name, idx) => {
      series.push({
        name,
        type: "line",
        showSymbol: false,
        symbol: "circle",
        symbolSize: 4,
        connectNulls: true,
        data: ensemble.points.map((p) => [
          Number(p.time.toFixed(6)),
          Number((p.mean[idx] ?? 0).toFixed(6)),
        ]),
        lineStyle: { width: 2, color: speciesColor(idx) },
        itemStyle: { color: speciesColor(idx) },
        emphasis: { focus: "series" as const },
        z: 3,
      });
    });

    const option = {
      backgroundColor: "transparent",
      animationDuration: 260,
      color: CHART_PALETTE,
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(10,16,24,0.96)",
        borderColor: "#2a4057",
        textStyle: { color: "#dbeafe", fontSize: 11 },
        axisPointer: { type: "line", lineStyle: { color: "#4b6a85", type: "dashed" } },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { value?: [number, number] } | undefined;
          const time = Array.isArray(first?.value) ? Number(first.value[0]) : 0;
          const point = nearestPoint(ensemble, time);
          const rows = ensemble.species
            .map((name, idx) => {
              const mean = (point.mean[idx] ?? 0).toFixed(2);
              const lo = (point.p10[idx] ?? 0).toFixed(2);
              const hi = (point.p90[idx] ?? 0).toFixed(2);
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;line-height:1.55"><span style="color:${speciesColor(idx)}">● ${name}</span><span><b>${mean}</b> <span style="color:#7c91a8">[${lo} – ${hi}]</span></span></div>`;
            })
            .join("");
          return `<div style="min-width:190px;font-size:11px;color:#dbeafe"><div style="color:#9fb5cc;margin-bottom:4px">t = ${point.time.toFixed(3)} · ${ensemble.runs} ${runsWord}</div>${rows}</div>`;
        },
      },
      legend: {
        top: 0,
        left: 84,
        right: 64,
        type: "scroll",
        data: ensemble.species,
        textStyle: { color: "#9fb5cc", fontSize: 10 },
        inactiveColor: "#4b5f74",
        pageTextStyle: { color: "#7c91a8" },
        pageIconColor: "#7c91a8",
        pageIconInactiveColor: "#39495a",
      },
      grid: { left: 48, right: 18, top: 36, bottom: 30 },
      xAxis: {
        type: "value",
        name: timeName,
        min: 0,
        nameTextStyle: { color: "#647a91", fontSize: 10 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      yAxis: {
        type: "value",
        name: meanName,
        min: 0,
        nameTextStyle: { color: "#647a91", fontSize: 10 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      dataZoom: [insideZoomConfig()],
      series,
    };
    chart.setOption(option as EChartsCoreOption);
    controllerRef.current = makeChartController(chart, 1.35, (percent) =>
      zoomCallbackRef.current(percent),
    );
    const handleZoom = () => zoomCallbackRef.current(chartZoomPercent(chart));
    const handleReset = () => resetChartZoom(chart);
    chart.on("dataZoom", handleZoom);
    chart.on("dblclick", handleReset);
    zoomCallbackRef.current(chartZoomPercent(chart));
    const resize = () => chart.resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      chart.off("dataZoom", handleZoom);
      chart.off("dblclick", handleReset);
      controllerRef.current = null;
      chart.dispose();
    };
  }, [ensemble, focusIndex, lang, controllerRef]);

  return <div ref={containerRef} className="sim-chart" />;
}
