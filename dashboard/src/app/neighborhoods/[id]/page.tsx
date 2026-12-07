// /neighborhoods/<nsa_id>: one neighborhood in detail.
// URL: ?category=…&type=<type group>&days=30|90|365 (the last two drive the points map)
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import NsaAcs from "@/components/NsaAcs";
import NsaDemographics from "@/components/NsaDemographics";
import NsaSvi from "@/components/NsaSvi";
import PointsMap from "@/components/PointsMap";
import { SortBody, SortTable, SortTh } from "@/components/SortTable";
import TrendChart from "@/components/TrendChart";
import TypeRankings from "@/components/TypeRankings";
import TypeSelect from "@/components/TypeSelect";
import WeekdayHourChart from "@/components/WeekdayHourChart";
import { Card, CategoryFilter, Change, GAP_NOTE, MIN_PREV, NewBadge, Pills, Tile, href } from "@/components/ui";
import { getNsaAcs } from "@/lib/acs-data";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { fmtRate } from "@/lib/choropleth";
import { fmtChange, fmtDate, fmtInt, fmtPct } from "@/lib/format";
import {
  MIN_POPULATION, MIN_SPEED_TIMED, POINT_LIMIT, getAsOf, getNsaInfo, getNsaMonthly, getNsaPoints, getNsaRanking,
  getNsaDemographics, getNsaPeriodCounts, getNsaRepeatAddresses, getNsaTypes, getNsaWeekdayHour, getNsaYearSummary,
} from "@/lib/neighborhood-data";
import { getNsaSvi } from "@/lib/svi-data";
import { YEAR_CHOICES, getTypeStats, getYears, pickYear } from "@/lib/type-ranking-data";

type Params = Promise<{ id: string }>;
type SP = Promise<Record<string, string | string[] | undefined>>;

const PERIODS = [["30", "30 days"], ["90", "90 days"], ["365", "1 year"]] as const;
// A location quotient at least this high (with enough requests) is highlighted.
const LQ_HIGH = 1.5, LQ_MIN_N = 20;
// In one neighborhood, a type needs this many closed requests in the year to rank as fastest/slowest.
const MIN_TIMED_NSA = 10;

