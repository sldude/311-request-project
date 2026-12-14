// Compare page ("/compare"): up to 4 neighborhoods side by side, with Baltimore as
// the reference column/line.
// URL values: ?ids= picked neighborhoods as colour slots (see lib/compare.ts),
// ?category= (default complaints), ?year= (summary + request types; default last
// full year), ?scale=count (default per 1,000 residents).
import Link from "next/link";
import { Suspense } from "react";
import CompareMap from "@/components/CompareMap";
import ComparePicker from "@/components/ComparePicker";
import CompareTrend, { type TrendSeries } from "@/components/CompareTrend";
import GroupedSelect from "@/components/GroupedSelect";
import { SortBody, SortTable, SortTh, type SortValue } from "@/components/SortTable";
import { Card, CategoryFilter, GAP_NOTE, MIN_PREV, Pills, href } from "@/components/ui";
import YearPicker, { YEAR_311_LABEL, YEAR_311_NOTE, olderRateNote } from "@/components/YearPicker";
import { ACS_MEASURES, fmtAcs, fmtAcsMargin, getNsaAcs, type AcsId, type AcsValue, type NsaAcs } from "@/lib/acs-data";
import { categoryInfo, parseCategory, DEFAULT_CATEGORY } from "@/lib/categories";
import { fmtRate } from "@/lib/choropleth";
import { CITY_COLOR, COMPARE_COLORS, COMPARE_MAX, parseSlots, slotsParam } from "@/lib/compare";
import { getCityMonthly, getCompareMonthly } from "@/lib/compare-data";
import { RACE_GROUPS, getDemographics, type NsaDemo, type OutcomeId } from "@/lib/equity-data";
import { communityMap, equityMeasures } from "@/lib/equity-measures";
import { fmtChange, fmtDate, fmtHours, fmtInt, fmtPct } from "@/lib/format";
import {
  MAP_MEASURES, changeShades, demographicShades, isDemographic, outcomeShades, parseMapMeasure, populationShades,
  type MapMeasureId,
} from "@/lib/map-shades";
import {
  MIN_POPULATION, MIN_SPEED_TIMED, getAsOf, getNsaDemographics, getNsaList, getNsaRanking, getNsaYearSummary,
  medianFromBands, type DemoCounts, type NsaRow,
} from "@/lib/neighborhood-data";
import { SVI_SCORES, fmtSvi, getNsaSvi, type NsaSvi } from "@/lib/svi-data";
import { getTypeStats, getYears, pickYear, type TypeStat } from "@/lib/type-ranking-data";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const SCALES = [["rate", "Per 1,000 residents"], ["count", "Counts"]] as const;
type Scale = (typeof SCALES)[number][0];

// Request types table: a median close time needs this many closed requests of the type.
const MIN_TIMED_TYPE = 5;
// Highlights: per-resident rate ≥ 1.5× the city's (with 20+ requests); close time
// 1.5× slower / faster than the city's median for the same type.
const RATE_HIGH = 1.5, RATE_MIN_N = 20, SPEED_FACTOR = 1.5;

