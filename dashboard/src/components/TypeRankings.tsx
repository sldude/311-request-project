// Three side-by-side tables for one year: most frequent request types, fastest
// and slowest to close (by median). Used on the Overview, the Neighborhoods page
// (citywide) and each neighborhood page (with "vs. city" columns).
import type { ReactNode } from "react";
import { RowNumber, SortBody, SortTable, SortTh } from "@/components/SortTable";
import { Card, Change } from "@/components/ui";
import YearPicker, { olderRateNote } from "@/components/YearPicker";
import { fmtHours, fmtInt } from "@/lib/format";
import type { TypeStat } from "@/lib/type-ranking-data";

// Per-resident comparisons need enough residents to mean anything.
const MIN_POP = 500;

type Props = {
  stats: TypeStat[];
  year: number;
  years: number[]; // offered in the year picker
  currentYear: number; // the year still in progress
  minTimed: number; // types need this many timed closures to rank by speed
  yearLink: (y: number) => string;
  where: string; // "citywide" / "in Hamilton", for the note
  title?: string;
  // Neighborhood pages: compare each type with the same type across all neighborhoods.
  compare?: { population: number | null; cityPopulation: number };
  summary?: ReactNode; // shown above the tables (e.g. comparison tiles)
};

// value = what the column sorts by (null shows "—"); show = how it looks.
type Col = { head: string; value: (s: TypeStat) => number | null; show: (x: number) => ReactNode; tip?: string };
const showChange = (x: number) => <Change x={x} />;

export default function TypeRankings(p: Props) {
  const { stats, year, years, currentYear, minTimed, compare } = p;
  const timed = stats.filter((s) => s.medianHrs !== null && s.nTimed >= minTimed)
    .sort((a, b) => a.medianHrs! - b.medianHrs! || b.nTimed - a.nTimed);
  // Every qualifying row; each table scrolls.
  const fastest = timed;
  const slowest = [...timed].reverse();
  const frequent = stats; // already sorted by count

  // "vs. city" helpers (neighborhood pages only).
  const perResident = compare && compare.population !== null && compare.population >= MIN_POP
    ? (s: TypeStat) => (s.cityN > 0 ? (s.n / compare.population!) / (s.cityN / compare.cityPopulation) - 1 : null)
    : null;
  const timeVsCity = (s: TypeStat) => s.cityMedianHrs !== null && s.medianHrs !== null
    ? (s.medianHrs + 1) / (s.cityMedianHrs + 1) - 1 : null;

  const freqCols: Col[] = [
    { head: "Requests", value: (s) => s.n, show: fmtInt },
    compare
      ? { head: "vs. city", value: perResident ?? (() => null), show: showChange,
        tip: "Requests per resident compared with all neighborhoods (red = more requests here)" }
      : { head: "Median close", value: (s) => s.medianHrs, show: fmtHours },
  ];
  const speedCols = (second: Col): Col[] => [
    { head: "Median", value: (s) => s.medianHrs, show: fmtHours },
    compare ? { head: "vs. city", value: timeVsCity, show: showChange,
      tip: "Median close time compared with the same type citywide (red = slower here)" } : second,
  ];

  const note =
    `Requests created in ${year}${year === currentYear ? " (so far)" : ""}, ${p.where}. ` +
    `Close time = created → closed; median = half closed faster. Fastest/slowest list types with at least ` +
    `${minTimed} closed requests (${timed.length} qualify); duplicates and transfers are excluded.` +
    (compare ? " \"vs. city\": red = more requests per resident / slower than citywide for the same type, green = fewer / faster." : "") +
    (compare && !perResident ? ` Per-resident comparison needs ${MIN_POP}+ residents.` : "") +
    (year === currentYear ? " This year's slow requests are often still open, so its close times look faster than they will end up." : "") +
    (perResident && olderRateNote(year) ? ` ${olderRateNote(year)}` : "");

  return (
    <Card title={p.title ?? `Request types compared, ${year}`} note={note}>
      <div className="mb-3">
        <YearPicker year={year} years={years} currentYear={currentYear} link={p.yearLink} />
      </div>
      {p.summary}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <RankTable title="Most frequent" rows={frequent} cols={freqCols} dir="desc" />
        <RankTable title="Fastest to close" rows={fastest} dir="asc"
          cols={speedCols({ head: "Closed", value: (s) => s.nTimed, show: fmtInt })} showClosed={!!compare} />
        <RankTable title="Slowest to close" rows={slowest} dir="desc"
          cols={speedCols({ head: "90% within", value: (s) => s.p90Hrs, show: fmtHours })} showClosed={!!compare} />
      </div>
    </Card>
  );
}

/** Rows come sorted by the first column, in direction `dir`. */
function RankTable({ title, rows, cols, dir, showClosed }:
  { title: string; rows: TypeStat[]; cols: Col[]; dir: "asc" | "desc"; showClosed?: boolean }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{title} <span className="font-normal text-zinc-500">({rows.length})</span></h3>
      {rows.length === 0 ? <p className="text-sm text-zinc-500">Not enough data.</p> : (
        <div className="max-h-[26rem] overflow-y-auto">
        <SortTable initial={{ id: cols[0].head, dir }}>
          <thead className="sticky top-0 bg-white dark:bg-zinc-950">
            <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
              <th className="py-1 pr-2">#</th><SortTh id="type" text className="pr-2">Type</SortTh>
              {cols.map((c) => (
                <SortTh key={c.head} id={c.head} title={c.tip} className="pr-2 text-right last:pr-0">{c.head}</SortTh>
              ))}
            </tr>
          </thead>
          <SortBody rows={rows.map((s) => ({
            key: s.type,
            sort: { type: s.type, ...Object.fromEntries(cols.map((c) => [c.head, c.value(s)])) },
            row: (
              <tr className="border-b border-zinc-100 align-top dark:border-zinc-900">
                <td className="py-1 pr-2 text-zinc-400 tabular-nums"><RowNumber /></td>
                <td className="pr-2">
                  {s.type}
                  <div className="text-xs text-zinc-500">
                    {s.department}{showClosed ? ` · ${fmtInt(s.nTimed)} closed` : ""}
                  </div>
                </td>
                {cols.map((c) => {
                  const x = c.value(s);
                  return <td key={c.head} className="whitespace-nowrap pr-2 text-right tabular-nums last:pr-0">{x === null ? "—" : c.show(x)}</td>;
                })}
              </tr>
            ),
          }))} />
        </SortTable>
        </div>
      )}
    </div>
  );
}
