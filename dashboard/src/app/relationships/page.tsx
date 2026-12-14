// Relationships page ("/relationships", formerly "/equity", which redirects here): two linked maps. Each can show any measure: 311 outcomes, city
// demographics, ACS estimates or the Social Vulnerability Index. Hovering a neighborhood outlines it on both maps.
// Below them, a scatter plot of the same two measures with a regression line and R² (all neighborhoods count equally).
// URL: ?year= (default last full year, shared) ?x=<map 1> ?xcat= ?xtype=<type group> ?y=<map 2> ?ycat= ?ytype=
// (measure ids from lib/equity-measures.ts). Each map's category and type only affect it when it shows a 311 measure,
// so two request types can be mapped against each other (the default: DEFAULT_TYPE in lib/equity-measures.ts;
// ?xtype=all = all types). Old links' ?category= and ?type= apply to both maps, and without ?type= mean all types.
import Link from "next/link";
import { Suspense } from "react";
import EquityScatter from "@/components/EquityScatter";
import GroupedSelect from "@/components/GroupedSelect";
import LinkedMaps, { type MapSide } from "@/components/LinkedMaps";
import TypeSelect from "@/components/TypeSelect";
import { Card, href } from "@/components/ui";
import YearPicker, { YEAR_311_LABEL, YEAR_311_NOTE, olderRateNote } from "@/components/YearPicker";
import { CATEGORIES, DEFAULT_CATEGORY, categoryInfo, parseCategory, type CategoryId } from "@/lib/categories";
import {
  ALL_TYPES, DEFAULT_TYPE, DEFAULT_X, DEFAULT_Y, equityMeasures, measureMap, parseMeasure, scatterData,
} from "@/lib/equity-measures";
import { fmtDate, fmtInt } from "@/lib/format";
import {
  MIN_POPULATION, MIN_SPEED_TIMED_TYPE, getAsOf, getNsaYearSummary, getTypeGroupsInYear,
} from "@/lib/neighborhood-data";
import { getYears, pickYear } from "@/lib/type-ranking-data";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const PATH = "/relationships";
type Side = "x" | "y";
const LEGACY_DEFAULT = { x: "race", y: "speed" } as const; // Equity page defaults before 2026-12

