// Three side-by-side tables for one year: most frequent request types, fastest
// and slowest to close (by median). Used on the Overview, the Neighborhoods page
// (citywide) and each neighborhood page (with "vs. city" columns).
import type { ReactNode } from "react";
import { Card, Change, Pills } from "@/components/ui";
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

type Col = [header: string, cell: (s: TypeStat) => ReactNode, tip?: string];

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
    ? (s: TypeStat) => s.cityN > 0
      ? <Change x={(s.n / compare.population!) / (s.cityN / compare.cityPopulation) - 1} /> : "—"
    : null;
  const timeVsCity = (s: TypeStat) => s.cityMedianHrs !== null && s.medianHrs !== null
    ? <Change x={(s.medianHrs + 1) / (s.cityMedianHrs + 1) - 1} /> : "—";

  const freqCols: Col[] = [
    ["Requests", (s) => fmtInt(s.n)],
    ...(compare
      ? [["vs. city", perResident ?? (() => "—"),
        "Requests per resident compared with all neighborhoods (red = more requests here)"] as Col]
      : [["Median close", (s) => (s.medianHrs === null ? "—" : fmtHours(s.medianHrs))] as Col]),
  ];
  const speedCols = (second: Col): Col[] => [
    ["Median", (s) => fmtHours(s.medianHrs!)],
    compare ? ["vs. city", timeVsCity, "Median close time compared with the same type citywide (red = slower here)"] : second,
  ];

  const note =
    `Requests created in ${year}${year === currentYear ? " (so far)" : ""}, ${p.where}. ` +
    `Close time = created → closed; median = half closed faster. Fastest/slowest list types with at least ` +
    `${minTimed} closed requests (${timed.length} qualify); duplicates and transfers are excluded.` +
    (compare ? " \"vs. city\": red = more requests per resident / slower than citywide for the same type, green = fewer / faster." : "") +
    (compare && !perResident ? ` Per-resident comparison needs ${MIN_POP}+ residents.` : "") +
    (year === currentYear ? " This year's slow requests are often still open, so its close times look faster than they will end up." : "");

  return (
    <Card title={p.title ?? `Request types compared, ${year}`} note={note}>
      <div className="mb-3">
        <Pills label="Year" current={String(year)} link={(y) => p.yearLink(Number(y))}
          options={years.map((y) => [String(y), y === currentYear ? `${y} so far` : String(y)] as const)} />
      </div>
      {p.summary}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <RankTable title="Most frequent" rows={frequent} cols={freqCols} />
        <RankTable title="Fastest to close" rows={fastest}
          cols={speedCols(["Closed", (s) => fmtInt(s.nTimed)])} showClosed={!!compare} />
        <RankTable title="Slowest to close" rows={slowest}
          cols={speedCols(["90% within", (s) => (s.p90Hrs === null ? "—" : fmtHours(s.p90Hrs))])} showClosed={!!compare} />
      </div>
    </Card>
  );
}

function RankTable({ title, rows, cols, showClosed }:
  { title: string; rows: TypeStat[]; cols: Col[]; showClosed?: boolean }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{title} <span className="font-normal text-zinc-500">({rows.length})</span></h3>
      {rows.length === 0 ? <p className="text-sm text-zinc-500">Not enough data.</p> : (
        <div className="max-h-[26rem] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white dark:bg-zinc-950">
            <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
              <th className="py-1 pr-2">#</th><th className="pr-2">Type</th>
              {cols.map(([h, , tip]) => (
                <th key={h} title={tip} className={`pr-2 text-right last:pr-0 ${tip ? "cursor-help underline decoration-dotted" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={s.type} className="border-b border-zinc-100 align-top dark:border-zinc-900">
                <td className="py-1 pr-2 text-zinc-400 tabular-nums">{i + 1}</td>
                <td className="pr-2">
                  {s.type}
                  <div className="text-xs text-zinc-500">
                    {s.department}{showClosed ? ` · ${fmtInt(s.nTimed)} closed` : ""}
                  </div>
                </td>
                {cols.map(([h, f]) => (
                  <td key={h} className="whitespace-nowrap pr-2 text-right tabular-nums last:pr-0">{f(s)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
