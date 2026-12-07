"use client";
// Click-to-sort tables. Pages render the rows (cells, links, colours) as usual and give each
// row its raw sort values; this only reorders them:
//   <SortTable initial={{ id: "n", dir: "desc" }}>
//     <thead><tr><SortTh id="type" text>Type</SortTh><SortTh id="n">Requests</SortTh></tr></thead>
//     <SortBody rows={[{ key: "a", sort: { type: "a", n: 5 }, row: <tr>…</tr> }]} />
//   </SortTable>
// Until a heading is clicked, rows stay in the order given. Rows without a value (null) go last
// in both directions. To go back to the starting order when a filter changes, change `key`.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

type Dir = "asc" | "desc";
type Sort = { id: string; dir: Dir };
export type SortValue = string | number | null;
export type SortRow = {
  key: string | number;
  sort: Record<string, SortValue>;
  row: ReactNode; // the <tr>
  unranked?: boolean; // no <RowNumber /> in the starting order
};

const SortContext = createContext<{ shown: Sort | null; clicked: Sort | null; click: (id: string, first: Dir) => void } | null>(null);
const NumberContext = createContext<number | null>(null);
const collator = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" });

function useSort() {
  const c = useContext(SortContext);
  if (!c) throw new Error("SortTh / SortBody must be inside SortTable");
  return c;
}

/** `initial` = the column and direction the rows are already sorted by (shown as the arrow). */
export function SortTable({ initial = null, className = "w-full text-sm", children }:
  { initial?: Sort | null; className?: string; children: ReactNode }) {
  const [clicked, setClicked] = useState<Sort | null>(null);
  const shown = clicked ?? initial;
  const click = (id: string, first: Dir) =>
    setClicked({ id, dir: shown?.id !== id ? first : shown.dir === "asc" ? "desc" : "asc" });
  return <SortContext value={{ shown, clicked, click }}><table className={className}>{children}</table></SortContext>;
}

/** Sortable heading. Numbers sort high → low first; `text` columns are left-aligned and sort A → Z first. */
export function SortTh({ id, text, first = text ? "asc" : "desc", title, className = "", rowSpan, children }:
  { id: string; text?: boolean; first?: Dir; title?: string; className?: string; rowSpan?: number; children: ReactNode }) {
  const { shown, click } = useSort();
  const dir = shown?.id === id ? shown.dir : null;
  const arrow = (
    <span aria-hidden className={`inline-block w-3 text-center text-[0.65em] ${dir ? "" : "opacity-0 group-hover:opacity-50"}`}>
      {(dir ?? first) === "asc" ? "▲" : "▼"}
    </span>
  );
  return (
    <th rowSpan={rowSpan} title={title} className={className}
      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
      <button type="button" onClick={() => click(id, first)}
        className={`group cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 ${text ? "text-left" : "text-right"} ${dir ? "text-zinc-900 dark:text-zinc-100" : ""}`}>
        {!text && arrow}
        <span className={title ? "underline decoration-dotted" : ""}>{children}</span>
        {text && arrow}
      </button>
    </th>
  );
}

export function SortBody({ rows }: { rows: SortRow[] }) {
  const { clicked } = useSort();
  const sorted = useMemo(() => {
    if (!clicked) return rows;
    const { id, dir } = clicked;
    const compare = (a: string | number, b: string | number) =>
      typeof a === "string" || typeof b === "string" ? collator.compare(String(a), String(b)) : a < b ? -1 : a > b ? 1 : 0;
    return [...rows].sort((x, y) => {
      const a = x.sort[id] ?? null, b = y.sort[id] ?? null;
      if (a === null || b === null) return Number(a === null) - Number(b === null);
      return dir === "asc" ? compare(a, b) : compare(b, a);
    });
  }, [rows, clicked]);
  return (
    <tbody>
      {sorted.map((r, i) => {
        const ranked = clicked ? (r.sort[clicked.id] ?? null) !== null : !r.unranked;
        return <NumberContext key={r.key} value={ranked ? i + 1 : null}>{r.row}</NumberContext>;
      })}
    </tbody>
  );
}

/** The row's position in the current order (blank for rows without a value). */
export function RowNumber() {
  return <>{useContext(NumberContext)}</>;
}
