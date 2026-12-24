import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import type { SimulationResult } from "@rea/protocol";

interface SimulationChartProps {
  simulation: SimulationResult;
}

const PALETTE = [
  "#4cc9f0",
  "#f472b6",
  "#fbbf24",
  "#34d399",
  "#a78bfa",
  "#fb7185",
  "#60a5fa",
  "#f97316",
];

/** Interactive species-vs-time chart for a Gillespie simulation trace. */
export function SimulationChart({ simulation }: SimulationChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    const compact = simulation.trace.length <= 60;
    const series = simulation.species.map((name, idx) => ({
      name,
      type: "line" as const,
      step: "end" as const,
      showSymbol: compact,
      symbolSize: 4,
      connectNulls: true,
      data: simulation.trace.map((step) => [
        Number(step.time.toFixed(6)),
        step.state[idx] ?? 0,
      ]),
      lineStyle: { width: 2, color: PALETTE[idx % PALETTE.length] },
      itemStyle: { color: PALETTE[idx % PALETTE.length] },
      emphasis: { focus: "series" as const },
    }));
    chart.setOption({
      backgroundColor: "transparent",
      animationDuration: 260,
      color: PALETTE,
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(10,16,24,0.96)",
        borderColor: "#2a4057",
        textStyle: { color: "#dbeafe", fontSize: 11 },
        axisPointer: { type: "line", lineStyle: { color: "#4b6a85", type: "dashed" } },
      },
      legend: {
        top: 0,
        type: "scroll",
        textStyle: { color: "#9fb5cc", fontSize: 10 },
        inactiveColor: "#4b5f74",
      },
      grid: { left: 44, right: 16, top: 34, bottom: 28 },
      xAxis: {
        type: "value",
        name: "time",
        nameTextStyle: { color: "#647a91", fontSize: 9 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 9 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      yAxis: {
        type: "value",
        name: "molecules",
        minInterval: 1,
        nameTextStyle: { color: "#647a91", fontSize: 9 },
        axisLine: { lineStyle: { color: "#2a3d52" } },
        axisLabel: { color: "#7c91a8", fontSize: 9 },
        splitLine: { lineStyle: { color: "#152231" } },
      },
      series,
    });
    const resize = () => chart.resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      chart.dispose();
    };
  }, [simulation]);

  return <div ref={containerRef} className="sim-chart" />;
}
