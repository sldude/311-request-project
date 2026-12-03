"use client";
// Requests still open today, per department, stacked by how long they've been open.
import { useMemo } from "react";
import EChart from "@/components/EChart";

// Sequential reds: darker = older.
const AGE_COLORS = ["#fcbba1", "#fc9272", "#ef3b2c", "#cb181d", "#67000d"];

type Props = { departments: string[]; bands: string[]; counts: number[][] }; // counts[dept][band]

export default function BacklogChart({ departments, bands, counts }: Props) {
  const option = useMemo(() => {
    // ECharts draws the first category at the bottom; reverse so the largest is on top.
    const depts = [...departments].reverse();
    const rows = [...counts].reverse();
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (v: unknown) => Number(v).toLocaleString(),
      },
      legend: { top: 0 },
      grid: { left: 10, right: 30, top: 40, bottom: 20, containLabel: true },
      xAxis: { type: "value", name: "open" },
      yAxis: { type: "category", data: depts, axisLabel: { width: 170, overflow: "truncate" } },
      series: bands.map((name, i) => ({
        name,
        type: "bar",
        stack: "open",
        itemStyle: { color: AGE_COLORS[i] },
        data: rows.map((r) => r[i]),
      })),
    };
  }, [departments, bands, counts]);

  const height = Math.max(160, 60 + departments.length * 28);
  return (
    <div style={{ height }}><EChart option={option} className="h-full w-full" /></div>
  );
}
