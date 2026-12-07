// /neighborhoods: citywide map of the 279 neighborhoods + ranking table.
// URL: ?category=…&type=<type group>&metric=<id from METRICS in lib/choropleth.ts>&year=…
import Link from "next/link";
import { Suspense } from "react";
import NeighborhoodRankings from "@/components/NeighborhoodRankings";
import NsaChoropleth, { type Shade } from "@/components/NsaChoropleth";
import { RowNumber, SortBody, SortTable, SortTh } from "@/components/SortTable";
import TypeRankings from "@/components/TypeRankings";
import TypeSelect from "@/components/TypeSelect";
import { Card, CategoryFilter, Change, GAP_NOTE, MIN_PREV, NewBadge, Pills, href } from "@/components/ui";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { fmtLq, fmtRate, metricsFor, parseMetric, shade } from "@/lib/choropleth";
import { fmtChange, fmtDate, fmtHours, fmtInt } from "@/lib/format";
import {
  MIN_POPULATION, MIN_SPEED_TIMED, MIN_SPEED_TIMED_TYPE, getAsOf, getNsaMedians, getNsaRanking, getNsaYearSummary,
  getTypeGroupOptions, type NsaRow, type NsaYearRow,
} from "@/lib/neighborhood-data";
import { CITY, YEAR_CHOICES, getTypeStats, getYears, pickYear } from "@/lib/type-ranking-data";

export const metadata = { title: "Neighborhoods · Baltimore 311" };

type SP = Promise<Record<string, string | string[] | undefined>>;

// "Share vs. city" needs enough requests in the neighborhood to be meaningful.
const MIN_TOTAL_LQ = 30;
// Citywide type rankings: same threshold as the Overview.
const MIN_TIMED_CITY = 100;

