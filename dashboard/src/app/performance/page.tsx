// Performance page ("/performance"): how fast the city closes requests, whether
// the backlog is growing, and how departments and request types compare.
// URL values: ?category= (default complaints), ?year= (default last full year),
// ?dept= (one department, default all), ?sort= (type table order).
import Link from "next/link";
import { Suspense } from "react";
import BacklogChart from "@/components/BacklogChart";
import FlowChart from "@/components/FlowChart";
import TypeSelect from "@/components/TypeSelect";
import YearBucketsChart from "@/components/YearBucketsChart";
import { Card, CategoryFilter, Change, Pills, Tile, href } from "@/components/ui";
import { estimateMedian, within } from "@/lib/buckets";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { fmtDate, fmtHours, fmtInt, fmtPct } from "@/lib/format";
import { getAsOf } from "@/lib/neighborhood-data";
import {
  AGE_BANDS, ageBand, getDeptYearRows, getMonthlyFlow, getOpenByMonth, getYearRows, type YearRow,
} from "@/lib/performance-data";
import { CITY, YEAR_CHOICES, getTypeStats, getYears, pickYear, type TypeStat } from "@/lib/type-ranking-data";

// A request type needs this many timed closures in the year for its median to be shown/ranked.
const MIN_TIMED = 20;

const SORTS = [["n", "Most requests"], ["slow", "Slowest median"], ["fast", "Fastest median"]] as const;
type Sort = (typeof SORTS)[number][0];

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function PerformancePage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Performance searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** "≈ 3.2 days", "> 3 months", "—". */
function fmtMedian(h: number | null): string {
  if (h === null) return "—";
  if (h === Infinity) return "> 3 months";
  return `≈ ${fmtHours(h)}`;
}

/** Change in a share, in percentage points: "+3.1 pts". */
function fmtPts(d: number): string {
  return `${d >= 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)} pts`;
}

const share = (part: number, whole: number) => (whole ? part / whole : null);

