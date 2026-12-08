"use client";
// Equity page: one dot per neighborhood (map 1's measure across, map 2's up) with the regression line.
// Hollow dots = census survey estimates with a large margin of error (striped on the maps).
import { useMemo } from "react";
import EChart from "@/components/EChart";
import type { Fit } from "@/lib/regression";

/** How to write a measure's numbers on an axis. Values are already multiplied by `scale`. */
export type Axis = { scale: number; unit?: string; prefix?: string; suffix?: string; signed?: boolean; max?: number };
export type ScatterPoint = { name: string; x: number; y: number; xLabel: string; yLabel: string; uncertain: boolean };
type Side = { label: string; title: string; axis: Axis };
type Props = { points: ScatterPoint[]; fit: Fit | null; x: Side; y: Side };

const DOT = "#3b82f6", LINE = "#ea580c";

const fmtTick = (a: Axis) => (v: number) =>
  `${v < 0 ? "−" : a.signed && v > 0 ? "+" : ""}${a.prefix ?? ""}${Math.abs(v).toLocaleString("en-US")}${a.suffix ?? ""}`;

export default function EquityScatter({ points, fit, x, y }: Props) {
  const option = useMemo(() => {
    const axis = (a: Axis) => ({
      type: "value", scale: true,
      axisLabel: { formatter: fmtTick(a), hideOverlap: true },
      // The line can pass below 0 or above 100%, where no neighborhood can be: cut it off there.
      min: (v: { min: number }) => (!a.signed && v.min < 0 ? 0 : null),
      max: (v: { max: number }) => (a.max !== undefined && v.max > a.max ? a.max : null),
    });
    const xs = points.map((p) => p.x);
    const ends = fit ? [Math.min(...xs), Math.max(...xs)].map((v) => [v, fit.slope * v + fit.intercept]) : [];
    const dots = (name: string, uncertain: boolean) => ({
      name, type: "scatter", symbolSize: 9,
      itemStyle: uncertain ? { color: "transparent", borderColor: DOT, borderWidth: 1.5 } : { color: DOT, opacity: 0.7 },
      data: points.filter((p) => p.uncertain === uncertain).map((p) => ({ value: [p.x, p.y], p })),
    });
    const hasUncertain = points.some((p) => p.uncertain);
    return {
      tooltip: {
        trigger: "item", confine: true,
        formatter: ({ data }: { data: { p?: ScatterPoint } }) =>
          data.p ? `<b>${data.p.name}</b><br/>${x.label}: ${data.p.xLabel}<br/>${y.label}: ${data.p.yLabel}` : "",
      },
      legend: { top: 0 },
      grid: { left: 60, right: 25, top: 60, bottom: 30 },
      xAxis: axis(x.axis),
      yAxis: axis(y.axis),
      series: [
        dots("Neighborhood", false),
        ...(hasUncertain ? [dots("Uncertain census estimate", true)] : []),
        ...(fit ? [{ name: "Regression line", type: "line", data: ends, showSymbol: false, silent: true, z: 3,
          lineStyle: { width: 2, color: LINE }, itemStyle: { color: LINE } }] : []),
      ],
    };
  }, [points, fit, x, y]);

  return (
    <div className="text-xs text-zinc-600 dark:text-zinc-400">
      <div className="mb-1">↑ {y.title}</div>
      <EChart option={option} className="h-[28rem] w-full" />
      <div className="mt-1 text-right">{x.title} →</div>
    </div>
  );
}
