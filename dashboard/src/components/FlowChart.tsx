"use client";
// Requests created vs closed per month (top), and the difference (bottom):
// red bars = more created than closed (backlog grew), green = backlog shrank.
// Two panels with one shared time axis instead of one chart with two y-scales.
// The slider starts on the page's chosen year and moves when that year changes.
import { useMemo } from "react";
import EChart from "@/components/EChart";
import type { FlowRow } from "@/lib/performance-data";

const CREATED = "#2563eb";
const CLOSED = "#16a34a";
const GREW = "#dc2626";
const SHRANK = "#16a34a";

export default function FlowChart({ rows, noun, year }: { rows: FlowRow[]; noun: string; year: number }) {
  const option = useMemo(() => {
    const months = rows.map((r) => r.month);
    const inYear = months.filter((m) => m.startsWith(`${year}-`));
    const visible = inYear.length ? inYear : months.slice(-12); // in January the new year has no complete month yet
    const showSymbol = visible.length === 1; // a line needs two months; show a dot for one
    const gap = {
      silent: true,
      itemStyle: { color: "rgba(234, 179, 8, 0.15)" },
      label: { formatter: "2025 data gap", position: "insideTop" },
      data: [[{ xAxis: "2025-04" }, { xAxis: "2025-05" }]],
    };
    return {
      tooltip: {
        trigger: "axis",
        formatter: (ps: { dataIndex: number }[]) => {
          const r = rows[ps[0].dataIndex];
          const net = r.created - r.closed;
          return `<b>${r.month}</b><br/>Created: ${r.created.toLocaleString()}<br/>Closed: ${r.closed.toLocaleString()}` +
            `<br/>Backlog ${net >= 0 ? "grew" : "shrank"} by ${Math.abs(net).toLocaleString()}`;
        },
      },
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      legend: { top: 0, data: ["Created", "Closed"] },
      grid: [
        { left: 70, right: 20, top: 40, height: "52%" },
        { left: 70, right: 20, top: "70%", bottom: 70 },
      ],
      xAxis: [
        { type: "category", data: months, gridIndex: 0, axisLabel: { show: false } },
        { type: "category", data: months, gridIndex: 1 },
      ],
      yAxis: [
        { type: "value", gridIndex: 0, name: noun, nameTextStyle: { align: "left" } },
        { type: "value", gridIndex: 1, name: "created − closed", nameTextStyle: { align: "left" },
          splitNumber: 2, axisLabel: { hideOverlap: true } }, // short panel: few labels
      ],
      dataZoom: [
        { type: "slider", xAxisIndex: [0, 1], startValue: visible[0], endValue: visible.at(-1), bottom: 10 },
        { type: "inside", xAxisIndex: [0, 1], startValue: visible[0], endValue: visible.at(-1) },
      ],
      series: [
        { name: "Created", type: "line", xAxisIndex: 0, yAxisIndex: 0, showSymbol,
          lineStyle: { width: 2 }, itemStyle: { color: CREATED }, data: rows.map((r) => r.created), markArea: gap },
        { name: "Closed", type: "line", xAxisIndex: 0, yAxisIndex: 0, showSymbol,
          lineStyle: { width: 2 }, itemStyle: { color: CLOSED }, data: rows.map((r) => r.closed) },
        { name: "Net", type: "bar", xAxisIndex: 1, yAxisIndex: 1,
          data: rows.map((r) => {
            const v = r.created - r.closed;
            return { value: v, itemStyle: { color: v >= 0 ? GREW : SHRANK } };
          }) },
      ],
    };
  }, [rows, noun, year]);

  return <EChart option={option} className="h-[30rem] w-full" />;
}
