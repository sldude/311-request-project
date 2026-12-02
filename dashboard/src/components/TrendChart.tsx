"use client";
// Monthly requests, stacked by department (largest departments; the rest = "Other").
import { useMemo } from "react";
import EChart from "@/components/EChart";
import type { MonthDept } from "@/lib/overview-data";

const MAX_SERIES = 8;

export default function TrendChart({ rows, noun }: { rows: MonthDept[]; noun: string }) {
  const option = useMemo(() => {
    const months = [...new Set(rows.map((r) => r.month))].sort();
    const totals = new Map<string, number>();
    for (const r of rows) totals.set(r.dept, (totals.get(r.dept) ?? 0) + r.n);
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
    const top = ranked.slice(0, MAX_SERIES);
    const names = ranked.length > MAX_SERIES ? [...top, "Other"] : top;

    const idx = new Map(months.map((m, i) => [m, i]));
    const data = new Map(names.map((n) => [n, new Array<number>(months.length).fill(0)]));
    for (const r of rows) {
      const name = top.includes(r.dept) ? r.dept : "Other";
      data.get(name)![idx.get(r.month)!] += r.n;
    }
    // Start zoomed in on the last 5 years; drag the slider to see back to 2010.
    const startIdx = Math.max(0, months.length - 60);

    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (v: unknown) => Number(v).toLocaleString(),
      },
      legend: { type: "scroll", top: 0 },
      grid: { left: 60, right: 20, top: 40, bottom: 70 },
      xAxis: { type: "category", data: months },
      yAxis: { type: "value", name: noun, nameTextStyle: { align: "left" } },
      dataZoom: [
        { type: "slider", startValue: months[startIdx], endValue: months[months.length - 1], bottom: 10 },
        { type: "inside" },
      ],
      series: names.map((name, i) => ({
        name,
        type: "bar",
        stack: "total",
        data: data.get(name),
        // Shade the months where the 2025 source file is missing most rows.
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
  }, [rows, noun]);

  return <EChart option={option} className="h-[28rem] w-full" />;
}
