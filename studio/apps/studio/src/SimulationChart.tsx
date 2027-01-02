import { useEffect, useRef, type MutableRefObject } from "react";
import type { EChartsCoreOption } from "echarts/core";
import type { OdeResult, SimulationResult } from "@rea/protocol";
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

interface SimulationChartProps {
  simulation: SimulationResult;
  ode: OdeResult | null;
  showOde: boolean;
  controllerRef: MutableRefObject<ChartController | null>;
  onZoomChange: (percent: number) => void;
}

/** Interactive species-vs-time chart for Gillespie + deterministic ODE traces. */
export function SimulationChart({
  simulation,
  ode,
  showOde,
  controllerRef,
  onZoomChange,
}: SimulationChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomCallbackRef = useRef(onZoomChange);
  zoomCallbackRef.current = onZoomChange;
  const { lang } = useI18n();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    const timeName = lang === "en" ? "time" : "время";
    const moleculesName = lang === "en" ? "molecules" : "молекулы";
    const compact = simulation.trace.length <= 60;
    const series: Array<Record<string, unknown>> = simulation.species.map((name, idx) => ({
      name,
      type: "line",
      step: "end",
      showSymbol: compact,
      symbolSize: 4,
      connectNulls: true,
      data: simulation.trace.map((step) => [
        Number(step.time.toFixed(6)),
        step.state[idx] ?? 0,
      ]),
      lineStyle: { width: 2, color: speciesColor(idx) },
      itemStyle: { color: speciesColor(idx) },
      emphasis: { focus: "series" as const },
      z: 3,
    }));
    if (showOde && ode) {
      ode.species.forEach((name, idx) => {
        series.push({
          name: `${name} · ODE`,
          type: "line",
          step: false,
          showSymbol: false,
          connectNulls: true,
          data: ode.trace.map((point) => [
            Number(point.time.toFixed(6)),
            Number((point.state[idx] ?? 0).toFixed(6)),
          ]),
          lineStyle: {
            width: 1.6,
            type: "dashed",
            color: speciesColor(idx),
            opacity: 0.9,
          },
          itemStyle: { color: speciesColor(idx) },
          emphasis: { focus: "series" as const },
          z: 2,
        });
      });
    }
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
      },
      legend: {
        top: 0,
        left: 84,
        right: 64,
        type: "scroll",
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
        nameTextStyle: { color: "#647a91", fontSize: 10 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      yAxis: {
        type: "value",
        name: moleculesName,
        minInterval: 1,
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
  }, [simulation, ode, showOde, lang, controllerRef]);

  return <div ref={containerRef} className="sim-chart" />;
}
