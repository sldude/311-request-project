// Equity page ("/equity"): two linked maps. Left = who lives in each neighborhood,
// right = a 311 outcome. Hovering a neighborhood outlines it on both maps.
// The page shows patterns side by side; it does not compute correlations.
// URL: ?category= ?year= (default last full year) ?type=<type group> ?x=<demographic> ?y=<outcome>
import { Suspense } from "react";
import LinkedMaps, { type MapSide } from "@/components/LinkedMaps";
import TypeSelect from "@/components/TypeSelect";
import { Card, CategoryFilter, Pills, href } from "@/components/ui";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { DEMOGRAPHICS, equityOutcomes, getDemographics, parseDemo, parseEquityOutcome } from "@/lib/equity-data";
import { fmtDate, fmtInt } from "@/lib/format";
import { demographicShades, medianShades, outcomeShades } from "@/lib/map-shades";
import {
  MIN_POPULATION, MIN_SPEED_TIMED_TYPE, getAsOf, getNsaMedians, getNsaYearSummary, getTypeGroupOptions,
} from "@/lib/neighborhood-data";
import { YEAR_CHOICES, getYears, pickYear } from "@/lib/type-ranking-data";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function EquityPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Equity searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Equity({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const demo = parseDemo(sp.x);
  const [asOf, years, options, demoRows] = await Promise.all([
    getAsOf(), getYears(), getTypeGroupOptions(cat), getDemographics(),
  ]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  // Only accept a type that exists in this category (e.g. after switching category).
  const type = options.some((o) => o.group === first(sp.type)) ? first(sp.type)! : null;
  const outcome = parseEquityOutcome(sp.y, type !== null);
  const [rows, medians] = await Promise.all([
    getNsaYearSummary(cat, year, type),
    outcome === "median" && type ? getNsaMedians(cat, year, type) : [],
  ]);
  const partial = year === currentYear;

  const link = (over: Record<string, string | number | undefined>) =>
    href("/equity", {
      category: cat, year: sp.year ? year : undefined, type: type ?? undefined,
      x: demo === "race" ? undefined : demo, y: outcome === "speed" ? undefined : outcome, ...over,
    });

  // Left map
  const demoLabel = DEMOGRAPHICS.find((d) => d.id === demo)!.label;
  const left = demographicShades(demo, demoRows);

  // Right map
  const outcomes = equityOutcomes(type !== null);
  const outcomeLabel = outcomes.find((o) => o.id === outcome)!.label;
  const { shades: rightShades, legend } = outcome === "median"
    ? medianShades(medians, rows) : outcomeShades(outcome, rows, type !== null);

  const leftSide: MapSide = {
    title: "Who lives here",
    controls: <Pills label="Demographic" current={demo} link={(x) => link({ x })}
      options={DEMOGRAPHICS.map((d) => [d.id, d.label] as const)} />,
    shades: left.shades, legend: left.legend, legendTitle: demoLabel,
  };
  const rightSide: MapSide = {
    title: `311 outcome: ${type ?? info.noun}, ${year}${partial ? " so far" : ""}`,
    controls: (
      <div className="space-y-1">
        <Pills label="Outcome" current={outcome} link={(y) => link({ y })}
          options={outcomes.map((o) => [o.id, o.label] as const)} />
        {!type && <p className="text-xs text-zinc-500">Pick a request type to also map median close time.</p>}
      </div>
    ),
    shades: rightShades, legend, legendTitle: outcomeLabel,
  };
  const names = Object.fromEntries(rows.map((r) => [r.nsaId, r.name]));
  const detailSuffix = cat === "complaint" ? "" : `?category=${cat}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Equity</h1>
          <p className="text-sm text-zinc-500">
            Who lives in each neighborhood, next to how its 311 requests are handled · data as of {fmtDate(asOf)}
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => link({ category: c, type: undefined })} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500">Year</span>
          <Pills label="Year" current={String(year)} link={(y) => link({ year: y })}
            options={years.slice(0, YEAR_CHOICES).map((y) => [String(y), y === currentYear ? `${y} so far` : String(y)] as const)} />
        </div>
        <TypeSelect path="/equity" current={type} allLabel={`All ${info.noun}`}
          options={options.map((o) => ({ group: o.group, n: o.ytd }))}
          baseParams={Object.fromEntries(Object.entries({
            category: cat === "complaint" ? "" : cat, year: sp.year ? String(year) : "",
            x: demo === "race" ? "" : demo, y: outcome === "speed" ? "" : outcome,
          }).filter(([, v]) => v))} />
      </div>

      {partial && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {year} is not over: slow requests are still open, so close times look faster and more requests look open than will end up.
        </p>
      )}

      <LinkedMaps left={leftSide} right={rightSide} names={names} linkSuffix={detailSuffix} />

      <Card title="How to read these maps">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
          <li><b>Similar patterns are not proof of a cause.</b> Housing age, street layout, crew routes and how
            requests are reported all play a part.</li>
          <li><b>Requests per resident measure reporting, not need.</b> Some communities call 311 less even
            when problems are worse.</li>
          <li><b>Close time vs. city already accounts for request type:</b> each type is compared with the same type
            citywide. &ldquo;% closed within 1 week&rdquo; and &ldquo;% still open&rdquo; are <i>not</i> adjusted, so a
            neighborhood with many slow kinds of requests (housing inspections, dirty alleys) looks worse even if each
            request is handled as fast as elsewhere. Pick a single request type to compare like with like.</li>
          <li><b>Median close time</b> is the middle value: half of the closed requests took less time, half took longer.
            It needs a single request type, because over all types it would mostly show which neighborhoods report more
            of the slow kinds. Neighborhoods with under {MIN_SPEED_TIMED_TYPE} closed requests of the type are grey.</li>
          <li><b>Race:</b> the largest of four groups (Black, white, Asian, other / multiracial); full colour = a majority,
            light = largest but under 50%. Hispanic/Latino residents can be of any race, so they have their own map.</li>
          <li><b>Demographics</b> come from the city&apos;s neighborhood file; the year of those figures is not stated.
            There is no income or poverty data. Neighborhoods under {fmtInt(MIN_POPULATION)} residents are grey on both maps.</li>
        </ul>
      </Card>
    </>
  );
}