export default function ComparePage({ searchParams }: { searchParams: SP }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Compare searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Compare({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const cat = parseCategory(sp.category);
  const info = categoryInfo(cat);
  const scale: Scale = first(sp.scale) === "count" ? "count" : "rate";
  const measure = parseMapMeasure(sp.map);
  const [list, asOf, years] = await Promise.all([getNsaList(), getAsOf(), getYears()]);
  const currentYear = Number(asOf.slice(0, 4));
  const year = pickYear(sp.year, years, currentYear);
  const yearParam = first(sp.year) ? year : undefined; // keep ?year= only if the user chose one

  // Unknown ids become empty slots.
  const names = new Map(list.map((n) => [n.id, n.name]));
  const slots = parseSlots(slotsParam(parseSlots(sp.ids).map((id) => (id !== null && names.has(id) ? id : null))));
  const picked = slots.flatMap((id, slot) => (id === null ? [] : [{ id, slot, name: names.get(id)!, color: COMPARE_COLORS[slot] }]));

  // URL values other than ?ids= (defaults left out).
  const keep = {
    category: cat === DEFAULT_CATEGORY ? undefined : cat, year: yearParam?.toString(),
    scale: scale === "count" ? "count" : undefined, map: measure === "rate" ? undefined : measure,
  };
  const here = (extra: Record<string, string | number | undefined>) =>
    href("/compare", { ids: slotsParam(slots), ...keep, ...extra });
  const baseParams = Object.fromEntries(Object.entries(keep).filter((e): e is [string, string] => e[1] !== undefined));

  // Data every view needs: the year summary (map + summary table) and the city trend.
  const prevYearFinished = year < currentYear && years.includes(year - 1);
  const [summary, prevSummary, city, mapExtra] = await Promise.all([
    getNsaYearSummary(cat, year),
    prevYearFinished ? getNsaYearSummary(cat, year - 1) : Promise.resolve(null),
    getCityMonthly(cat, asOf),
    // Only what the chosen map measure needs.
    isDemographic(measure) ? getDemographics()
      : measure === "change" && year === currentYear ? getNsaRanking(cat, null) : Promise.resolve(null),
  ]);
  // ACS and SVI maps are the same as on the Relationships page.
  const census = equityMeasures(false).find((m) => m.id === measure);
  const mapMeasure = census?.source === "acs" || census?.source === "svi"
    ? await communityMap(census).then((m) => ({ ...m, legendTitle: census.label,
        note: `${m.note} Neighborhoods under ${MIN_POPULATION} residents or 100 households are grey.` }))
    : buildMapMeasure(measure, summary, prevSummary, mapExtra, year, currentYear);
  const population = new Map(summary.map((r) => [r.nsaId, r.population ?? 0]));

  const mapCard = (heightClass: string, className?: string) => (
    <Card className={className} title={`Map: ${mapMeasure.title}`}
      note={mapMeasure.note}>
      <div className="mb-3">
        <GroupedSelect label="Colour by" param="map" path="/compare" current={measure} options={MAP_MEASURES}
          baseParams={{ ...baseParams, ...(slotsParam(slots) ? { ids: slotsParam(slots)! } : {}) }} />
      </div>
      <p className="mb-2 text-sm font-medium">
        {picked.length === 0 ? `Click up to ${COMPARE_MAX} neighborhoods to compare them.`
          : picked.length < COMPARE_MAX ? `${picked.length} of ${COMPARE_MAX} selected (coloured outlines). Click to add or remove.`
          : `${COMPARE_MAX} of ${COMPARE_MAX} selected (coloured outlines). Click one to remove it.`}
      </p>
      <CompareMap list={list} slots={slots} baseParams={baseParams} heightClass={heightClass}
        measure={{ shades: mapMeasure.shades, legend: mapMeasure.legend, title: mapMeasure.legendTitle }} />
    </Card>
  );

  const header = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Compare neighborhoods</h1>
          <p className="text-sm text-zinc-500">
            Up to {COMPARE_MAX} neighborhoods side by side, with Baltimore as a whole for reference · data as of {fmtDate(asOf)}
          </p>
        </div>
        <CategoryFilter current={cat} link={(c) => here({ category: c })} />
      </div>
      <ComparePicker list={list} slots={slots} baseParams={baseParams} />
      {/* All filters in one row above the sections. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-zinc-500">{YEAR_311_LABEL}</span>
          <YearPicker year={year} years={years} currentYear={currentYear} link={(y) => here({ year: y })} />
        </span>
      </div>
      <p className="-mt-4 text-xs text-zinc-500">{YEAR_311_NOTE} {olderRateNote(year)}</p>
    </>
  );

  // Per-resident vs. count switch: shown in (and only affects) the trend and request-types cards.
  const scaleToggle = (
    <div className="mb-3 flex items-center gap-2 text-sm">
      <span className="text-zinc-500">Show</span>
      <Pills label="Scale" current={scale} options={SCALES} link={(s) => here({ scale: s === "count" ? "count" : undefined })} />
    </div>
  );

  if (picked.length === 0) {
    return (
      <>
        {header}
        {mapCard("h-[34rem]")}
        <TrendCard picked={[]} population={population} monthly={[]} city={city} scale={scale} noun={info.noun}
          countsHref={here({ scale: "count" })} toggle={scaleToggle} />
      </>
    );
  }

  const ids = picked.map((p) => p.id);
  const [monthly, typeStats, demographics, acs, svi] = await Promise.all([
    getCompareMonthly([...ids].sort((a, b) => a - b), cat, asOf),
    Promise.all(ids.map((id) => getTypeStats(id, cat, year))),
    Promise.all(ids.map((id) => getNsaDemographics(id))),
    Promise.all(ids.map((id) => getNsaAcs(id))),
    Promise.all(ids.map((id) => getNsaSvi(id))),
  ]);

  return (
    <>
      {header}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {mapCard("h-[32rem]", "lg:col-span-2")}
        <SummaryCard className="lg:col-span-3" picked={picked} summary={summary} prevSummary={prevSummary}
          year={year} currentYear={currentYear} noun={info.noun} />
      </div>

      <TrendCard picked={picked} population={population} monthly={monthly} city={city} scale={scale} noun={info.noun}
        countsHref={here({ scale: "count" })} toggle={scaleToggle} />

      <TypesCard picked={picked} stats={typeStats} summary={summary} year={year} scale={scale} label={info.label}
        toggle={scaleToggle} />

      <DemographicsCard picked={picked} demographics={demographics} />

      <AcsCard picked={picked} acs={acs} />

      <SviCard picked={picked} svi={svi} />
    </>
  );
}

/** Colours, legend and wording for the map's "Colour by" measure. */
function buildMapMeasure(measure: MapMeasureId, summary: YearRow[], prevSummary: YearRow[] | null,
  extra: NsaDemo[] | NsaRow[] | null, year: number, currentYear: number) {
  const label = MAP_MEASURES.find((m) => m.id === measure)!.label;
  const period = `${year}${year === currentYear ? " so far" : ""}`;
  const small = `Neighborhoods under ${MIN_POPULATION} residents are grey.`;
  if (isDemographic(measure)) {
    return { ...demographicShades(measure, extra as NsaDemo[]), title: label, legendTitle: label,
      note: `From the city's neighborhood file (appears to be 2020 Census counts). ${small}` };
  }
  if (measure === "population") {
    return { ...populationShades(summary), title: "Residents", legendTitle: "Residents", note: "Residents per neighborhood." };
  }
  if (measure === "change") {
    let changes: Map<number, number | null>, vs: string;
    if (year === currentYear) {
      // This year so far vs. the same days last year.
      changes = new Map((extra as NsaRow[]).map((r) => [r.nsaId, r.prevYtd >= MIN_PREV ? r.ytd / r.prevYtd - 1 : null]));
      vs = `same period of ${year - 1}`;
    } else {
      const prev = new Map((prevSummary ?? []).map((r) => [r.nsaId, r.n]));
      changes = new Map(summary.map((r) => [r.nsaId, (prev.get(r.nsaId) ?? 0) >= MIN_PREV ? r.n / prev.get(r.nsaId)! - 1 : null]));
      vs = String(year - 1);
    }
    const gap = year === 2025 || year - 1 === 2025 ? ` ${GAP_NOTE}` : "";
    return { ...changeShades(changes, vs), title: `change in requests, ${period} vs. ${vs}`, legendTitle: "Change",
      note: `Green = fewer requests, red = more. Neighborhoods with under ${MIN_PREV} the year before are grey.${gap}` };
  }
  const notes: Record<OutcomeId, string> = {
    rate: small,
    speed: `Median close time of each request type vs. the same type citywide (green = faster). ${small}`,
    week: `Share of closed requests closed within 7 days (not adjusted for request type). ${small}`,
    open: `Share of the year's requests still open. ${small}`,
  };
  return { ...outcomeShades(measure as OutcomeId, summary, false), title: `${label.toLowerCase()}, ${period}`,
    legendTitle: label, note: notes[measure as OutcomeId] };
}

type Picked = { id: number; slot: number; name: string; color: string };
type YearRow = Awaited<ReturnType<typeof getNsaYearSummary>>[number];

/** Column header: colour dot + linked name. */
function NsaHead({ p }: { p: Picked }) {
  return (
    <th className="px-3 py-2 text-right font-medium">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
        <Link href={`/neighborhoods/${p.id}`} className="text-blue-700 hover:underline dark:text-blue-400">{p.name}</Link>
      </span>
    </th>
  );
}
const CityHead = () => <th className="px-3 py-2 text-right font-medium text-zinc-500">Baltimore</th>;

type Cell = { value: string; sub?: string; title?: string };
const fmtSmall = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: x < 1 ? 2 : x < 10 ? 1 : 0 });

// --- Summary --------------------------------------------------------------------

function SummaryCard({ picked, summary, prevSummary, year, currentYear, noun, className }: {
  picked: Picked[]; summary: YearRow[]; prevSummary: YearRow[] | null; year: number; currentYear: number;
  noun: string; className?: string;
}) {
  const byId = new Map(summary.map((r) => [r.nsaId, r]));
  const prevById = new Map((prevSummary ?? []).map((r) => [r.nsaId, r]));
  const sum = (rows: YearRow[], f: (r: YearRow) => number) => rows.reduce((s, r) => s + f(r), 0);

  // Same rules as the neighborhood pages: per-resident rates only with 500+ residents.
  const rated = summary.filter((r) => r.population !== null && r.population >= MIN_POPULATION)
    .map((r) => ({ id: r.nsaId, rate: (r.n / r.population!) * 1000 })).sort((a, b) => b.rate - a.rate);
  const cityRate = (sum(summary.filter((r) => (r.population ?? 0) >= MIN_POPULATION), (r) => r.n)
    / sum(summary.filter((r) => (r.population ?? 0) >= MIN_POPULATION), (r) => r.population!)) * 1000;
  const speedRanked = summary.filter((r) => r.speedRatio !== null && r.speedTimed >= MIN_SPEED_TIMED)
    .sort((a, b) => a.speedRatio! - b.speedRatio!);
  const cityN = sum(summary, (r) => r.n), cityClosed = sum(summary, (r) => r.closed);
  const cityTimed = sum(summary, (r) => r.timed), cityWeek = sum(summary, (r) => r.withinWeek);
  const gapYear = year === 2025 || year - 1 === 2025;

  const rows: { label: string; note?: string; cells: Cell[]; city: Cell }[] = [
    {
      label: "Residents",
      cells: picked.map((p) => ({ value: byId.get(p.id)?.population == null ? "—" : fmtInt(byId.get(p.id)!.population!) })),
      city: { value: fmtInt(sum(summary, (r) => r.population ?? 0)) },
    },
    {
      label: `${noun[0].toUpperCase()}${noun.slice(1)}`,
      cells: picked.map((p) => ({ value: fmtInt(byId.get(p.id)?.n ?? 0) })),
      city: { value: fmtInt(cityN), title: "All neighborhoods combined (requests without a location aren't included)" },
    },
    {
      label: "Per 1,000 residents",
      cells: picked.map((p) => {
        const i = rated.findIndex((r) => r.id === p.id);
        return i < 0 ? { value: "—", sub: `under ${MIN_POPULATION} residents` }
          : { value: fmtRate(rated[i].rate), sub: `#${i + 1} of ${rated.length} (#1 = most)` };
      }),
      city: { value: fmtRate(cityRate) },
    },
    ...(prevSummary ? [{
      label: `Change vs. ${year - 1}`,
      note: gapYear ? GAP_NOTE : undefined,
      cells: picked.map((p): Cell => {
        const n = byId.get(p.id)?.n ?? 0, prev = prevById.get(p.id)?.n ?? 0;
        return prev < MIN_PREV ? { value: "—", sub: `only ${prev} in ${year - 1}` } : { value: fmtChange(n / prev - 1) };
      }),
      city: { value: fmtChange(cityN / sum(prevSummary, (r) => r.n) - 1) },
    }] : []),
    {
      label: "Still open",
      cells: picked.map((p) => {
        const r = byId.get(p.id);
        return !r || r.n === 0 ? { value: "—" } : { value: fmtInt(r.n - r.closed), sub: `${fmtPct((r.n - r.closed) / r.n)} of ${year}'s` };
      }),
      city: { value: fmtInt(cityN - cityClosed), sub: cityN ? `${fmtPct((cityN - cityClosed) / cityN)}` : undefined },
    },
    {
      label: "Closed within 7 days",
      note: "Share of closed requests with a usable close time.",
      cells: picked.map((p) => {
        const r = byId.get(p.id);
        return !r || r.timed === 0 ? { value: "—" } : { value: fmtPct(r.withinWeek / r.timed), sub: `of ${fmtInt(r.timed)} closed` };
      }),
      city: { value: cityTimed ? fmtPct(cityWeek / cityTimed) : "—" },
    },
    {
      label: "Close time vs. city",
      note: "Typical close time compared type by type with the citywide median for the same request types (−20% = 20% faster).",
      cells: picked.map((p) => {
        const r = byId.get(p.id);
        const i = speedRanked.findIndex((x) => x.nsaId === p.id);
        return !r || i < 0 ? { value: "—", sub: `needs ${MIN_SPEED_TIMED}+ closed` }
          : { value: fmtChange(r.speedRatio! - 1), sub: `#${i + 1} fastest of ${speedRanked.length}` };
      }),
      city: { value: "baseline" },
    },
  ];

  return (
    <Card className={className} title={`Summary, ${year}${year === currentYear ? " so far" : ""}`}
      note={year === currentYear ? "The current year's close times look faster than they will end up: slow requests are still open." : undefined}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="py-2 pr-3 text-left font-medium text-zinc-500" />
              {picked.map((p) => <NsaHead key={p.id} p={p} />)}
              <CityHead />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-zinc-100 align-top dark:border-zinc-900">
                <th className="py-2 pr-3 text-left font-normal text-zinc-500">
                  {row.label}
                  {row.note && <span className="ml-1 cursor-help text-zinc-400" title={row.note}>ⓘ</span>}
                </th>
                {row.cells.map((c, i) => <ValueCell key={picked[i].id} c={c} />)}
                <ValueCell c={row.city} muted />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ValueCell({ c, muted }: { c: Cell; muted?: boolean }) {
  return (
    <td className={`px-3 py-2 text-right ${muted ? "text-zinc-500" : ""}`} title={c.title}>
      <div className="font-medium tabular-nums">{c.value}</div>
      {c.sub && <div className="text-xs text-zinc-500">{c.sub}</div>}
    </td>
  );
}

// --- Monthly trend --------------------------------------------------------------

function TrendCard({ picked, population, monthly, city, scale, noun, countsHref, toggle }: {
  picked: Picked[]; population: Map<number, number>; monthly: { month: string; nsaId: number; n: number }[];
  city: { months: { month: string; n: number }[]; population: number }; scale: Scale; noun: string; countsHref: string;
  toggle: React.ReactNode;
}) {
  const months = city.months.map((m) => m.month);
  const idx = new Map(months.map((m, i) => [m, i]));
  const series: TrendSeries[] = [];
  const small: string[] = [];
  picked.forEach((p) => {
    const pop = population.get(p.id) ?? 0;
    if (scale === "rate" && pop < MIN_POPULATION) { small.push(p.name); return; }
    const values = new Array<number>(months.length).fill(0);
    for (const r of monthly) if (r.nsaId === p.id && idx.has(r.month)) values[idx.get(r.month)!] = r.n;
    series.push({ name: p.name, color: p.color, values: scale === "rate" ? values.map((v) => (v / pop) * 1000) : values });
  });
  // Baltimore: per resident, or as counts when it's the only line (nothing picked yet).
  const cityAlone = picked.length === 0;
  if (scale === "rate" || cityAlone) {
    series.push({ name: "Baltimore", color: CITY_COLOR, dashed: true,
      values: city.months.map((m) => (scale === "rate" ? (m.n / city.population) * 1000 : m.n)) });
  }
  const notes = [
    scale === "rate" ? "Requests per 1,000 residents each month; Baltimore = all neighborhoods with 500+ residents combined."
      : cityAlone ? "Requests each month in all neighborhoods with 500+ residents combined."
      : "Requests each month (Baltimore isn't shown in counts: it's far larger; switch to per 1,000 residents to compare).",
    cityAlone ? "Pick neighborhoods to add their lines." : "",
    "Drag the slider to see back to 2010; click legend items to hide them.",
  ].filter(Boolean).join(" ");
  return (
    <Card title={`Monthly ${noun}${scale === "rate" ? " per 1,000 residents" : ""}`} note={notes}>
      {toggle}
      {/* Neighborhoods too small for a per-resident rate are left out of this view: say so loudly. */}
      {small.length > 0 && (
        <p className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <span aria-hidden>⚠ </span>
          <strong>{small.join(", ")}</strong> {small.length === 1 ? "has" : "have"} fewer than {MIN_POPULATION} residents,
          so {small.length === 1 ? "it isn't" : "they aren't"} shown per resident.{" "}
          <Link href={countsHref} scroll={false} className="font-medium underline">Show counts instead</Link>
        </p>
      )}
      {series.length === 0 ? null
        : <CompareTrend months={months} series={series} unit={scale === "rate" ? "per 1,000" : noun} digits={scale === "rate" ? 2 : 0} />}
    </Card>
  );
}

// --- Request types --------------------------------------------------------------

function TypesCard({ picked, stats, summary, year, scale, label, toggle }: {
  picked: Picked[]; stats: TypeStat[][]; summary: YearRow[]; year: number; scale: Scale; label: string;
  toggle: React.ReactNode;
}) {
  const pop = new Map(summary.map((r) => [r.nsaId, r.population ?? 0]));
  const cityPopulation = summary.reduce((s, r) => s + (r.population ?? 0), 0); // all neighborhoods (cityN covers all)

  // One row per request type found in any picked neighborhood.
  type Row = { type: string; department: string; cityN: number; cityMedian: number | null; per: (TypeStat | undefined)[]; total: number };
  const rows = new Map<string, Row>();
  stats.forEach((list, i) => {
    for (const s of list) {
      const row = rows.get(s.type) ?? { type: s.type, department: s.department, cityN: s.cityN, cityMedian: s.cityMedianHrs, per: [], total: 0 };
      row.per[i] = s;
      row.total += s.n;
      rows.set(s.type, row);
    }
  });
  const sorted = [...rows.values()].sort((a, b) => b.total - a.total);
  const rated = picked.map((p) => (pop.get(p.id) ?? 0) >= MIN_POPULATION);
  const anySmall = scale === "rate" && rated.some((r) => !r);

  const countCell = (s: TypeStat | undefined, i: number, cityRateOfType: number) => {
    const n = s?.n ?? 0;
    if (scale === "count" || !rated[i]) {
      return <span>{n ? fmtInt(n) : "—"}{scale === "rate" && n ? "†" : ""}</span>;
    }
    const rate = (n / pop.get(picked[i].id)!) * 1000;
    const high = n >= RATE_MIN_N && cityRateOfType > 0 && rate / cityRateOfType >= RATE_HIGH;
    return (
      <span className={high ? "font-semibold text-amber-700 dark:text-amber-400" : ""}
        title={high ? `${(rate / cityRateOfType).toFixed(1)}× the citywide rate` : `${fmtInt(n)} requests`}>
        {n ? fmtSmall(rate) : "—"}
      </span>
    );
  };
  const medianOf = (s: TypeStat | undefined) => (s && s.nTimed >= MIN_TIMED_TYPE ? s.medianHrs : null);
  const medianCell = (s: TypeStat | undefined, cityMedian: number | null) => {
    if (!s || s.medianHrs === null || medianOf(s) === null) return <span className="text-zinc-400">—</span>;
    const ratio = cityMedian === null ? 1 : (s.medianHrs + 1) / (cityMedian + 1);
    const cls = ratio >= SPEED_FACTOR ? "text-red-700 dark:text-red-400" : ratio <= 1 / SPEED_FACTOR ? "text-green-700 dark:text-green-400" : "";
    const word = ratio >= SPEED_FACTOR ? "slower than" : ratio <= 1 / SPEED_FACTOR ? "faster than" : "close to";
    return <span className={cls} title={`${fmtInt(s.nTimed)} closed; ${word} the city median`}>{fmtHours(s.medianHrs)}</span>;
  };

  return (
    <Card title={`Request types, ${year} (${sorted.length})`}
      note={`${scale === "rate" ? "Requests per 1,000 residents" : "Requests"} and median close time per request type. ` +
        (scale === "rate" ? `Amber = ${RATE_HIGH}× or more the citywide rate (${RATE_MIN_N}+ requests). ` : "") +
        `Close times: red = ${SPEED_FACTOR}× slower than the city's median for that type, green = ${SPEED_FACTOR}× faster; ` +
        `shown with ${MIN_TIMED_TYPE}+ closed requests. Hover a value for details.` +
        (anySmall ? ` † = count (under ${MIN_POPULATION} residents, no per-resident rate).` : "")}>
      {toggle}
      <div className="max-h-[32rem] overflow-auto">
        <SortTable>
          <thead className="sticky top-0 z-10 bg-white dark:bg-zinc-950">
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <SortTh id="type" text className="py-2 pr-3 text-left font-medium text-zinc-500" rowSpan={2}>Type</SortTh>
              {picked.map((p) => (
                <th key={p.id} colSpan={2} className="border-l border-zinc-200 px-2 pt-2 text-center font-medium dark:border-zinc-800">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden />{p.name}
                  </span>
                </th>
              ))}
              <th colSpan={2} className="border-l border-zinc-200 px-2 pt-2 text-center font-medium text-zinc-500 dark:border-zinc-800">Baltimore</th>
            </tr>
            <tr className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
              {[...picked.map((p) => p.id), 0].map((k) => (
                <FragmentHeads key={k} id={k} first={scale === "rate" ? "per 1k" : "count"} />
              ))}
            </tr>
          </thead>
          <SortBody rows={sorted.map((r) => {
            const cityRateOfType = (r.cityN / cityPopulation) * 1000;
            // n<id> / median<id> per neighborhood; 0 = Baltimore. Within one neighborhood, counts
            // and per-resident rates give the same order, so the count is enough.
            const sort: Record<string, SortValue> = { type: r.type, n0: r.cityN, median0: r.cityMedian };
            picked.forEach((p, i) => {
              sort[`n${p.id}`] = r.per[i]?.n || null;
              sort[`median${p.id}`] = medianOf(r.per[i]);
            });
            return {
              key: r.type, sort,
              row: (
                <tr className="border-b border-zinc-100 dark:border-zinc-900">
                  <td className="py-1 pr-3" title={r.department}>{r.type}</td>
                  {picked.map((p, i) => (
                    <PairCells key={p.id} a={countCell(r.per[i], i, cityRateOfType)} b={medianCell(r.per[i], r.cityMedian)} />
                  ))}
                  <PairCells muted a={<span>{scale === "rate" ? fmtSmall(cityRateOfType) : fmtInt(r.cityN)}</span>}
                    b={r.cityMedian === null ? <span>—</span> : <span>{fmtHours(r.cityMedian)}</span>} />
                </tr>
              ),
            };
          })} />
        </SortTable>
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        {label} only. Baltimore = all neighborhoods combined; types are the city&apos;s individual request types for {year}.
      </p>
    </Card>
  );
}

function FragmentHeads({ id, first }: { id: number; first: string }) {
  return (
    <>
      <SortTh id={`n${id}`} className="border-l border-zinc-200 px-2 pb-1 text-right font-normal dark:border-zinc-800">{first}</SortTh>
      <SortTh id={`median${id}`} className="px-2 pb-1 text-right font-normal">median</SortTh>
    </>
  );
}

function PairCells({ a, b, muted }: { a: React.ReactNode; b: React.ReactNode; muted?: boolean }) {
  return (
    <>
      <td className={`border-l border-zinc-100 px-2 py-1 text-right tabular-nums dark:border-zinc-900 ${muted ? "text-zinc-500" : ""}`}>{a}</td>
      <td className={`whitespace-nowrap px-2 py-1 text-right tabular-nums ${muted ? "text-zinc-500" : ""}`}>{b}</td>
    </>
  );
}

// --- Demographics ---------------------------------------------------------------

function DemographicsCard({ picked, demographics }: {
  picked: Picked[]; demographics: ({ nsa: DemoCounts; city: DemoCounts } | undefined)[];
}) {
  const city = demographics.find((d) => d)?.city;
  if (!city) return null;
  const share = (part: number, whole: number) => (whole > 0 ? fmtPct(part / whole) : "—");
  const cityMedian = medianFromBands(city.ages);

  const rows: { label: string; f: (d: DemoCounts, isCity: boolean) => React.ReactNode }[] = [
    { label: "Residents", f: (d) => fmtInt(d.population) },
    { label: "Median age", f: (d, isCity) => isCity ? (cityMedian === null ? "—" : `≈ ${Math.round(cityMedian)}`) : d.medAge === null ? "—" : Math.round(d.medAge) },
    { label: "Under 18", f: (d) => share(d.ages[0], d.population) },
    { label: "65 and older", f: (d) => share(d.ages[6] + d.ages[7], d.population) },
    { label: "Race", f: (d) => <RaceBar d={d} /> },
    ...RACE_GROUPS.map((g) => ({ label: `  ${g.label}`, f: (d: DemoCounts) => share(d[g.id], d.population) })),
    { label: "Hispanic/Latino (any race)", f: (d) => share(d.hispanic, d.population) },
    { label: "Housing units", f: (d) => fmtInt(d.units) },
    { label: "Vacant", f: (d) => share(d.vacant, d.units) },
    { label: "Occupied homes rented", f: (d) => share(d.renters, d.occupied) },
    { label: "Households with children", f: (d) => share(d.withKids, d.households) },
    { label: "One person living alone", f: (d) => share(d.alone, d.households) },
  ];

  return (
    <Card title="Who lives here"
      note="From the city's neighborhood file (appears to be 2020 Census counts). Shares of residents, housing units, occupied homes or households.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-800">
              <th className="py-2 pr-3" />
              {picked.map((p) => <NsaHead key={p.id} p={p} />)}
              <CityHead />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-zinc-100 dark:border-zinc-900">
                <th className={`py-1.5 pr-3 text-left font-normal text-zinc-500 ${row.label.startsWith("  ") ? "pl-4" : ""}`}>
                  {row.label.trim()}
                </th>
                {picked.map((p, i) => (
                  <td key={p.id} className="px-3 py-1.5 text-right tabular-nums">
                    {demographics[i] && demographics[i]!.nsa.population > 0 ? row.f(demographics[i]!.nsa, false) : "—"}
                  </td>
                ))}
                <td className="px-3 py-1.5 text-right tabular-nums text-zinc-500">{row.f(city, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
        {RACE_GROUPS.map((g) => (
          <span key={g.id}><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: g.color }} />{g.label}</span>
        ))}
      </div>
    </Card>
  );
}

/** Small 100% bar of the race groups (labelled by the rows below and the legend). */
function RaceBar({ d }: { d: DemoCounts }) {
  if (d.population <= 0) return <span>—</span>;
  return (
    <div className="ml-auto flex h-3 w-28 overflow-hidden rounded-sm">
      {RACE_GROUPS.map((g) => {
        const s = d[g.id] / d.population;
        return s > 0 ? (
          <div key={g.id} title={`${g.label}: ${fmtPct(s)}`} style={{ width: `${s * 100}%`, background: g.color }}
            className="border-r border-white last:border-r-0 dark:border-zinc-950" />
        ) : null;
      })}
    </div>
  );
}

// --- Census survey (ACS) and vulnerability index (SVI) ------------------------------

type CensusRow = { label: string; note: string; cells: Cell[]; city: Cell };

/** Table with one column per picked neighborhood plus Baltimore; `groups` without a name get no heading row. */
function CensusTable({ picked, groups }: { picked: Picked[]; groups: { name?: string; rows: CensusRow[] }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 dark:border-zinc-800">
            <th className="py-2 pr-3" />
            {picked.map((p) => <NsaHead key={p.id} p={p} />)}
            <CityHead />
          </tr>
        </thead>
        {groups.map((g, i) => (
          <tbody key={g.name ?? i}>
            {g.name && <tr><th colSpan={picked.length + 2} className="pt-3 pb-1 text-left font-semibold">{g.name}</th></tr>}
            {g.rows.map((row) => (
              <tr key={row.label} className="border-b border-zinc-100 align-top dark:border-zinc-900">
                <th className="py-2 pr-3 text-left font-normal text-zinc-500">
                  {row.label}<span className="ml-1 cursor-help text-zinc-400" title={row.note}>ⓘ</span>
                </th>
                {row.cells.map((c, j) => <ValueCell key={picked[j].id} c={c} />)}
                <ValueCell c={row.city} muted />
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function AcsCard({ picked, acs }: { picked: Picked[]; acs: (NsaAcs | undefined)[] }) {
  const any = acs.find((a) => a);
  if (!any) return null;
  const cell = (id: AcsId, v: AcsValue | undefined): Cell => !v || v.value === null ? { value: "—" } : {
    value: fmtAcs(id, v),
    sub: [v.moe === null ? "" : `± ${fmtAcsMargin(id, v.moe)}`, v.ok ? "" : "uncertain"].filter(Boolean).join(" · ") || undefined,
  };
  const groups = [...new Set(ACS_MEASURES.map((m) => m.group))].map((name) => ({
    name,
    rows: ACS_MEASURES.filter((m) => m.group === name).map((m) => ({
      label: m.label, note: m.note, cells: picked.map((_, i) => cell(m.id, acs[i]?.nsa[m.id])), city: cell(m.id, any.city[m.id]),
    })),
  }));
  return (
    <Card title={`Income, housing and access, ${any.year - 4}–${any.year}`}
      note={"Estimates based on the Census Bureau's American Community Survey. ± is the margin of error: if two neighborhoods' ranges " +
        "overlap, they may not really differ. “Uncertain” = a large margin. — = no estimate (for example, under 100 households)."}>
      <CensusTable picked={picked} groups={groups} />
    </Card>
  );
}

function SviCard({ picked, svi }: { picked: Picked[]; svi: (NsaSvi | undefined)[] }) {
  const any = svi.find((s) => s);
  if (!any) return null;
  const rows = SVI_SCORES.map((s) => ({
    label: s.label, note: s.note,
    cells: picked.map((_, i) => ({ value: fmtSvi(svi[i]?.nsa[s.id] ?? null) })), city: { value: fmtSvi(any.city[s.id]) },
  }));
  return (
    <Card title={`Social Vulnerability Index, ${any.year}`}
      note={"CDC/ATSDR score from 0 (least vulnerable) to 1 (most), ranked against Maryland's census tracts. Approximate: each neighborhood " +
        "is the average of its tracts, so small differences mean little and neighborhoods in the same tract score the same."}>
      <CensusTable picked={picked} groups={[{ rows }]} />
    </Card>
  );
}
