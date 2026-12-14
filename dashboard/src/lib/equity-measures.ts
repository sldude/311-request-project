// Relationships page (file keeps its old name): the list of measures either map can show, and how each becomes a coloured map.
// The Compare map uses communityMap() for its ACS and SVI measures.
// To add a data source, add its measures to equityMeasures() and a case to communityMap().
import "server-only";
import type { Axis, ScatterPoint } from "@/components/EquityScatter";
import { ACS_MEASURES, getAcs, isDollars } from "@/lib/acs-data";
import type { CategoryId } from "@/lib/categories";
import { DEMOGRAPHICS, equityOutcomes, getDemographics } from "@/lib/equity-data";
import { acsShades, demographicShades, medianShades, outcomeShades, sviShades, type MapShades } from "@/lib/map-shades";
import { getNsaMedians, type NsaYearRow } from "@/lib/neighborhood-data";
import { linearFit } from "@/lib/regression";
import { SVI_MEASURES, getSvi } from "@/lib/svi-data";

const REQUESTS = "311 requests", CITY_FILE = "City neighborhood data", ACS = "Census survey (ACS)", SVI = "Vulnerability index (CDC)";

/** Measures for one map's dropdown. Median close time is only offered when that map has a single request type. */
export const equityMeasures = (hasType: boolean) => [
  ...equityOutcomes(hasType).map((m) => ({ id: m.id, label: m.label, group: REQUESTS, source: "311" as const })),
  ...DEMOGRAPHICS.map((m) => ({ id: m.id, label: m.label, group: CITY_FILE, source: "city" as const })),
  ...ACS_MEASURES.map((m) => ({ id: m.id, label: m.label, group: ACS, source: "acs" as const, note: m.note })),
  ...SVI_MEASURES.map((m) => ({ id: m.id, label: m.label, group: SVI, source: "svi" as const, note: m.note })),
];
export type EquityMeasure = ReturnType<typeof equityMeasures>[number];

// Default view: two request types against each other (complaints, last full year).
export const DEFAULT_X = "rate", DEFAULT_Y = "rate";
export const DEFAULT_TYPE = { x: "HCD-Illegal Dumping", y: "SW-Dirty Alley" } as const;
/** URL value for "all types" on a map, since leaving the type out means the default type. */
export const ALL_TYPES = "all";

/** The measure named in the URL, or the map's default. */
export function parseMeasure(v: string | string[] | undefined, fallback: string, measures: EquityMeasure[]): EquityMeasure {
  const s = Array.isArray(v) ? v[0] : v;
  return measures.find((m) => m.id === s) ?? measures.find((m) => m.id === fallback)!;
}

type Requests = { cat: CategoryId; year: number; type: string | null; rows: NsaYearRow[]; what: string; period: string };

// What the colours mean, so "dark" on one map is not read as "dark" on the other.
const OUTCOME_NOTE = {
  rate: "Darker = more requests.",
  speed: "Green = faster than the city, red = slower, for the same kinds of requests.",
  week: "Darker = more closed within a week.",
  open: "Darker = more still open.",
  median: "Darker = longer.",
};

type MeasureMap = MapShades & { title: string; note: string };

/** Colours, legend, title and a one-line explanation for one map. */
export async function measureMap(m: EquityMeasure, r: Requests): Promise<MeasureMap> {
  if (m.source !== "311") return communityMap(m);
  const shades = m.id === "median"
    ? medianShades(r.type ? await getNsaMedians(r.cat, r.year, r.type) : [], r.rows)
    : outcomeShades(m.id, r.rows, r.type !== null);
  return { ...shades, title: `${m.label}: ${r.what}, ${r.period}`, note: OUTCOME_NOTE[m.id] };
}

/** The same for measures that don't come from 311 (so category, year and type don't matter). */
export async function communityMap(m: Exclude<EquityMeasure, { source: "311" }>): Promise<MeasureMap> {
  switch (m.source) {
    case "city":
      return {
        ...demographicShades(m.id, await getDemographics()), title: `${m.label}, 2020`,
        note: `Appears to be 2020 Census counts. ${m.id === "race" ? "Full colour = a majority, light = under 50%."
          : m.id === "med_age" ? "Darker = older." : "Darker = higher share."}`,
      };
    case "acs": {
      const rows = await getAcs(m.id);
      const year = rows[0]?.year;
      return { ...acsShades(m.id, rows), title: year ? `${m.label}, ${year - 4}–${year}` : m.label, note: `${m.note} Darker = higher.` };
    }
    case "svi": {
      const rows = await getSvi(m.id);
      const year = rows[0]?.year;
      return {
        ...sviShades(rows), title: year ? `${m.label}, ${year}` : m.label,
        note: `${m.note} Approximate score from 0 to 1, ranked against Maryland's census tracts. Darker = more vulnerable.`,
      };
    }
  }
}

// --- Scatter plot ------------------------------------------------------------------

const PERCENT: Axis = { scale: 100, suffix: "%", max: 100 };

/** Units for one axis (no `unit` where the label already says it); null = a category, not a number (largest racial group). */
function axisOf(m: EquityMeasure, map: MapShades): Axis | null {
  if (m.source === "svi") return { scale: 1, unit: "score", max: 1 };
  if (m.source === "acs") return isDollars(m.id) ? { scale: 0.001, unit: "$1,000s", prefix: "$", suffix: "k" } : PERCENT;
  switch (m.id) {
    case "race": return null;
    case "med_age": return { scale: 1, unit: "years" };
    case "rate": return { scale: 1 };
    case "speed": return { scale: 100, unit: "% slower (+) or faster (−) than the city", suffix: "%", signed: true };
    case "median": {
      const longest = Math.max(0, ...Object.values(map.shades).map((s) => s.value ?? 0));
      return longest < 48 ? { scale: 1, unit: "hours", suffix: " h" } : { scale: 1 / 24, unit: "days", suffix: " d" };
    }
    default: return PERCENT;
  }
}

/** Neighborhoods coloured on both maps, as points with their regression line. null = a measure is not a number. */
export function scatterData(x: EquityMeasure, mapX: MapShades, y: EquityMeasure, mapY: MapShades, names: Record<number, string>) {
  const ax = axisOf(x, mapX), ay = axisOf(y, mapY);
  if (!ax || !ay) return null;
  const points = Object.entries(mapX.shades).flatMap<ScatterPoint>(([id, a]) => {
    const b = mapY.shades[Number(id)];
    if (a.value === undefined || b?.value === undefined) return [];
    return [{
      name: names[Number(id)] ?? "Neighborhood", x: a.value * ax.scale, y: b.value * ay.scale,
      xLabel: a.label, yLabel: b.label, uncertain: !!(a.uncertain || b.uncertain),
    }];
  });
  return { points, fit: linearFit(points), ax, ay };
}
