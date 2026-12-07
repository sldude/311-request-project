// Overview page ("/"). The category comes from the URL (?category=service), so
// every view of the page is shareable/bookmarkable.
import { Suspense } from "react";
import { SortBody, SortTable, SortTh } from "@/components/SortTable";
import TrendChart from "@/components/TrendChart";
import TypeRankings from "@/components/TypeRankings";
import { Card, CategoryFilter, Change, GAP_NOTE, MIN_PREV, NewBadge, Tile, href } from "@/components/ui";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { fmtChange, fmtDate, fmtInt, fmtPct } from "@/lib/format";
import { getDepartments, getKpis, getMonthlyByDepartment, getTopTypeGroups } from "@/lib/overview-data";
import { CITY, YEAR_CHOICES, getTypeStats, getYears, pickYear } from "@/lib/type-ranking-data";

// Citywide, a type needs this many closed requests in the year to rank as fastest/slowest.
const MIN_TIMED_CITY = 100;

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function OverviewPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Overview({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const [kpis, monthly, groups, depts, years] = await Promise.all([
    getKpis(cat), getMonthlyByDepartment(cat), getTopTypeGroups(cat), getDepartments(cat), getYears(),
  ]);
  const year = kpis.asOf.slice(0, 4);
  const rankYear = pickYear(sp.year, years, Number(year));
  const typeStats = await getTypeStats(CITY, cat, rankYear);
  const change = kpis.prevYtd > 0 ? kpis.ytd / kpis.prevYtd - 1 : null;
  const deptTotal = depts.reduce((s, d) => s + d.ytd, 0);
  const lastMonth = monthly.at(-1)?.month;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Overview</h1>
          <p className="text-sm text-zinc-500">Data as of {fmtDate(kpis.asOf)} · updated daily</p>
        </div>
        <CategoryFilter current={cat} link={(c) => href("/", { category: c, year: sp.year ? rankYear : undefined })} />
      </div>

      {/* KPI tiles */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={`${info.label}, ${year} so far`} value={fmtInt(kpis.ytd)}
          sub={`Jan 1 – ${fmtDate(kpis.asOf)}`} />
        <Tile label="Change vs. same period last year"
          value={change === null ? "—" : fmtChange(change)} warn={GAP_NOTE}
          sub={`${Number(year) - 1}: ${fmtInt(kpis.prevYtd)} (incomplete, see ⚠)`} />
        <Tile label={`Closed so far (${year} requests)`}
          value={kpis.n ? fmtPct(kpis.closed / kpis.n) : "—"}
          sub={`${fmtInt(kpis.closed)} of ${fmtInt(kpis.n)}`} />
        <Tile label="Closed within 7 days"
          value={kpis.timed ? fmtPct(kpis.withinWeek / kpis.timed) : "—"}
          sub="of closed requests (excl. duplicates & transfers)" />
      </section>

      {/* Monthly trend */}
      <Card title={`Monthly ${info.noun} by department`}
        note={`Complete months through ${lastMonth ?? "—"}. Drag the slider to see back to 2010; click legend items to hide them.`}>
        <TrendChart rows={monthly} noun={info.noun} />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Top type groups */}
        <Card title={`Top request types, ${year} so far`} className="lg:col-span-3"
          note={`The ${groups.length} most common. Request types the city renamed over the years are combined into one group.`}>
          <SortTable initial={{ id: "n", dir: "desc" }}>
            <thead>
              <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                <SortTh id="type" text className="py-1 pr-3">Type</SortTh><SortTh id="dept" text className="pr-3">Department</SortTh>
                <SortTh id="n" className="pr-3 text-right">{year}</SortTh><SortTh id="change" className="text-right">vs. last year</SortTh>
              </tr>
            </thead>
            <SortBody rows={groups.map((g) => ({
              key: g.group,
              sort: { type: g.group, dept: g.department, n: g.ytd, change: g.prevYtd < MIN_PREV ? null : g.ytd / g.prevYtd - 1 },
              row: (
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-1 pr-3">
                    {g.group}
                    {g.nTypes > 1 && <span className="ml-1 text-xs text-zinc-400">({g.nTypes} types)</span>}
                  </td>
                  <td className="pr-3 text-zinc-500">{g.department}</td>
                  <td className="pr-3 text-right tabular-nums">{fmtInt(g.ytd)}</td>
                  <td className="text-right tabular-nums">
                    {g.prevYtd < MIN_PREV ? (
                      <NewBadge prev={g.prevYtd} />
                    ) : (
                      <Change x={g.ytd / g.prevYtd - 1} />
                    )}
                  </td>
                </tr>
              ),
            }))} />
          </SortTable>
        </Card>

        {/* Departments */}
        <Card title={`By department, ${year} so far`} className="lg:col-span-2">
          <ul className="space-y-2 text-sm">
            {depts.map((d) => {
              const share = deptTotal ? d.ytd / deptTotal : 0;
              return (
                <li key={d.department}>
                  <div className="flex justify-between gap-2">
                    <span>{d.department}</span>
                    <span className="tabular-nums text-zinc-500">{fmtInt(d.ytd)} · {fmtPct(share)}</span>
                  </div>
                  <div className="mt-0.5 h-2 rounded bg-zinc-100 dark:bg-zinc-800">
                    <div className="h-2 rounded bg-blue-500" style={{ width: `${Math.max(share * 100, 0.5)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <TypeRankings stats={typeStats} year={rankYear} years={years.slice(0, YEAR_CHOICES)}
        currentYear={Number(year)} minTimed={MIN_TIMED_CITY} where="citywide"
        yearLink={(y) => href("/", { category: cat, year: y })} />
    </>
  );
}
