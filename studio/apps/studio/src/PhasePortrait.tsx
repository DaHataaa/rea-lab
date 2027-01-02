import { useEffect, useRef, type MutableRefObject } from "react";
import type { EChartsCoreOption } from "echarts/core";
import type { OdeResult, SimulationResult } from "@rea/protocol";
import echarts, {
  CHART_PALETTE,
  chartZoomPercent,
  insideZoomConfig,
  makeChartController,
  resetChartZoom,
  type ChartController,
} from "./echarts";
import { useI18n } from "./i18n";

interface PhasePortraitProps {
  simulation: SimulationResult;
  ode: OdeResult | null;
  showOde: boolean;
  xIndex: number;
  yIndex: number;
  controllerRef: MutableRefObject<ChartController | null>;
  onZoomChange: (percent: number) => void;
}

/** Species-vs-species phase portrait of the Gillespie path with ODE overlay. */
export function PhasePortrait({
  simulation,
  ode,
  showOde,
  xIndex,
  yIndex,
  controllerRef,
  onZoomChange,
}: PhasePortraitProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomCallbackRef = useRef(onZoomChange);
  zoomCallbackRef.current = onZoomChange;
  const { lang } = useI18n();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    const initialName = lang === "en" ? "initial" : "начало";
    const finalName = lang === "en" ? "final" : "финал";
    const n = simulation.species.length;
    const xi = Math.min(Math.max(0, xIndex), n - 1);
    const yi = Math.min(Math.max(0, yIndex), n - 1);
    const xName = simulation.species[xi] ?? "X";
    const yName = simulation.species[yi] ?? "Y";
    const compact = simulation.trace.length <= 80;
    const initial = simulation.trace[0]?.state ?? [];
    const final = simulation.trace[simulation.trace.length - 1]?.state ?? initial;

    const series: Array<Record<string, unknown>> = [
      {
        name: "Gillespie",
        type: "line",
        data: simulation.trace.map((step) => [step.state[xi] ?? 0, step.state[yi] ?? 0]),
        showSymbol: compact,
        symbol: "circle",
        symbolSize: 4,
        lineStyle: { width: 1.9, color: "#4cc9f0", opacity: 0.9 },
        itemStyle: { color: "#4cc9f0" },
        emphasis: { focus: "series" as const },
        z: 3,
      },
    ];
    if (showOde && ode && ode.species.length === n) {
      series.push({
        name: "ODE RK4",
        type: "line",
        data: ode.trace.map((point) => [
          Number((point.state[xi] ?? 0).toFixed(6)),
          Number((point.state[yi] ?? 0).toFixed(6)),
        ]),
        showSymbol: false,
        connectNulls: true,
        lineStyle: { width: 1.6, color: "#fbbf24", type: "dashed", opacity: 0.9 },
        itemStyle: { color: "#fbbf24" },
        emphasis: { focus: "series" as const },
        z: 2,
      });
    }
    series.push(
      {
        name: initialName,
        type: "scatter",
        data: [[initial[xi] ?? 0, initial[yi] ?? 0]],
        symbolSize: 11,
        itemStyle: { color: "#34d399", borderColor: "#eafff5", borderWidth: 1.5 },
        z: 6,
      },
      {
        name: finalName,
        type: "scatter",
        data: [[final[xi] ?? 0, final[yi] ?? 0]],
        symbolSize: 11,
        itemStyle: { color: "#f472b6", borderColor: "#ffe4f2", borderWidth: 1.5 },
        z: 6,
      },
    );

    const option = {
      backgroundColor: "transparent",
      animationDuration: 260,
      color: CHART_PALETTE,
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(10,16,24,0.96)",
        borderColor: "#2a4057",
        textStyle: { color: "#dbeafe", fontSize: 11 },
        formatter: (params: unknown) => {
          const p = params as { seriesName?: string; value?: [number, number] } | undefined;
          const value = Array.isArray(p?.value) ? p.value : [0, 0];
          return `<b>${p?.seriesName ?? ""}</b><br/>${xName} = ${Number(value[0]).toFixed(2)}<br/>${yName} = ${Number(value[1]).toFixed(2)}`;
        },
      },
      legend: {
        top: 0,
        left: 62,
        right: 64,
        type: "scroll",
        textStyle: { color: "#9fb5cc", fontSize: 10 },
        inactiveColor: "#4b5f74",
        pageTextStyle: { color: "#7c91a8" },
        pageIconColor: "#7c91a8",
        pageIconInactiveColor: "#39495a",
      },
      grid: { left: 50, right: 20, top: 38, bottom: 40 },
      // One inside zoom drives both axes: wheel/buttons zoom the phase plane,
      // dragging pans it.  The reset button restores the full initial view.
      dataZoom: [insideZoomConfig({ yAxisIndex: 0 })],
      xAxis: {
        type: "value",
        name: xName,
        nameLocation: "middle",
        nameGap: 25,
        scale: true,
        nameTextStyle: { color: "#9fb5cc", fontSize: 11, fontWeight: 600 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      yAxis: {
        type: "value",
        name: yName,
        nameLocation: "middle",
        nameGap: 32,
        scale: true,
        nameTextStyle: { color: "#9fb5cc", fontSize: 11, fontWeight: 600 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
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
  }, [simulation, ode, showOde, xIndex, yIndex, lang, controllerRef]);

  return <div ref={containerRef} className="sim-chart" />;
}