async function Performance({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const [asOf, years] = await Promise.all([getAsOf(), getYears()]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  const sortRaw = one(sp.sort);
  const sort: Sort = SORTS.some(([s]) => s === sortRaw) ? (sortRaw as Sort) : "n";

  const [deptRows, openRows, typeStats, prevTypeStats] = await Promise.all([
    getDeptYearRows(cat, year), getOpenByMonth(cat), getTypeStats(CITY, cat, year), getTypeStats(CITY, cat, year - 1),
  ]);
  // Only accept a department that exists for this category (anything else → all).
  const deptNames = [...new Set([...deptRows.map((d) => d.department), ...openRows.map((o) => o.department)])].sort();
  const dept = deptNames.includes(one(sp.dept)) ? one(sp.dept) : "";
  const [yearRows, flow] = await Promise.all([getYearRows(cat, dept), getMonthlyFlow(cat, dept)]);

  // Links keep the other choices; defaults are left out of the URL.
  const link = (over: Record<string, string | number | undefined>) =>
    href("/performance", {
      category: cat, year: sp.year ? year : undefined, dept: dept || undefined,
      sort: sort === "n" ? undefined : sort, ...over,
    });

  // --- Tiles: chosen year vs the year before --------------------------------
  const empty: YearRow = { year, n: 0, closed: 0, timed: 0, b: new Array(8).fill(0) };
  const cur = yearRows.find((r) => r.year === year) ?? empty;
  const prev = yearRows.find((r) => r.year === year - 1) ?? { ...empty, year: year - 1 };
  const curDay = share(within(cur.b, 24), cur.timed), prevDay = share(within(prev.b, 24), prev.timed);
  const curWeek = share(within(cur.b, 168), cur.timed), prevWeek = share(within(prev.b, 168), prev.timed);
  const ptsSub = (c: number | null, p: number | null) =>
    c !== null && p !== null ? `${fmtPts(c - p)} vs. ${year - 1} (${fmtPct(p)})` : undefined;
  const partial = year === currentYear;

  // --- Backlog: open requests by department x age band ----------------------
  const openByDept = new Map<string, number[]>();
  for (const o of openRows) {
    if (dept && o.department !== dept) continue;
    const row = openByDept.get(o.department) ?? new Array<number>(AGE_BANDS.length).fill(0);
    row[ageBand(o.month, asOf)] += o.open;
    openByDept.set(o.department, row);
  }
  const backlog = [...openByDept.entries()]
    .map(([d, c]) => ({ d, c, total: c.reduce((s, x) => s + x, 0) }))
    .sort((a, b) => b.total - a.total);
  const openTotal = backlog.reduce((s, x) => s + x.total, 0);
  const openOld = backlog.reduce((s, x) => s + x.c[3] + x.c[4], 0); // 1+ years
  const openAll = new Map<string, number>(); // per department, ignoring the department filter
  for (const o of openRows) openAll.set(o.department, (openAll.get(o.department) ?? 0) + o.open);

  // --- Department table -------------------------------------------------------
  const depts = deptRows.filter((d) => d.year === year && d.n > 0).sort((a, b) => b.n - a.n).map((d) => {
    const p = deptRows.find((x) => x.department === d.department && x.year === year - 1);
    const m = estimateMedian(d.b), pm = p ? estimateMedian(p.b) : null;
    const medChange = m !== null && pm !== null && isFinite(m) && isFinite(pm) ? (m + 1) / (pm + 1) - 1 : null;
    return { ...d, m, medChange, open: openAll.get(d.department) ?? 0 };
  });

  // --- Type table -------------------------------------------------------------
  const prevMedian = new Map(prevTypeStats.map((t) => [t.type, t]));
  const ranked = (t: TypeStat) => t.nTimed >= MIN_TIMED && t.medianHrs !== null;
  const types = typeStats.filter((t) => !dept || t.department === dept);
  if (sort !== "n") {
    const dir = sort === "slow" ? -1 : 1;
    types.sort((a, b) => Number(ranked(b)) - Number(ranked(a)) || dir * ((a.medianHrs ?? 0) - (b.medianHrs ?? 0)));
  }

  const th = "pr-3 text-right";
  const tipTh = `${th} cursor-help underline decoration-dotted`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Service performance</h1>
          <p className="text-sm text-zinc-500">
            How quickly {info.noun} are closed · data as of {fmtDate(asOf)} · updated daily
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => link({ category: c, dept: undefined })} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500">Year created</span>
          <Pills label="Year" current={String(year)} link={(y) => link({ year: y })}
            options={years.slice(0, YEAR_CHOICES).map((y) => [String(y), y === currentYear ? `${y} so far` : String(y)] as const)} />
        </div>
        <TypeSelect path="/performance" param="dept" label="Department" current={dept || null}
          allLabel="All departments"
          options={depts.map((d) => ({ group: d.department, n: d.n }))}
          baseParams={Object.fromEntries(Object.entries({
            category: cat === "complaint" ? "" : cat, year: sp.year ? String(year) : "", sort: sort === "n" ? "" : sort,
          }).filter(([, v]) => v))} />
      </div>
      {partial && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {year} is not over: slow requests are still open and not counted yet, so close times look faster than they will end up.
        </p>
      )}

      {/* Tiles */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label={`${year} ${info.noun} closed so far`} value={cur.n ? fmtPct(cur.closed / cur.n) : "—"}
          sub={`${fmtInt(cur.closed)} of ${fmtInt(cur.n)}`} />
        <Tile label="Closed within 1 day" value={curDay === null ? "—" : fmtPct(curDay)} sub={ptsSub(curDay, prevDay)} />
        <Tile label="Closed within 1 week" value={curWeek === null ? "—" : fmtPct(curWeek)} sub={ptsSub(curWeek, prevWeek)} />
        <Tile label="Typical close time (median)" value={fmtMedian(estimateMedian(cur.b))}
          sub={`${year - 1}: ${fmtMedian(estimateMedian(prev.b))} · estimated from time ranges`} />
        <Tile label="Still open today (all years)" value={fmtInt(openTotal)}
          sub={`${fmtInt(openOld)} opened over a year ago`} />
      </section>
      <p className="-mt-3 text-xs text-zinc-500">
        Close-time figures use closed requests with a valid close date, excluding duplicates and transfers
        (closed instantly because another request covers the problem).
      </p>

      <Card title={`How fast ${info.noun} closed, by year created${dept ? ` · ${dept}` : ""}`}
        note="Share of closed requests in each time range. Darker = slower. * = current year, still in progress.">
        <YearBucketsChart rows={yearRows} currentYear={currentYear} />
      </Card>

      <Card title={`Created vs. closed each month${dept ? ` · ${dept}` : ""}`}
        note="Closed = by the month the request was closed, whenever it was opened. Bottom panel: red = more created than closed (backlog grew), green = backlog shrank. Complete months only; drag the slider to see back to 2010.">
        <FlowChart rows={flow} noun={info.noun} />
      </Card>

      <Card title={`Open ${info.noun} by age`}
        note={`${fmtInt(openTotal)} requests are not marked closed. Age = months since the month the request was created. Many requests open for years were likely never updated in the city's system rather than still being worked on.`}>
        {backlog.length === 0 ? <p className="text-sm text-zinc-500">No open requests.</p> : (
          <BacklogChart departments={backlog.map((x) => x.d)} bands={AGE_BANDS.map((b) => b.label)}
            counts={backlog.map((x) => x.c)} />
        )}
      </Card>

      {/* Department table */}
      <Card title={`Departments, ${year}${partial ? " so far" : ""}`}
        note={`Requests created in ${year}. Medians are estimated from close-time ranges. Click a department to filter the page.`}>
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-zinc-950">
              <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                <th className="py-1 pr-3">Department</th>
                <th className={th}>Requests</th>
                <th className={th}>Closed</th>
                <th className={th}>≤ 1 day</th>
                <th className={th}>≤ 1 week</th>
                <th className={th}>≤ 4 weeks</th>
                <th className={tipTh} title="Estimated from the close-time ranges">Median ≈</th>
                <th className={tipTh} title={`Median close time vs. ${year - 1}: red = slower, green = faster`}>vs. {year - 1}</th>
                <th className="text-right">Open now</th>
              </tr>
            </thead>
            <tbody>
              {depts.map((d) => (
                <tr key={d.department}
                  className={`border-b border-zinc-100 dark:border-zinc-900 ${d.department === dept ? "bg-blue-50 dark:bg-blue-950" : ""}`}>
                  <td className="py-1 pr-3">
                    <Link href={link({ dept: d.department === dept ? undefined : d.department })} scroll={false}
                      className="hover:underline">{d.department}</Link>
                  </td>
                  <td className={`${th} tabular-nums`}>{fmtInt(d.n)}</td>
                  <td className={`${th} tabular-nums`}>{fmtPct(d.closed / d.n)}</td>
                  <td className={`${th} tabular-nums`}>{d.timed ? fmtPct(within(d.b, 24) / d.timed) : "—"}</td>
                  <td className={`${th} tabular-nums`}>{d.timed ? fmtPct(within(d.b, 168) / d.timed) : "—"}</td>
                  <td className={`${th} tabular-nums`}>{d.timed ? fmtPct(within(d.b, 672) / d.timed) : "—"}</td>
                  <td className={`${th} whitespace-nowrap tabular-nums`}>{fmtMedian(d.m).replace("≈ ", "")}</td>
                  <td className={`${th} tabular-nums`}>{d.medChange === null ? "—" : <Change x={d.medChange} />}</td>
                  <td className="text-right tabular-nums">{fmtInt(d.open)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Request type table */}
      <Card title={`Close times by request type, ${year}${partial ? " so far" : ""}${dept ? ` · ${dept}` : ""}`}
        note={`Exact medians and 90th percentiles. Types with fewer than ${MIN_TIMED} timed closures show "—" and sort last.`}>
        <div className="mb-3">
          <Pills label="Sort" current={sort} options={SORTS} link={(s) => link({ sort: s === "n" ? undefined : s })} />
        </div>
        {types.length === 0 ? <p className="text-sm text-zinc-500">No requests.</p> : (
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white dark:bg-zinc-950">
                <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                  <th className="py-1 pr-3">Type <span className="font-normal">({types.length})</span></th>
                  <th className={th}>Requests</th>
                  <th className={tipTh} title="Closed with a usable close time (excl. duplicates & transfers)">Timed</th>
                  <th className={th}>Median</th>
                  <th className={tipTh} title="9 in 10 requests were closed within this time">90th pct.</th>
                  <th className={tipTh} title={`Median vs. ${year - 1}: red = slower, green = faster`}>vs. {year - 1}</th>
                </tr>
              </thead>
              <tbody>
                {types.map((t) => {
                  const ok = ranked(t);
                  const p = prevMedian.get(t.type);
                  const pOk = p && p.nTimed >= MIN_TIMED && p.medianHrs !== null;
                  return (
                    <tr key={t.type} className="border-b border-zinc-100 align-top dark:border-zinc-900">
                      <td className="py-1 pr-3">
                        {t.type}
                        {!dept && <div className="text-xs text-zinc-500">{t.department}</div>}
                      </td>
                      <td className={`${th} tabular-nums`}>{fmtInt(t.n)}</td>
                      <td className={`${th} tabular-nums`}>{fmtInt(t.nTimed)}</td>
                      <td className={`${th} whitespace-nowrap tabular-nums`}>{ok ? fmtHours(t.medianHrs!) : "—"}</td>
                      <td className={`${th} whitespace-nowrap tabular-nums`}>{ok && t.p90Hrs !== null ? fmtHours(t.p90Hrs) : "—"}</td>
                      <td className={`${th} tabular-nums`}>
                        {ok && pOk ? <Change x={(t.medianHrs! + 1) / (p.medianHrs! + 1) - 1} /> : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