export default function NeighborhoodPage({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <div className="w-full space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Neighborhood params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Neighborhood({ params, searchParams }: { params: Params; searchParams: SP }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 32767) notFound();
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const type = first(sp.type) || null;
  let days = Number(first(sp.days)) || 90;
  if (!PERIODS.some(([d]) => Number(d) === days)) days = 90;

  const [nsa, asOf, years] = await Promise.all([getNsaInfo(id), getAsOf(), getYears()]);
  if (!nsa) notFound();
  const year = Number(asOf.slice(0, 4));
  const rankYear = pickYear(sp.year, years, year);
  const yearParam = first(sp.year) ? rankYear : undefined; // keep ?year= only if the user chose one

  const [ranking, monthly, types, heat, repeats, points, typeStats, yearSummary, periodCounts, demographics, acs, svi] = await Promise.all([
    getNsaRanking(cat, null), getNsaMonthly(id, cat, asOf), getNsaTypes(id, cat, 500), getNsaWeekdayHour(id, year),
    getNsaRepeatAddresses(id, year, 50), getNsaPoints(id, cat, type, days, asOf), getTypeStats(id, cat, rankYear),
    getNsaYearSummary(cat, rankYear), getNsaPeriodCounts(id, cat, asOf), getNsaDemographics(id), getNsaAcs(id), getNsaSvi(id),
  ]);

  // Map dropdown: counts (and how many still open) for the selected period, busiest first.
  const mapOptions = periodCounts.filter((c) => c.n[days] > 0 || c.group === type)
    .map((c) => ({ group: c.group, n: c.n[days] ?? 0, open: c.open[days] ?? 0 }))
    .sort((a, b) => b.n - a.n);
  if (type && !mapOptions.some((o) => o.group === type)) mapOptions.unshift({ group: type, n: 0, open: 0 });
  const periodTotal = periodCounts.reduce((s, c) => s + (c.n[days] ?? 0), 0);
  const periodOpen = periodCounts.reduce((s, c) => s + (c.open[days] ?? 0), 0);
  const mapTotal = type ? (mapOptions.find((o) => o.group === type)?.n ?? 0) : periodTotal;

  // "Compared with Baltimore overall" for the chosen year (all neighborhoods combined = the city).
  const ys = yearSummary.find((r) => r.nsaId === id)!;
  const yRated = yearSummary.filter((r) => r.population !== null && r.population >= MIN_POPULATION);
  const yCityRate = (yRated.reduce((s, r) => s + r.n, 0) / yRated.reduce((s, r) => s + r.population!, 0)) * 1000;
  const yMyRate = ys.population !== null && ys.population >= MIN_POPULATION ? (ys.n / ys.population) * 1000 : null;
  const cityTimed = yearSummary.reduce((s, r) => s + r.timed, 0);
  const cityWeek = cityTimed ? yearSummary.reduce((s, r) => s + r.withinWeek, 0) / cityTimed : null;
  const myWeek = ys.timed ? ys.withinWeek / ys.timed : null;
  const speedRanked = yearSummary.filter((r) => r.speedRatio !== null && r.speedTimed >= MIN_SPEED_TIMED)
    .sort((a, b) => a.speedRatio! - b.speedRatio!);
  const speedRank = speedRanked.findIndex((r) => r.nsaId === id) + 1;
  const cityPopulation = yearSummary.reduce((s, r) => s + (r.population ?? 0), 0);

  // Per-capita rate and rank among neighborhoods with enough residents.
  const me = ranking.find((r) => r.nsaId === id)!;
  const rated = ranking.filter((r) => r.population !== null && r.population >= MIN_POPULATION)
    .map((r) => ({ id: r.nsaId, ytd: r.ytd, pop: r.population!, rate: (r.ytd / r.population!) * 1000 }))
    .sort((a, b) => b.rate - a.rate);
  const myRate = rated.find((r) => r.id === id)?.rate ?? null;
  const rank = rated.findIndex((r) => r.id === id) + 1;
  const cityRate = (rated.reduce((s, r) => s + r.ytd, 0) / rated.reduce((s, r) => s + r.pop, 0)) * 1000;
  const change = me.prevYtd >= MIN_PREV ? me.ytd / me.prevYtd - 1 : null;

  const here = (extra: Record<string, string | number | undefined>) =>
    href(`/neighborhoods/${id}`, { category: cat, type: type ?? undefined, days, year: yearParam, ...extra });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={href("/neighborhoods", { category: cat })} className="text-sm text-blue-700 hover:underline dark:text-blue-400">
            ← All neighborhoods
          </Link>
          <h1 className="flex flex-wrap items-baseline gap-x-3 text-2xl font-semibold">
            {nsa.name}
            <Link href={href("/compare", { ids: id, category: cat })}
              className="text-sm font-normal text-blue-700 hover:underline dark:text-blue-400">Compare with other neighborhoods →</Link>
          </h1>
          <p className="text-sm text-zinc-500">
            {nsa.population === null ? "Population unknown" : `${fmtInt(nsa.population)} residents`}
            {nsa.units ? ` · ${fmtInt(nsa.units)} housing units` : ""}
            {nsa.units && nsa.vacant !== null ? ` · ${fmtPct(nsa.vacant / nsa.units)} vacant` : ""}
            {nsa.occupied && nsa.renters !== null ? ` · ${fmtPct(nsa.renters / nsa.occupied)} renters` : ""}
            {" "}· data as of {fmtDate(asOf)}
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => href(`/neighborhoods/${id}`, { category: c, year: yearParam })} />
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={`${info.label}, ${year} so far`} value={fmtInt(me.ytd)} sub={`Jan 1 – ${fmtDate(asOf)}`} />
        <Tile label="Per 1,000 residents" value={myRate === null ? "—" : fmtRate(myRate)}
          sub={myRate === null ? `Not calculated (under ${MIN_POPULATION} residents)` : `Citywide: ${fmtRate(cityRate)}`} />
        <Tile label="Change vs. same period last year" value={change === null ? "—" : fmtChange(change)}
          warn={GAP_NOTE} sub={`${year - 1}: ${fmtInt(me.prevYtd)}`} />
        <Tile label="Rank by requests per resident" value={rank ? `#${rank}` : "—"}
          sub={rank ? `of ${rated.length} neighborhoods (#1 = most)` : "Not ranked"} />
      </section>

      {/* Where: map of individual requests, next to the type table that drives it. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3"
          title={`Map: ${type ?? `all ${info.noun}`}, last ${PERIODS.find(([d]) => Number(d) === days)![1]}`}
          note={`${fmtInt(points.capped ? mapTotal : points.lon.length)} requests` +
            `${points.capped ? ` (map shows the newest ${fmtInt(POINT_LIMIT)}; pick a type or a shorter period to see all)` : ""}. ` +
            `Red = still open, green = closed. Dropdown counts are for the selected period. ` +
            `Pick a request type here or in the table; click a dot for details.`}>
          <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <TypeSelect path={`/neighborhoods/${id}`} current={type}
              allLabel={`All ${info.noun} (${fmtInt(periodTotal)}, ${fmtInt(periodOpen)} open)`}
              options={mapOptions}
              baseParams={Object.fromEntries(Object.entries({
                category: cat === "complaint" ? undefined : cat, days: String(days), year: yearParam?.toString(),
              }).filter((e): e is [string, string] => e[1] !== undefined))} />
            <Pills label="Period" current={String(days) as (typeof PERIODS)[number][0]}
              options={PERIODS}
              link={(d) => here({ days: d })} />
            {type && (
              <Link href={here({ type: undefined })} scroll={false}
                className="text-sm text-blue-700 hover:underline dark:text-blue-400">× show all {info.noun}</Link>
            )}
          </div>
          <PointsMap nsaId={id} points={points} />
        </Card>

        <Card className="lg:col-span-2" title={`Request types, ${year} so far (${types.length})`}
          note={`Click a type to map it. "vs. city" = the type's share of requests here ÷ its share across all neighborhoods (2.0× = twice as common here); highlighted: ${LQ_HIGH}×+ with ${LQ_MIN_N}+ requests.`}>
          <div className="max-h-[31rem] overflow-y-auto">
            <SortTable initial={{ id: "n", dir: "desc" }}>
              <thead className="sticky top-0 bg-white dark:bg-zinc-950">
                <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                  <SortTh id="type" text className="py-1 pr-3">Type</SortTh><SortTh id="n" className="pr-3 text-right">{year}</SortTh>
                  <SortTh id="change" className="pr-3 text-right">vs. last year</SortTh><SortTh id="lq" className="pr-1 text-right">vs. city</SortTh>
                </tr>
              </thead>
              <SortBody rows={types.map((t) => {
                const high = t.lq !== null && t.lq >= LQ_HIGH && t.ytd >= LQ_MIN_N;
                return {
                  key: t.group,
                  sort: { type: t.group, n: t.ytd, change: t.prevYtd < MIN_PREV ? null : t.ytd / t.prevYtd - 1, lq: t.lq },
                  row: (
                    <tr className={`border-b border-zinc-100 dark:border-zinc-900 ${t.group === type ? "bg-blue-50 dark:bg-blue-950" : ""}`}>
                      <td className="py-1 pr-3">
                        <Link className="text-blue-700 hover:underline dark:text-blue-400" href={here({ type: t.group, days: 365 })}
                          title="Show these requests on the map" scroll={false}>{t.group}</Link>
                      </td>
                      <td className="pr-3 text-right tabular-nums">{fmtInt(t.ytd)}</td>
                      <td className="pr-3 text-right tabular-nums">
                        {t.prevYtd < MIN_PREV ? <NewBadge prev={t.prevYtd} /> : <Change x={t.ytd / t.prevYtd - 1} />}
                      </td>
                      <td className={`pr-1 text-right tabular-nums ${high ? "font-semibold text-amber-700 dark:text-amber-400" : "text-zinc-500"}`}>
                        {t.lq === null ? "—" : `${t.lq.toFixed(1)}×`}
                      </td>
                    </tr>
                  ),
                };
              })} />
            </SortTable>
          </div>
        </Card>
      </div>

      {/* Who lives here: demographics next to Baltimore-wide figures. */}
      {demographics && <NsaDemographics nsa={demographics.nsa} city={demographics.city} />}
      {acs && demographics?.nsa.population !== 0 && <NsaAcs data={acs} />}
      {svi && demographics?.nsa.population !== 0 && <NsaSvi data={svi} />}

      {/* When: monthly trend. */}
      <Card title={`Monthly ${info.noun} by department`}
        note="Drag the slider to see back to 2010; click legend items to hide them.">
        <TrendChart rows={monthly} noun={info.noun} />
      </Card>

      {/* How it compares with the city (own year picker). */}
      <TypeRankings stats={typeStats} year={rankYear} years={years.slice(0, YEAR_CHOICES)}
        currentYear={year} minTimed={MIN_TIMED_NSA} where={`in ${nsa.name}`}
        title={`${nsa.name} compared with Baltimore overall, ${rankYear}`}
        compare={{ population: nsa.population, cityPopulation }}
        yearLink={(y) => here({ year: y })}
        summary={
          <section className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Tile label={`${info.label} per 1,000 residents`} value={yMyRate === null ? "—" : fmtRate(yMyRate)}
              sub={yMyRate === null ? `Not calculated (under ${MIN_POPULATION} residents)`
                : `${fmtChange(yMyRate / yCityRate - 1)} vs. citywide ${fmtRate(yCityRate)}`} />
            <Tile label="Closed within 7 days" value={myWeek === null ? "—" : fmtPct(myWeek)}
              sub={myWeek === null || cityWeek === null ? undefined
                : `${myWeek >= cityWeek ? "+" : "−"}${Math.abs(Math.round((myWeek - cityWeek) * 100))} pts vs. citywide ${fmtPct(cityWeek)}`} />
            <Tile label="Close time vs. city, same request types"
              value={ys.speedRatio === null || ys.speedTimed < MIN_SPEED_TIMED ? "—" : fmtChange(ys.speedRatio - 1)}
              sub={speedRank ? `${ys.speedRatio! < 1 ? "faster" : "slower"} · #${speedRank} fastest of ${speedRanked.length} neighborhoods`
                : `Needs ${MIN_SPEED_TIMED}+ closed requests`} />
          </section>
        } />

      {/* Patterns: time of day and repeat addresses. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title={`When requests come in, ${year}`}
          note="All request types (this summary isn't split by category). Baltimore local time.">
          <WeekdayHourChart rows={heat} />
        </Card>
        <Card title={`Addresses with the most requests, ${year}`}
          note="All request types; 3 or more requests at the same address.">
          {repeats.length === 0 ? <p className="text-sm text-zinc-500">None this year.</p> : (
            <div className="max-h-80 overflow-y-auto">
              <SortTable initial={{ id: "n", dir: "desc" }}>
                <thead className="sticky top-0 bg-white dark:bg-zinc-950">
                  <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                    <SortTh id="address" text className="py-1 pr-3">Address</SortTh><SortTh id="n" className="pr-3 text-right">Requests</SortTh>
                    <SortTh id="types" className="pr-3 text-right">Types</SortTh><SortTh id="top" text>Most common</SortTh>
                  </tr>
                </thead>
                <SortBody rows={repeats.map((r) => ({
                  key: r.address, sort: { address: r.address, n: r.n, types: r.nTypes, top: r.topType },
                  row: (
                    <tr className="border-b border-zinc-100 dark:border-zinc-900">
                      <td className="py-1 pr-3">{r.address.replace(/, Baltimore City.*$/, "")}</td>
                      <td className="pr-3 text-right tabular-nums">{fmtInt(r.n)}</td>
                      <td className="pr-3 text-right tabular-nums">{r.nTypes}</td>
                      <td className="text-zinc-500">{r.topType}</td>
                    </tr>
                  ),
                }))} />
              </SortTable>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
