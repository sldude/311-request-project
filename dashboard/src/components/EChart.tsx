"use client";
// Thin React wrapper around ECharts. Only the chart types/components we use are
// imported, which keeps the browser download small (tree-shaking).
import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, LineChart, ScatterChart } from "echarts/charts";
import {
  DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent,
  TooltipComponent, VisualMapComponent,
} from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";

echarts.use([BarChart, HeatmapChart, LineChart, ScatterChart, GridComponent, LegendComponent,
  TooltipComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, VisualMapComponent,
  LabelLayout, CanvasRenderer]); // LabelLayout: keeps line-end labels from overlapping (Compare trend)

type Props = { option: EChartsCoreOption; className?: string };

export default function EChart({ option, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  // Create the chart once (re-created if the system switches light/dark mode).
  useEffect(() => {
    const node = el.current!;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const init = () => {
      chart.current?.dispose();
      chart.current = echarts.init(node, media.matches ? "dark" : undefined);
      chart.current.setOption({ backgroundColor: "transparent", ...option });
    };
    init();
    const resize = new ResizeObserver(() => chart.current?.resize());
    resize.observe(node);
    media.addEventListener("change", init);
    return () => {
      resize.disconnect();
      media.removeEventListener("change", init);
      chart.current?.dispose();
      chart.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- option updates are handled below
  }, []);

  // New data (e.g. another category): update the existing chart in place.
  useEffect(() => {
    chart.current?.setOption({ backgroundColor: "transparent", ...option }, { notMerge: true });
  }, [option]);

  return <div ref={el} className={className ?? "h-96 w-full"} />;
}
