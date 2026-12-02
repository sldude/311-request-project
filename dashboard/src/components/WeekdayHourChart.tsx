"use client";
// Heatmap: when requests come in (weekday × hour of day, Baltimore time).
import { useMemo } from "react";
import EChart from "@/components/EChart";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOURS = Array.from({ length: 24 }, (_, h) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`));

export default function WeekdayHourChart({ rows }: { rows: { dow: number; hour: number; n: number }[] }) {
  const option = useMemo(() => {
    const max = Math.max(1, ...rows.map((r) => r.n));
    return {
      tooltip: {
        formatter: (p: { value: [number, number, number] }) =>
          `${DAYS[p.value[1]]} ${HOURS[p.value[0]]}: ${p.value[2].toLocaleString()} requests`,
      },
      grid: { left: 40, right: 10, top: 10, bottom: 60 },
      xAxis: { type: "category", data: HOURS, splitArea: { show: true } },
      yAxis: { type: "category", data: DAYS, inverse: true, splitArea: { show: true } },
      visualMap: {
        min: 0, max, calculable: true, orient: "horizontal", left: "center", bottom: 0,
        inRange: { color: ["#eff6ff", "#93c5fd", "#2563eb", "#1e3a8a"] },
      },
      // value = [hour, weekday index (0 = Mon), count]
      series: [{ type: "heatmap", data: rows.map((r) => [r.hour, r.dow - 1, r.n]) }],
    };
  }, [rows]);
  return <EChart option={option} className="h-72 w-full" />;
}
