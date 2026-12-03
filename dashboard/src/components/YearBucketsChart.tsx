"use client";
// How fast requests closed, per created year: 100%-stacked close-time buckets.
import { useMemo } from "react";
import EChart from "@/components/EChart";
import { BUCKET_COLORS, BUCKET_LABELS } from "@/lib/buckets";

type Row = { year: number; timed: number; b: number[] };

export default function YearBucketsChart({ rows, currentYear }: { rows: Row[]; currentYear: number }) {
  const option = useMemo(() => {
    const shown = rows.filter((r) => r.timed > 0);
    const years = shown.map((r) => (r.year === currentYear ? `${r.year}*` : String(r.year)));
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (ps: { dataIndex: number; seriesIndex: number; marker: string; seriesName: string }[]) => {
          const r = shown[ps[0].dataIndex];
          const lines = [...ps].reverse().map((p) => {
            const n = r.b[p.seriesIndex];
            return `${p.marker}${p.seriesName}: <b>${((n / r.timed) * 100).toFixed(1)}%</b> (${n.toLocaleString()})`;
          });
          const head = `<b>${r.year}</b>${r.year === currentYear ? " (so far)" : ""} · ${r.timed.toLocaleString()} closed`;
          return [head, ...lines].join("<br/>");
        },
      },
      legend: { type: "scroll", top: 0 },
      grid: { left: 50, right: 20, top: 40, bottom: 30 },
      xAxis: { type: "category", data: years },
      yAxis: { type: "value", max: 100, axisLabel: { formatter: "{value}%" } },
      series: BUCKET_LABELS.map((name, i) => ({
        name,
        type: "bar",
        stack: "share",
        barCategoryGap: "25%",
        itemStyle: { color: BUCKET_COLORS[i] },
        data: shown.map((r) => (r.b[i] / r.timed) * 100),
      })),
    };
  }, [rows, currentYear]);

  return <EChart option={option} className="h-96 w-full" />;
}
