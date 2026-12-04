"use client";
// Monthly trend lines: one per picked neighborhood (slot colour) plus Baltimore
// (grey, dashed). Values arrive ready to plot (per 1,000 residents or counts).
import { useMemo } from "react";
import EChart from "@/components/EChart";

export type TrendSeries = { name: string; color: string; values: number[]; dashed?: boolean };

const shortName = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s);

export default function CompareTrend({ months, series, unit, digits }:
  { months: string[]; series: TrendSeries[]; unit: string; digits: number }) {
  const option = useMemo(() => {
    const fmt = (v: unknown) => Number(v).toLocaleString("en-US", { maximumFractionDigits: digits });
    // Start zoomed in on the last 5 years; drag the slider to see back to 2010.
    const startIdx = Math.max(0, months.length - 60);
    return {
      color: series.map((s) => s.color),
      tooltip: { trigger: "axis", valueFormatter: fmt },
      legend: { type: "scroll", top: 0 },
      grid: { left: 60, right: 130, top: 40, bottom: 70 }, // right: room for the line-end labels
      xAxis: { type: "category", data: months, boundaryGap: false },
      yAxis: { type: "value", name: unit, nameTextStyle: { align: "left" }, splitLine: { lineStyle: { opacity: 0.4 } } },
      dataZoom: [
        { type: "slider", startValue: months[startIdx], endValue: months[months.length - 1], bottom: 10 },
        { type: "inside" },
      ],
      series: series.map((s, i) => ({
        name: s.name,
        type: "line",
        data: s.values,
        showSymbol: false,
        symbolSize: 8,
        lineStyle: { width: 2, type: s.dashed ? "dashed" : "solid" },
        emphasis: { focus: "series" },
        // Name at the right end of each line, so identity isn't colour alone.
        endLabel: { show: true, formatter: () => shortName(s.name), fontSize: 11 },
        labelLayout: { moveOverlap: "shiftY" },
        ...(i === 0 && {
          markArea: {
            silent: true,
            itemStyle: { color: "rgba(234, 179, 8, 0.15)" },
            label: { formatter: "2025 data gap", position: "insideTop" },
            data: [[{ xAxis: "2025-04" }, { xAxis: "2025-05" }]],
          },
        }),
      })),
    };
  }, [months, series, unit, digits]);

  return <EChart option={option} className="h-[26rem] w-full" />;
}
