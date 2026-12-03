// Equity page ("/equity"): two linked maps. Left = who lives in each neighborhood,
// right = a 311 outcome. Hovering a neighborhood outlines it on both maps.
// The page shows patterns side by side; it does not compute correlations.
// URL: ?category= ?year= (default last full year) ?type=<type group> ?x=<demographic> ?y=<outcome>
import { Suspense } from "react";
import LinkedMaps, { type MapSide } from "@/components/LinkedMaps";
import type { Shade } from "@/components/NsaChoropleth";
import TypeSelect from "@/components/TypeSelect";
import { Card, CategoryFilter, Pills, href } from "@/components/ui";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { shade, type Legend, type MetricId } from "@/lib/choropleth";
import {
  DEMOGRAPHICS, OUTCOMES, RACE_GROUPS, getDemographics, largestGroup, nsaOutcome, parseDemo, parseOutcome,
  raceBreakdown, shown, type DemoId, type NsaDemo, type OutcomeId,
} from "@/lib/equity-data";
import { fmtDate, fmtInt } from "@/lib/format";
import { MIN_POPULATION, getAsOf, getNsaYearSummary, getTypeGroupOptions } from "@/lib/neighborhood-data";
import { YEAR_CHOICES, getYears, pickYear } from "@/lib/type-ranking-data";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const pct = (x: number) => `${Math.round(x * 100)}%`;

// Outcome → colour scheme on the right map (same scales as the Neighborhoods map).
const OUTCOME_SCALE: Record<OutcomeId, MetricId> = { rate: "rate", speed: "speed", week: "closed", open: "open" };
const fmtOutcome = (o: OutcomeId, x: number) =>
  o === "rate" ? `${x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 1 : 0 })} per 1,000 residents`
    : o === "speed" ? (x >= 0 ? `${pct(x)} slower than city` : `${pct(-x)} faster than city`)
    : pct(x);

export default function EquityPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Equity searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** Left map: colours + legend for the chosen demographic. */
function demographicSide(demo: DemoId, rows: NsaDemo[]): { shades: Record<number, Shade>; legend: Legend } {
  const shades: Record<number, Shade> = {};
  const kept = rows.filter((r) => shown(r.population));

  if (demo === "race") {
    // Full colour = that group is a majority (50%+); light = largest group but under 50%.
    const used = new Set<string>();
    for (const r of kept) {
      const g = largestGroup(r);
      if (!g) continue;
      const majority = g.share >= 0.5;
      used.add(`${g.group.id}:${majority}`);
      shades[r.nsaId] = { color: majority ? g.group.color : g.group.tint, label: raceBreakdown(r) };
    }
    const legend = RACE_GROUPS.flatMap((g) => [
      ...(used.has(`${g.id}:true`) ? [{ color: g.color, label: `${g.label}, majority` }] : []),
      ...(used.has(`${g.id}:false`) ? [{ color: g.tint, label: `${g.label}, largest group (< 50%)` }] : []),
    ]);
    return { shades, legend };
  }

  const years = demo === "med_age";
  const fmt = (x: number) => (years ? `${x.toFixed(0)} yrs` : pct(x));
  const values = new Map(kept.map((r) => [r.nsaId, r[demo]]));
  const { colors, legend } = shade(values, "population", fmt);
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) shades[id] = { color: colors.get(id)!, label: fmt(x) };
  }
  return { shades, legend };
}

async function Equity({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const demo = parseDemo(sp.x);
  const outcome = parseOutcome(sp.y);
  const [asOf, years, options, demoRows] = await Promise.all([
    getAsOf(), getYears(), getTypeGroupOptions(cat), getDemographics(),
  ]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  // Only accept a type that exists in this category (e.g. after switching category).
  const type = options.some((o) => o.group === first(sp.type)) ? first(sp.type)! : null;
  const rows = await getNsaYearSummary(cat, year, type);
  const partial = year === currentYear;

  const link = (over: Record<string, string | number | undefined>) =>
    href("/equity", {
      category: cat, year: sp.year ? year : undefined, type: type ?? undefined,
      x: demo === "race" ? undefined : demo, y: outcome === "speed" ? undefined : outcome, ...over,
    });

  // Left map
  const demoLabel = DEMOGRAPHICS.find((d) => d.id === demo)!.label;
  const left = demographicSide(demo, demoRows);

  // Right map
  const outcomeLabel = OUTCOMES.find((o) => o.id === outcome)!.label;
  const values = new Map(rows.map((r) => [r.nsaId, nsaOutcome(r, outcome, type !== null)]));
  const { colors, legend } = shade(values, OUTCOME_SCALE[outcome],
    (x) => (outcome === "rate" ? x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 1 : 0 }) : pct(x)));
  const rightShades: Record<number, Shade> = {};
  for (const [id, x] of values) {
    if (x !== null && colors.has(id)) rightShades[id] = { color: colors.get(id)!, label: fmtOutcome(outcome, x) };
  }

  const leftSide: MapSide = {
    title: "Who lives here",
    controls: <Pills label="Demographic" current={demo} link={(x) => link({ x })}
      options={DEMOGRAPHICS.map((d) => [d.id, d.label] as const)} />,
    shades: left.shades, legend: left.legend, legendTitle: demoLabel,
  };
  const rightSide: MapSide = {
    title: `311 outcome: ${type ?? info.noun}, ${year}${partial ? " so far" : ""}`,
    controls: <Pills label="Outcome" current={outcome} link={(y) => link({ y })}
      options={OUTCOMES.map((o) => [o.id, o.label] as const)} />,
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
          <li><b>Race:</b> the largest of four groups (Black, white, Asian, other / multiracial); full colour = a majority,
            light = largest but under 50%. Hispanic/Latino residents can be of any race, so they have their own map.</li>
          <li><b>Demographics</b> come from the city&apos;s neighborhood file; the year of those figures is not stated.
            There is no income or poverty data. Neighborhoods under {fmtInt(MIN_POPULATION)} residents are grey on both maps.</li>
        </ul>
      </Card>
    </>
  );
}
