// Equity page ("/equity"): two linked maps. Each can show any measure: 311 outcomes, city
// demographics, ACS estimates or the Social Vulnerability Index. Hovering a neighborhood outlines it on both maps.
// The page shows patterns side by side; it does not compute correlations.
// URL: ?category= ?year= (default last full year) ?type=<type group> ?x=<map 1> ?y=<map 2>
// (measure ids from lib/equity-measures.ts). Category, year and type only affect 311 measures.
import { Suspense } from "react";
import GroupedSelect from "@/components/GroupedSelect";
import LinkedMaps, { type MapSide } from "@/components/LinkedMaps";
import TypeSelect from "@/components/TypeSelect";
import { Card, CategoryFilter, href } from "@/components/ui";
import YearPicker, { olderRateNote } from "@/components/YearPicker";
import { categoryInfo, parseCategory } from "@/lib/categories";
import { DEFAULT_X, DEFAULT_Y, equityMeasures, measureMap, parseMeasure, type EquityMeasure } from "@/lib/equity-measures";
import { fmtDate, fmtInt } from "@/lib/format";
import {
  MIN_POPULATION, MIN_SPEED_TIMED_TYPE, getAsOf, getNsaYearSummary, getTypeGroupsInYear,
} from "@/lib/neighborhood-data";
import { getYears, pickYear } from "@/lib/type-ranking-data";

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
  const [asOf, years] = await Promise.all([getAsOf(), getYears()]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  const partial = year === currentYear;
  const options = await getTypeGroupsInYear(cat, year);
  // Only accept a type that exists in this category and year (e.g. after switching category).
  const type = options.some((o) => o.group === first(sp.type)) ? first(sp.type)! : null;

  const measures = equityMeasures(type !== null);
  const x = parseMeasure(sp.x, DEFAULT_X, measures), y = parseMeasure(sp.y, DEFAULT_Y, measures);
  const uses311 = x.source === "311" || y.source === "311";
  // SVI is calculated from census survey data, so it resembles those maps by design.
  const sviOverlap = [x, y].some((m) => m.source === "svi") && [x, y].some((m) => m.source === "acs" || m.source === "city");
  const sviParts = x.source === "svi" && y.source === "svi" && x.id !== y.id && (x.id === "svi" || y.id === "svi");
  // Older years: rates use 2020 population, and the other maps describe recent years.
  const older = [
    [x, y].some((m) => m.id === "rate") && olderRateNote(year),
    year < 2020 && [x, y].some((m) => m.source !== "311")
      && `The 311 map shows ${year}, but the other map describes about 2020 or later. Neighborhoods may have changed in between.`,
  ].filter(Boolean).join(" ");
  const rows = await getNsaYearSummary(cat, year, type);
  const requests = { cat, year, type, rows, what: type ?? `All ${info.noun}`, period: `${year}${partial ? " so far" : ""}` };
  const [mapX, mapY] = await Promise.all([measureMap(x, requests), measureMap(y, requests)]);

  // Current choices as URL values; defaults are left out to keep links short.
  const params = {
    category: cat, year: sp.year ? year : undefined, type: type ?? undefined,
    x: x.id === DEFAULT_X ? undefined : x.id, y: y.id === DEFAULT_Y ? undefined : y.id,
  };
  const link = (over: Record<string, string | number | undefined>) => href("/equity", { ...params, ...over });
  /** The same for the dropdowns, without the value the dropdown itself sets. */
  const keep = (without: "x" | "y" | "type") =>
    Object.fromEntries(new URLSearchParams(link({ [without]: undefined }).split("?")[1] ?? ""));

  const side = (param: "x" | "y", m: EquityMeasure, map: typeof mapX): MapSide => ({
    title: map.title,
    controls: (
      <div className="space-y-1">
        <GroupedSelect label={param === "x" ? "Map 1" : "Map 2"} param={param} path="/equity" current={m.id}
          options={measures.map(({ id, label, group }) => ({ id, label, group }))} baseParams={keep(param)} />
        <p className="text-xs text-zinc-500">
          {map.note}{m.source === "311" && !type && " Pick a request type above to also map median close time."}
        </p>
      </div>
    ),
    shades: map.shades, legend: map.legend, legendTitle: m.label,
  });
  const names = Object.fromEntries(rows.map((r) => [r.nsaId, r.name]));
  const detailSuffix = cat === "complaint" ? "" : `?category=${cat}`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Equity</h1>
          <p className="text-sm text-zinc-500">
            Compare any two maps: 311 requests, who lives in each neighborhood, census survey figures and social vulnerability · 311 data as of {fmtDate(asOf)}
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => link({ category: c, type: undefined })} />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500">Year</span>
          <YearPicker year={year} years={years} currentYear={currentYear} link={(y) => link({ year: y })} />
        </div>
        <TypeSelect path="/equity" current={type} allLabel={`All ${info.noun}`}
          options={options.map((o) => ({ group: o.group, n: o.n }))}
          baseParams={keep("type")} />
        {!uses311 && <span className="text-xs text-zinc-500">Category, year and request type only change 311 maps; neither map shows one now.</span>}
      </div>

      {partial && uses311 && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {year} is not over: slow requests are still open, so close times look faster and more requests look open than will end up.
        </p>
      )}

      {uses311 && older && (
        <p className="rounded border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          {older}
        </p>
      )}

      {sviParts && (
        <p className="rounded border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          The overall score combines four themes, and one of these maps shows one of them, so some likeness is built in.
        </p>
      )}

      {sviOverlap && (
        <p className="rounded border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          The vulnerability index is itself calculated from census survey data on income, age, race, housing and more, so these two
          maps can look alike for that reason alone. Where they differ is often more interesting.
        </p>
      )}

      <LinkedMaps left={side("x", x, mapX)} right={side("y", y, mapY)} names={names} linkSuffix={detailSuffix} />

      <Card title="How to read these maps">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
          <li><b>Similar patterns are not proof of a cause.</b> Housing age, street layout, crew routes and how
            requests are reported all play a part.</li>
          <li><b>Check what dark means on each map.</b> Dark is high income on one map but high poverty on another, so
            opposite-looking maps can show the same pattern.</li>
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
          <li><b>Race, age, renters and vacant housing</b> come from the city&apos;s neighborhood file and appear to
            be 2020 Census counts. Neighborhoods under {fmtInt(MIN_POPULATION)} residents are grey on both maps.</li>
          <li><b>The &ldquo;Census survey&rdquo; measures</b> (income, poverty and others) are estimates based on the Census Bureau&apos;s American
            Community Survey (ACS). They cover one five-year period, shown above the map, so they do not change with the
            311 year. Census areas that cross neighborhood lines are split by where the homes are.</li>
          <li><b>± is the margin of error:</b> the survey reaches only some households, so the true figure is probably
            within that range (90% confidence). <b>Striped</b> neighborhoods have a margin over 15 percentage points, or
            over half the value for dollar amounts: treat their colour as a rough guide. Neighborhoods with
            under 100 households are grey.</li>
          <li><b>The Social Vulnerability Index (SVI)</b> is a CDC/ATSDR score that combines 16 measures in four themes, including poverty,
            age, disability, race, crowding and vehicle access. It was made to show which communities may need more help in
            an emergency. The 2022 index uses 2018–2022 survey data. It is published by census tract, so each
            neighborhood shows the average of its tracts: neighborhoods in the same tract get the same score.</li>
        </ul>
      </Card>
    </>
  );
}
