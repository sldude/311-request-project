// Three side-by-side tables ranking NEIGHBORHOODS for one year: most requests per
// resident, fastest and slowest to close (type by type, compared with the city).
import Link from "next/link";
import { RowNumber, SortBody, SortTable, SortTh } from "@/components/SortTable";
import { Card, Change, Pills } from "@/components/ui";
import { fmtRate } from "@/lib/choropleth";
import { fmtChange, fmtInt } from "@/lib/format";
import { MIN_SPEED_TIMED, type NsaYearRow } from "@/lib/neighborhood-data";

const MIN_POP = 500; // per-resident rates need enough residents

type Props = {
  rows: NsaYearRow[];
  year: number; years: number[]; currentYear: number;
  yearLink: (y: number) => string;
  noun: string; // "complaints"
  detailSuffix: string; // "?category=…" for links to neighborhood pages
};

export default function NeighborhoodRankings({ rows, year, years, currentYear, yearLink, noun, detailSuffix }: Props) {
  const rated = rows.filter((r) => r.population !== null && r.population >= MIN_POP && r.n > 0)
    .map((r) => ({ ...r, rate: (r.n / r.population!) * 1000 }));
  const cityRate = (rated.reduce((s, r) => s + r.n, 0) / rated.reduce((s, r) => s + r.population!, 0)) * 1000;
  const mostPerResident = [...rated].sort((a, b) => b.rate - a.rate); // all rows; tables scroll

  const timed = rows.filter((r) => r.speedRatio !== null && r.speedTimed >= MIN_SPEED_TIMED)
    .sort((a, b) => a.speedRatio! - b.speedRatio!);
  const fastest = timed;
  const slowest = [...timed].reverse();
  const typical = timed.length ? timed[Math.floor(timed.length / 2)].speedRatio! : null;

  const speedRow = (r: NsaYearRow): RankRow =>
    ({ r, a: r.speedRatio, b: r.speedTimed, cells: [<Change key="c" x={r.speedRatio! - 1} />, fmtInt(r.speedTimed)] });

  const note =
    `${noun[0].toUpperCase()}${noun.slice(1)} created in ${year}${year === currentYear ? " (so far)" : ""}. ` +
    `Per resident: neighborhoods with ${MIN_POP}+ residents; citywide ${fmtRate(cityRate)} per 1,000. ` +
    `Close speed compares each request type's median close time with the same type citywide, then averages ` +
    `over the neighborhood's types (each type's weight capped so one type logged in bulk can't dominate); ` +
    `needs ${MIN_SPEED_TIMED}+ closed requests (${timed.length} neighborhoods qualify). ` +
    (typical !== null ? `The typical neighborhood is ${fmtChange(typical - 1)} vs. citywide medians, because a few ` +
      `neighborhoods log many instantly-closed requests that pull citywide medians down.` : "");

  return (
    <Card title={`Neighborhoods compared, ${year}`} note={note}>
      <div className="mb-3">
        <Pills label="Year" current={String(year)} link={(y) => yearLink(Number(y))}
          options={years.map((y) => [String(y), y === currentYear ? `${y} so far` : String(y)] as const)} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Table title={`Most ${noun} per resident`} heads={["Per 1,000", "vs. city"]} dir="desc" detailSuffix={detailSuffix}
          rows={mostPerResident.map((r) => ({
            r, a: r.rate, b: r.rate / cityRate - 1, cells: [fmtRate(r.rate), <Change key="c" x={r.rate / cityRate - 1} />],
          }))} />
        <Table title="Fastest to close" heads={["vs. city", "Closed"]} dir="asc" detailSuffix={detailSuffix}
          rows={fastest.map(speedRow)} />
        <Table title="Slowest to close" heads={["vs. city", "Closed"]} dir="desc" detailSuffix={detailSuffix}
          rows={slowest.map(speedRow)} />
      </div>
    </Card>
  );
}

// a, b = sort values of the two number columns; cells = how they are shown.
type RankRow = { r: NsaYearRow; a: number | null; b: number | null; cells: [React.ReactNode, React.ReactNode] };

/** Rows come sorted by the first number column, in direction `dir`. */
function Table({ title, heads, rows, dir, detailSuffix }:
  { title: string; heads: [string, string]; rows: RankRow[]; dir: "asc" | "desc"; detailSuffix: string }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{title} <span className="font-normal text-zinc-500">({rows.length})</span></h3>
      {rows.length === 0 ? <p className="text-sm text-zinc-500">Not enough data.</p> : (
        <div className="max-h-[26rem] overflow-y-auto">
        <SortTable initial={{ id: "a", dir }}>
          <thead className="sticky top-0 bg-white dark:bg-zinc-950">
            <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
              <th className="py-1 pr-2">#</th><SortTh id="name" text className="pr-2">Neighborhood</SortTh>
              <SortTh id="a" className="pr-2 text-right">{heads[0]}</SortTh><SortTh id="b" className="text-right">{heads[1]}</SortTh>
            </tr>
          </thead>
          <SortBody rows={rows.map(({ r, a, b, cells }) => ({
            key: r.nsaId, sort: { name: r.name, a, b },
            row: (
              <tr className="border-b border-zinc-100 dark:border-zinc-900">
                <td className="py-1 pr-2 text-zinc-400 tabular-nums"><RowNumber /></td>
                <td className="pr-2">
                  <Link className="text-blue-700 hover:underline dark:text-blue-400" href={`/neighborhoods/${r.nsaId}${detailSuffix}`}>{r.name}</Link>
                </td>
                <td className="whitespace-nowrap pr-2 text-right tabular-nums">{cells[0]}</td>
                <td className="whitespace-nowrap text-right tabular-nums">{cells[1]}</td>
              </tr>
            ),
          }))} />
        </SortTable>
        </div>
      )}
    </div>
  );
}