export default function RelationshipsPage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Relationships searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Relationships({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const [asOf, years] = await Promise.all([getAsOf(), getYears()]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  const partial = year === currentYear;
  const period = `${year}${partial ? " so far" : ""}`;

  // Each map has its own category and type; old links (?category ?type) set both.
  const legacy = sp.category !== undefined || sp.type !== undefined;
  const setupFor = async (p: Side) => {
    const cat = parseCategory(sp[`${p}cat`] ?? sp.category);
    const options = await getTypeGroupsInYear(cat, year);
    // No type in the URL = this map's default type, except on old links (they meant all types).
    const raw = first(sp[`${p}type`] ?? sp.type);
    const asked = raw === ALL_TYPES ? null : raw ?? (legacy ? null : DEFAULT_TYPE[p]);
    // Only accept a type that exists in this category and year (e.g. after switching category).
    const type = options.some((o) => o.group === asked) ? asked! : null;
    const measures = equityMeasures(type !== null);
    // Old links without ?x= / ?y= meant the old defaults: largest racial group vs. close time.
    const fallback = legacy ? LEGACY_DEFAULT[p] : p === "x" ? DEFAULT_X : DEFAULT_Y;
    const m = parseMeasure(sp[p], fallback, measures);
    const what = type ?? `All ${categoryInfo(cat).noun}`;
    return { p, cat, options, type, measures, m, what, label: m.source === "311" ? `${m.label} (${what})` : m.label };
  };
  const [sx, sy] = await Promise.all([setupFor("x"), setupFor("y")]);
  const x = sx.m, y = sy.m;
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

  const [rowsX, rowsY] = await Promise.all([sx, sy].map((s) => getNsaYearSummary(s.cat, year, s.type)));
  const [mapX, mapY] = await Promise.all([
    measureMap(x, { cat: sx.cat, year, type: sx.type, rows: rowsX, what: sx.what, period }),
    measureMap(y, { cat: sy.cat, year, type: sy.type, rows: rowsY, what: sy.what, period }),
  ]);

  // Current choices as URL values; defaults are left out to keep links short.
  const catParam = (c: CategoryId) => (c === DEFAULT_CATEGORY ? undefined : c);
  const typeParam = (p: Side, t: string | null) => (t === DEFAULT_TYPE[p] ? undefined : t ?? ALL_TYPES);
  const params = {
    year: sp.year ? year : undefined,
    x: x.id === DEFAULT_X ? undefined : x.id, xcat: catParam(sx.cat), xtype: typeParam("x", sx.type),
    y: y.id === DEFAULT_Y ? undefined : y.id, ycat: catParam(sy.cat), ytype: typeParam("y", sy.type),
  };
  const link = (over: Record<string, string | number | undefined>) => href(PATH, { ...params, ...over });
  /** The same for the dropdowns, without the values the dropdown itself sets (or resets). */
  const keep = (...without: (keyof typeof params)[]) =>
    Object.fromEntries(new URLSearchParams(link(Object.fromEntries(without.map((k) => [k, undefined]))).split("?")[1] ?? ""));

  const side = (s: typeof sx, map: typeof mapX): MapSide => ({
    title: map.title,
    controls: (
      <div className="space-y-2">
        <GroupedSelect label={s.p === "x" ? "Map 1" : "Map 2"} param={s.p} path={PATH} current={s.m.id}
          options={s.measures.map(({ id, label, group }) => ({ id, label, group }))} baseParams={keep(s.p)} />
        {s.m.source === "311" && (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <GroupedSelect label="Category" param={`${s.p}cat`} path={PATH} current={s.cat}
              options={CATEGORIES.map((c) => ({ id: c.id, label: c.label, group: "" }))}
              baseParams={keep(`${s.p}cat`, `${s.p}type`)} />
            <TypeSelect path={PATH} param={`${s.p}type`} current={s.type} allLabel={`All ${categoryInfo(s.cat).noun}`} allValue={ALL_TYPES}
              options={s.options.map((o) => ({ group: o.group, n: o.n }))} baseParams={keep(`${s.p}type`)} />
          </div>
        )}
        <p className="text-xs text-zinc-500">
          {map.note}{s.m.source === "311" && !s.type && " Pick a request type to also map median close time."}
        </p>
      </div>
    ),
    shades: map.shades, legend: map.legend, legendTitle: s.label,
  });
  const names = Object.fromEntries(rowsX.map((r) => [r.nsaId, r.name]));
  // Neighborhood pages open on the category of a 311 map (Map 2 first, as it shows 311 by default).
  const detailCat = y.source === "311" ? sy.cat : x.source === "311" ? sx.cat : DEFAULT_CATEGORY;
  const detailSuffix = detailCat === DEFAULT_CATEGORY ? "" : `?category=${detailCat}`;
  const sameMeasure = x.id === y.id && (x.source !== "311" || (sx.cat === sy.cat && sx.type === sy.type));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">Relationships</h1>
        <p className="text-sm text-zinc-500">
          How two things line up across neighborhoods: 311 requests of any type, who lives there, census survey figures and social vulnerability. Map them side by side and plot one against the other · 311 data as of {fmtDate(asOf)}
        </p>
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-zinc-500">{YEAR_311_LABEL}</span>
          <YearPicker year={year} years={years} currentYear={currentYear} link={(y) => link({ year: y })} />
        </div>
        <p className="text-xs text-zinc-500">
          {uses311
            ? <>Applies to both maps. {YEAR_311_NOTE} Each 311 map picks its own category and request type (<Link href="/about#types" className="text-blue-700 hover:underline dark:text-blue-400">what&apos;s in each category?</Link>).</>
            : "The year only changes 311 maps; neither map shows one now."}
        </p>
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

      <LinkedMaps left={side(sx, mapX)} right={side(sy, mapY)} names={names} linkSuffix={detailSuffix} />

      <ScatterCard labelX={sx.label} labelY={sy.label} titleX={mapX.title} titleY={mapY.title} same={sameMeasure}
        acs={[x, y].some((m) => m.source === "acs")} data={scatterData(x, mapX, y, mapY, names)} />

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
            light = largest but under 50%. % Black, % white and % Asian show one group&apos;s share. Hispanic/Latino residents can
            be of any race, so they have their own map.</li>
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

const sig3 = (x: number) => Math.abs(x).toLocaleString("en-US", { maximumSignificantDigits: 3 });
const WEAK_R2 = 0.05; // below this, don't describe a direction

/** The two maps' measures against each other, one dot per neighborhood. */
function ScatterCard({ labelX, labelY, titleX, titleY, same, acs, data }: {
  labelX: string; labelY: string; titleX: string; titleY: string; same: boolean; acs: boolean;
  data: ReturnType<typeof scatterData>;
}) {
  const title = `Scatter plot: ${labelY} by ${labelX}`;
  const message = !data
    ? "“Largest racial group” is a category, not a number, so it can't be plotted. Choose another measure for that map, such as % Black or % white."
    : same ? "Both maps show the same measure. Choose two different ones to plot them against each other."
    : data.points.length === 0 ? "No neighborhood has a value on both maps." : null;
  if (!data || message) return <Card title={title}><p className="text-sm text-zinc-500">{message}</p></Card>;

  const { points, fit, ax, ay } = data;
  return (
    <Card title={title}
      note="Each dot is a neighborhood with a value on both maps. Map 1 runs left to right, Map 2 bottom to top. Hover over a dot for its name and values.">
      {fit ? (
        <div className="mb-4 space-y-1 text-sm">
          <p className="flex flex-wrap items-baseline gap-x-6 gap-y-1 tabular-nums">
            <span className="text-2xl font-semibold">R² = {fit.r2.toFixed(2)}</span>
            <span>y = {fit.slope < 0 ? "−" : ""}{sig3(fit.slope)}x {fit.intercept < 0 ? "−" : "+"} {sig3(fit.intercept)}</span>
            <span>{fmtInt(points.length)} neighborhoods</span>
          </p>
          <p className="text-zinc-700 dark:text-zinc-300">
            {fit.r2 < WEAK_R2 ? "There is little or no straight-line relationship between these two measures."
              : `Neighborhoods with higher values on Map 1 tend to have ${fit.slope > 0 ? "higher" : "lower"} values on Map 2. `
                + `The line accounts for about ${Math.round(fit.r2 * 100)}% of the differences between neighborhoods on Map 2.`}
          </p>
          <p className="text-xs text-zinc-500">x = {labelX}{ax.unit && ` (${ax.unit})`} · y = {labelY}{ay.unit && ` (${ay.unit})`}</p>
        </div>
      ) : <p className="mb-4 text-sm text-zinc-500">No regression line: there are too few neighborhoods, or they all have the same value.</p>}
      <EquityScatter points={points} fit={fit}
        x={{ label: labelX, title: titleX, axis: ax }} y={{ label: labelY, title: titleY, axis: ay }} />
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
        <li><b>R²</b> runs from 0 (the line explains nothing) to 1 (every dot is on the line). It only measures straight-line
          patterns, and it does not show that one thing causes the other.</li>
        <li><b>Every neighborhood counts equally,</b> whatever its population. A few far-off dots can pull the line and change R².</li>
        <li><b>Some measures overlap by design,</b> such as % Black and % white, or the vulnerability index and poverty. A high R²
          between those is expected.</li>
        <li><b>Two request types:</b> neighborhoods where people call 311 a lot tend to be high on both, so requests per resident
          for any two types often line up. Comparing a type with &ldquo;All&rdquo; of its category overlaps by design.</li>
        {acs && (
          <li><b>Census survey figures are estimates.</b> Uncertain ones (hollow dots) are included in the line. Dollar amounts
            shown as &ldquo;or more&rdquo; are counted at that limit.</li>
        )}
      </ul>
    </Card>
  );
}