export default function NeighborhoodsPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="w-full space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Neighborhoods searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Neighborhoods({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const options = await getTypeGroupOptions(cat);
  // Only accept a type that exists in this category (e.g. after switching category).
  const type = options.some((o) => o.group === first(sp.type)) ? first(sp.type)! : null;
  const metric = parseMetric(sp.metric, type !== null);
  const [rows, asOf, years] = await Promise.all([getNsaRanking(cat, type), getAsOf(), getYears()]);
  const year = asOf.slice(0, 4);
  const rankYear = pickYear(sp.year, years, Number(year));
  const yearParam = first(sp.year) ? String(rankYear) : undefined; // keep ?year= only if chosen
  const [yearSummary, cityTypes, nowSummary, speedSummary, medians] = await Promise.all([
    getNsaYearSummary(cat, rankYear), getTypeStats(CITY, cat, rankYear),
    // Map: open/closed counts for this year so far, close speed for the picked year (both for the chosen type).
    getNsaYearSummary(cat, Number(year), type), getNsaYearSummary(cat, rankYear, type),
    // Only when mapped: for a few type groups this reads the requests themselves.
    metric === "median" && type ? getNsaMedians(cat, rankYear, type) : [],
  ]);
  const nowBy = new Map<number, NsaYearRow>(nowSummary.map((r) => [r.nsaId, r]));
  const speedBy = new Map<number, NsaYearRow>(speedSummary.map((r) => [r.nsaId, r]));
  const medianBy = new Map(medians.map((r) => [r.nsaId, r]));
  const cityMedian = medianBy.get(CITY)?.medianHrs ?? null;
  const minSpeedTimed = type ? MIN_SPEED_TIMED_TYPE : MIN_SPEED_TIMED;
  const what = type ?? info.noun; // what's being counted, for labels

  // Citywide totals over all neighborhoods, for the share-vs-city ratio and the per-capita rate.
  const cityYtd = rows.reduce((s, r) => s + r.ytd, 0);
  const cityTotal = rows.reduce((s, r) => s + r.total, 0);
  const hasRate = (pop: number | null) => pop !== null && pop >= MIN_POPULATION;
  const rated = rows.filter((r) => hasRate(r.population));
  const cityRate = (rated.reduce((s, r) => s + r.ytd, 0) / rated.reduce((s, r) => s + r.population!, 0)) * 1000;

  const rate = (r: NsaRow) => (hasRate(r.population) ? (r.ytd / r.population!) * 1000 : null);
  const change = (r: NsaRow) => (r.prevYtd >= MIN_PREV ? r.ytd / r.prevYtd - 1 : null);
  const lq = (r: NsaRow) =>
    type && r.total >= MIN_TOTAL_LQ && cityYtd > 0 ? (r.ytd / r.total) / (cityYtd / cityTotal) : null;
  const open = (r: NsaRow) => { const x = nowBy.get(r.nsaId); return x ? x.n - x.closed : 0; };
  const closed = (r: NsaRow) => nowBy.get(r.nsaId)?.closed ?? 0;
  // Close time vs. city (ratio − 1); needs enough closed requests to compare.
  const speed = (r: NsaRow) => {
    const x = speedBy.get(r.nsaId);
    return x && x.speedRatio !== null && x.speedTimed >= minSpeedTimed ? x.speedRatio - 1 : null;
  };
  // Median close time in hours (only loaded for the "median" measure).
  const median = (r: NsaRow) => {
    const x = medianBy.get(r.nsaId);
    return x && x.timed >= MIN_SPEED_TIMED_TYPE ? x.medianHrs : null;
  };
  const value = (r: NsaRow) =>
    metric === "rate" ? rate(r) : metric === "count" ? r.ytd : metric === "lq" ? lq(r)
      : metric === "speed" ? speed(r) : metric === "open" ? open(r) : metric === "closed" ? closed(r)
      : metric === "population" ? r.population : metric === "median" ? median(r) : change(r);

  const fmtValue = metric === "rate" ? fmtRate : fmtInt;
  const { colors, legend } = shade(new Map(rows.map((r) => [r.nsaId, value(r)])), metric, fmtValue);
  const shades: Record<number, Shade> = {};
  for (const r of rows) {
    const c = colors.get(r.nsaId);
    if (!c) continue;
    const parts = [`${r.population === null ? "population unknown" : `${fmtInt(r.population)} residents`}`,
      `${fmtInt(r.ytd)} ${what}`];
    const rt = rate(r);
    if (rt !== null) parts.push(`${fmtRate(rt)} per 1,000 residents`);
    const l = lq(r);
    if (l !== null) parts.push(`${fmtLq(l)} the citywide share`);
    const ch = change(r);
    if (ch !== null) parts.push(`${fmtChange(ch)} vs. last year`);
    parts.push(`${fmtInt(open(r))} open, ${fmtInt(closed(r))} closed`);
    const sp = speed(r);
    if (sp !== null) parts.push(`${rankYear} close time ${fmtChange(sp)} vs. city`);
    const md = median(r);
    if (md !== null) {
      parts.push(`${rankYear} median close time ${fmtHours(md)}` +
        (cityMedian === null ? "" : ` (citywide ${fmtHours(cityMedian)})`));
    }
    shades[r.nsaId] = { color: c, label: parts.join(" · ") };
  }

  // Table: sorted by the chosen metric, neighborhoods without a value last.
  const sorted = [...rows].sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity));
  const detailSuffix = href("", { category: cat });
  const metrics = metricsFor(type !== null);
  const metricTitle = metrics.find(([m]) => m === metric)![1];
  const self = (extra: Record<string, string | undefined>) =>
    href("/neighborhoods", { category: cat, type: type ?? undefined, metric, year: yearParam, ...extra });

  const notes: Record<typeof metric, string> = {
    rate: `Neighborhoods with under ${MIN_POPULATION} residents (parks, industrial areas) are not shaded.`,
    count: "Raw counts: bigger neighborhoods naturally have more requests.",
    lq: `How much more (red) or less (blue) common ${type} is among a neighborhood's ${info.noun} than citywide: ` +
      `2× = twice the citywide share. Neighborhoods with under ${MIN_TOTAL_LQ} ${info.noun} are not shaded.`,
    change: `${GAP_NOTE} Neighborhoods with under ${MIN_PREV} last year are not shaded.`,
    speed: `Median close time of each request type here vs. the same type citywide, combined over the ` +
      `neighborhood's types: green = faster, red = slower (e.g. +30% = takes 30% longer). Requests created in ` +
      `${rankYear}; neighborhoods with under ${minSpeedTimed} closed ${type ? "requests of this type" : "requests"} are not shaded.`,
    median: `Half of the closed requests took less time than this, half took longer (darker = longer). ` +
      (cityMedian === null ? "" : `Citywide median: ${fmtHours(cityMedian)}. `) +
      `Requests created in ${rankYear}; neighborhoods with under ${MIN_SPEED_TIMED_TYPE} closed requests of this type are not shaded.`,
    open: `${type ?? info.label} created this year that are still open (as of the last daily update). ` +
      "Raw counts: bigger neighborhoods naturally have more.",
    closed: `${type ?? info.label} created this year that have been closed. Raw counts: bigger neighborhoods naturally have more.`,
    population: "Residents per neighborhood, from the city's neighborhood (NSA) demographics. " +
      "Parks, cemeteries and industrial areas have few or none.",
  };
  const usesRankYear = metric === "speed" || metric === "median";
  const mapPeriod = usesRankYear ? String(rankYear) : `${year} so far`;
  const mapTitle = metric === "population" ? "Residents per neighborhood" : `${metricTitle}: ${what}, ${mapPeriod}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Neighborhoods</h1>
          <p className="text-sm text-zinc-500">
            {type ?? info.label}, Jan 1 – {fmtDate(asOf)} · citywide {fmtRate(cityRate)} per 1,000 residents
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => href("/neighborhoods", { category: c, metric, year: yearParam })} />
      </div>

      <Card title={mapTitle} note={`${notes[metric]} Click a neighborhood for details.`}>
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          <TypeSelect options={options.map((o) => ({ group: o.group, n: o.ytd }))} current={type} allLabel={`All ${info.noun}`} path="/neighborhoods"
            baseParams={{ ...(cat === "complaint" ? {} : { category: cat }), metric, ...(yearParam ? { year: yearParam } : {}) }} />
          <Pills label="Map measure" options={metrics} current={metric} link={(m) => self({ metric: m })} />
          {usesRankYear && (
            <Pills label="Year" current={String(rankYear)} link={(y) => self({ year: y })}
              options={years.slice(0, YEAR_CHOICES).map((y) => [String(y), String(y) === year ? `${y} so far` : String(y)] as const)} />
          )}
        </div>
        <NsaChoropleth shades={shades} legend={legend} legendTitle={metricTitle} linkSuffix={detailSuffix} />
      </Card>

      <Card title="All neighborhoods" note={`Starts in order of the map measure (${metricTitle}). Click a column heading to sort by it.`}>
        <div className="max-h-[32rem] overflow-y-auto">
          <SortTable key={`${metric}-${type}`} initial={{ id: metric, dir: "desc" }}>
            <thead className="sticky top-0 bg-white dark:bg-zinc-950">
              <tr className="border-b border-zinc-200 text-left text-zinc-500 dark:border-zinc-800">
                <th className="py-1 pr-3">#</th><SortTh id="name" text className="pr-3">Neighborhood</SortTh>
                <SortTh id="population" className="pr-3 text-right">Residents</SortTh><SortTh id="count" className="pr-3 text-right">{year}</SortTh>
                <SortTh id="rate" className="pr-3 text-right">Per 1,000</SortTh>
                {type && <SortTh id="lq" className="pr-3 text-right">Share vs. city</SortTh>}
                <SortTh id="change" className="pr-3 text-right">vs. last year</SortTh>
                <SortTh id="open" className="pr-3 text-right">Open</SortTh>
                <SortTh id="speed" className="pr-3 text-right" title={`Close time vs. city, requests created in ${rankYear}`}>Close time vs. city ({rankYear})</SortTh>
                {metric === "median" && (
                  <SortTh id="median" className="pr-3 text-right" title={cityMedian === null ? undefined : `Citywide: ${fmtHours(cityMedian)}`}>
                    Median close time ({rankYear})
                  </SortTh>
                )}
                {!type && <SortTh id="top" text>Most common type</SortTh>}
              </tr>
            </thead>
            <SortBody rows={sorted.map((r) => {
              const rt = rate(r), l = lq(r), sp = speed(r), md = median(r);
              return {
                key: r.nsaId, unranked: value(r) === null,
                // Same ids as the map measures, so the arrow starts on the mapped one.
                sort: {
                  name: r.name, population: r.population, count: r.ytd, rate: rt, lq: l, change: change(r),
                  open: open(r), speed: sp, median: md, top: r.topGroup ?? null,
                },
                row: (
                  <tr className="border-b border-zinc-100 dark:border-zinc-900">
                    <td className="py-1 pr-3 text-zinc-400 tabular-nums"><RowNumber /></td>
                    <td className="pr-3">
                      <Link className="text-blue-700 hover:underline dark:text-blue-400"
                        href={`/neighborhoods/${r.nsaId}${detailSuffix}`}>{r.name}</Link>
                    </td>
                    <td className="pr-3 text-right tabular-nums">{r.population === null ? "—" : fmtInt(r.population)}</td>
                    <td className="pr-3 text-right tabular-nums">{fmtInt(r.ytd)}</td>
                    <td className="pr-3 text-right tabular-nums">{rt === null ? "—" : fmtRate(rt)}</td>
                    {type && <td className="pr-3 text-right tabular-nums">{l === null ? "—" : fmtLq(l)}</td>}
                    <td className="pr-3 text-right tabular-nums">
                      {r.prevYtd < MIN_PREV ? (r.ytd ? <NewBadge prev={r.prevYtd} /> : "—") : <Change x={r.ytd / r.prevYtd - 1} />}
                    </td>
                    <td className="pr-3 text-right tabular-nums">{fmtInt(open(r))}</td>
                    <td className="pr-3 text-right tabular-nums">{sp === null ? "—" : <Change x={sp} />}</td>
                    {metric === "median" && <td className="pr-3 text-right tabular-nums">{md === null ? "—" : fmtHours(md)}</td>}
                    {!type && <td className="text-zinc-500">{r.topGroup ?? "—"}</td>}
                  </tr>
                ),
              };
            })} />
          </SortTable>
        </div>
      </Card>

      <NeighborhoodRankings rows={yearSummary} year={rankYear} years={years.slice(0, YEAR_CHOICES)}
        currentYear={Number(year)} noun={info.noun} detailSuffix={detailSuffix}
        yearLink={(y) => self({ year: String(y) })} />

      <TypeRankings stats={cityTypes} year={rankYear} years={years.slice(0, YEAR_CHOICES)}
        currentYear={Number(year)} minTimed={MIN_TIMED_CITY} where="citywide"
        title={`Baltimore City overall: request types compared, ${rankYear}`}
        yearLink={(y) => self({ year: String(y) })} />
    </>
  );
}
