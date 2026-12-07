"use client";
// Every request type, in one expandable section per category. Filtering opens the
// sections that have matches and hides the rest.
import { useMemo, useState } from "react";
import { SortBody, SortTable, SortTh } from "@/components/SortTable";
import type { TypeRow } from "@/lib/about-data";

type Props = { rows: TypeRow[]; categories: { id: string; label: string; about: string }[] };

const fmt = (n: number) => n.toLocaleString("en-US");

export default function TypeCatalog({ rows, categories }: Props) {
  const [text, setText] = useState("");
  // Sections the user switched from their default (closed normally, open while filtering).
  const [toggled, setToggled] = useState<string[]>([]);
  const t = text.trim().toLowerCase();
  const filtering = t !== "";

  const sections = useMemo(() => categories.map((c) => {
    const all = rows.filter((r) => r.category === c.id);
    const shown = t
      ? all.filter((r) => [r.type, r.department, r.group, r.note ?? ""].some((s) => s.toLowerCase().includes(t)))
      : all;
    return { ...c, total: all.length, shown, requests: all.reduce((s, r) => s + r.n, 0) };
  }), [rows, categories, t]);
  const visible = sections.filter((s) => s.shown.length > 0);
  const matches = visible.reduce((s, c) => s + c.shown.length, 0);

  const filter = (v: string) => {
    if ((v.trim() !== "") !== filtering) setToggled([]); // back to the defaults
    setText(v);
  };
  const toggle = (id: string) =>
    setToggled((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input value={text} onChange={(e) => filter(e.target.value)} placeholder="Filter, e.g. alley, rat, water…"
          className="w-64 rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          aria-label="Filter request types" />
        <span className="text-sm text-zinc-500" aria-live="polite">
          {!filtering ? "Click a category to see its request types"
            : matches === 0 ? "No request types match" : `${matches} of ${rows.length} types`}
        </span>
      </div>
      <div className="space-y-2">
        {visible.map((c) => {
          const open = filtering !== toggled.includes(c.id);
          return (
            <div key={c.id} className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
              <button type="button" onClick={() => toggle(c.id)} aria-expanded={open} aria-controls={`types-${c.id}`}
                className="flex w-full items-start gap-3 rounded-lg px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900">
                <span aria-hidden className={`text-zinc-400 transition-transform ${open ? "rotate-90" : ""}`}>▸</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{c.label}</span>
                  <span className="block text-sm text-zinc-500">{c.about}</span>
                </span>
                <span className="text-right text-sm text-zinc-500 tabular-nums">
                  <span className="block">{filtering ? `${c.shown.length} of ${c.total}` : c.total} types</span>
                  <span className="block">{fmt(c.requests)} requests</span>
                </span>
              </button>
              <div id={`types-${c.id}`} hidden={!open} className="max-h-[32rem] overflow-auto px-4 pb-3">
                {open && <TypeTable rows={c.shown} />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TypeTable({ rows }: { rows: TypeRow[] }) {
  return (
    <SortTable initial={{ id: "n", dir: "desc" }}>
      <thead className="sticky top-0 bg-white dark:bg-zinc-950">
        <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
          <SortTh id="type" text className="py-1 pr-3">Request type (as the city names it)</SortTh>
          <SortTh id="dept" text className="pr-3">Department</SortTh><SortTh id="group" text className="pr-3">Grouped as</SortTh>
          <SortTh id="n" className="text-right">Requests, all years</SortTh>
        </tr>
      </thead>
      <SortBody rows={rows.map((r) => ({
        key: r.type, sort: { type: r.type, dept: r.department, group: r.group !== r.type ? r.group : null, n: r.n },
        row: (
          <tr className="border-b border-zinc-100 align-top dark:border-zinc-900">
            <td className="py-1 pr-3">
              {r.type}
              {r.note && <div className="text-xs text-zinc-500">{r.note}</div>}
            </td>
            <td className="py-1 pr-3">{r.department}</td>
            <td className="py-1 pr-3">{r.group !== r.type ? r.group : <span className="text-zinc-400">—</span>}</td>
            <td className="py-1 text-right tabular-nums">{fmt(r.n)}</td>
          </tr>
        ),
      }))} />
    </SortTable>
  );
}
