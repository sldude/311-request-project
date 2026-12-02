// Overview page ("/"). The category comes from the URL (?category=service), so
// every view of the page is shareable/bookmarkable.
import Link from "next/link";
import { Suspense } from "react";
import TrendChart from "@/components/TrendChart";
import { CATEGORIES, categoryInfo, parseCategory, type CategoryId } from "@/lib/categories";
import { fmtChange, fmtDate, fmtInt, fmtPct } from "@/lib/format";
import { getDepartments, getKpis, getMonthlyByDepartment, getTopTypeGroups } from "@/lib/overview-data";

const GAP_NOTE =
  "The city's 2025 source file is missing roughly two-thirds of April–May 2025 requests, " +
  "so changes versus last year are overstated.";

// Below this many requests last year, a % change means little → show "new" instead.
const MIN_PREV = 50;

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
  const cat = parseCategory((await searchParams).category);
  const info = categoryInfo(cat);
  const [kpis, monthly, groups, depts] = await Promise.all([
    getKpis(cat), getMonthlyByDepartment(cat), getTopTypeGroups(cat), getDepartments(cat),
  ]);
  const year = kpis.asOf.slice(0, 4);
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
        <CategoryFilter current={cat} />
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
          note="Request types the city renamed over the years are combined into one group.">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                <th className="py-1 pr-3">Type</th><th className="pr-3">Department</th>
                <th className="pr-3 text-right">{year}</th><th className="text-right">vs. last year</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.group} className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-1 pr-3">
                    {g.group}
                    {g.nTypes > 1 && <span className="ml-1 text-xs text-zinc-400">({g.nTypes} types)</span>}
                  </td>
                  <td className="pr-3 text-zinc-500">{g.department}</td>
                  <td className="pr-3 text-right tabular-nums">{fmtInt(g.ytd)}</td>
                  <td className="text-right tabular-nums">
                    {g.prevYtd < MIN_PREV ? (
                      <span className="rounded bg-sky-100 px-1.5 text-xs text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                        title={`Only ${g.prevYtd} last year: new or renamed type`}>new</span>
                    ) : (
                      <Change x={g.ytd / g.prevYtd - 1} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
    </>
  );
}

function CategoryFilter({ current }: { current: CategoryId }) {
  return (
    <nav className="flex flex-wrap gap-1 text-sm" aria-label="Category">
      {CATEGORIES.map((c) => (
        <Link key={c.id} href={c.id === "complaint" ? "/" : `/?category=${c.id}`} scroll={false}
          className={`rounded-full border px-3 py-1 ${c.id === current
            ? "border-blue-600 bg-blue-600 text-white"
            : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"}`}>
          {c.label}
        </Link>
      ))}
    </nav>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums">{value}</span>
        {warn && <span className="cursor-help text-amber-500" title={warn}>⚠</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

function Card({ title, note, className, children }:
  { title: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 ${className ?? ""}`}>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="mb-3 text-xs text-zinc-500">{note}</p>}
      {children}
    </section>
  );
}

function Change({ x }: { x: number }) {
  const color = x > 0.005 ? "text-red-600 dark:text-red-400" : x < -0.005 ? "text-green-600 dark:text-green-400" : "";
  return <span className={color}>{fmtChange(x)}</span>;
}
