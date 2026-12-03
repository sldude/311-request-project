"use client";
// Searchable list of every request type and how the dashboard classifies it.
import { useMemo, useState } from "react";
import type { TypeRow } from "@/lib/about-data";

type Props = { rows: TypeRow[]; categories: { id: string; label: string }[] };

export default function TypeCatalog({ rows, categories }: Props) {
  const [text, setText] = useState("");
  const [cat, setCat] = useState("");
  const label = useMemo(() => new Map(categories.map((c) => [c.id, c.label])), [categories]);

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase();
    return rows.filter((r) => (!cat || r.category === cat) &&
      (!t || [r.type, r.department, r.group, r.note ?? ""].some((s) => s.toLowerCase().includes(t))));
  }, [rows, text, cat]);

  const input = "rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Filter, e.g. alley, rat, water…"
          className={`${input} w-64`} aria-label="Filter request types" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} className={input} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <span className="text-sm text-zinc-500">{shown.length} of {rows.length} types</span>
      </div>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white dark:bg-zinc-950">
            <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
              <th className="py-1 pr-3">Request type (as the city names it)</th><th className="pr-3">Category</th>
              <th className="pr-3">Department</th><th className="pr-3">Grouped as</th>
              <th className="text-right">Requests, all years</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.type} className="border-b border-zinc-100 align-top dark:border-zinc-900">
                <td className="py-1 pr-3">
                  {r.type}
                  {r.note && <div className="text-xs text-zinc-500">{r.note}</div>}
                </td>
                <td className="pr-3">{label.get(r.category) ?? r.category}</td>
                <td className="pr-3">{r.department}</td>
                <td className="pr-3">{r.group !== r.type ? r.group : <span className="text-zinc-400">—</span>}</td>
                <td className="text-right tabular-nums">{r.n.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
