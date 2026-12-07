// Equity page: two linked maps. Left = who lives in each neighborhood (demographics
// from the neighborhoods table; source year unknown, so don't call it "2020 Census";
// no income / poverty data exists). Right = a 311 outcome from getNsaYearSummary.
// Neighborhoods under MIN_POPULATION residents are not shaded on either map.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import { MIN_POPULATION, MIN_SPEED_TIMED, MIN_SPEED_TIMED_TYPE, type NsaYearRow } from "@/lib/neighborhood-data";

// --- Demographics (left map) ------------------------------------------------------

export const DEMOGRAPHICS = [
  { id: "race", label: "Largest racial group" },
  { id: "hispanic", label: "% Hispanic/Latino" },
  { id: "renter", label: "% renters" },
  { id: "vacant", label: "% vacant housing" },
  { id: "kids", label: "% households with children" },
  { id: "senior", label: "% age 65+" },
  { id: "med_age", label: "Median age" },
] as const;
export type DemoId = (typeof DEMOGRAPHICS)[number]["id"];

export function parseDemo(v: string | string[] | undefined): DemoId {
  const s = Array.isArray(v) ? v[0] : v;
  return DEMOGRAPHICS.find((d) => d.id === s)?.id ?? "race";
}

// Racial groups for the "largest group" map. Census race categories add up to the
// population; Hispanic/Latino is asked separately (any race), so it has its own map.
export const RACE_GROUPS = [
  { id: "black", label: "Black", color: "#7b4fc9", tint: "#c4b0e6" },
  { id: "white", label: "white", color: "#1f9e89", tint: "#9ed4cb" },
  { id: "asian", label: "Asian", color: "#c46f00", tint: "#e6bb85" },
  { id: "other", label: "other / multiracial", color: "#d6457a", tint: "#ecaac2" },
] as const;
export type RaceId = (typeof RACE_GROUPS)[number]["id"];

export type NsaDemo = {
  nsaId: number; population: number | null;
  black: number | null; white: number | null; asian: number | null; other: number | null; // shares
  hispanic: number | null; renter: number | null; vacant: number | null;
  kids: number | null; senior: number | null; med_age: number | null;
};

/** Demographic shares for every neighborhood (changes only when the table is reloaded). */
export async function getDemographics(): Promise<NsaDemo[]> {
  "use cache";
  cacheLife("days");
  return query<NsaDemo>(
    `SELECT nsa_id AS "nsaId", population::float8 AS population,
            (blk_afam / nullif(population, 0))::float8 AS black,
            (white / nullif(population, 0))::float8 AS white,
            (asian / nullif(population, 0))::float8 AS asian,
            ((amind_akna + nathaw_pac + other_race + twoormore) / nullif(population, 0))::float8 AS other,
            (hisp_lat / nullif(population, 0))::float8 AS hispanic,
            (tenure_renter / nullif(occ_occupied, 0))::float8 AS renter,
            (occ_vacant / nullif(total_units, 0))::float8 AS vacant,
            (hh18_with18 / nullif(hh_total, 0))::float8 AS kids,
            ((age_65_69 + age_70_74 + age_75_79 + age_80_84 + age_85up) / nullif(population, 0))::float8 AS senior,
            med_age::float8 AS med_age
     FROM neighborhoods`,
  );
}

export const shown = (pop: number | null) => (pop ?? 0) >= MIN_POPULATION;

/** Largest racial group and its share, or null. */
export function largestGroup(d: NsaDemo): { group: (typeof RACE_GROUPS)[number]; share: number } | null {
  let best: { group: (typeof RACE_GROUPS)[number]; share: number } | null = null;
  for (const g of RACE_GROUPS) {
    const s = d[g.id];
    if (s !== null && (best === null || s > best.share)) best = { group: g, share: s };
  }
  return best;
}

/** Hover text listing every group, e.g. "Black 82% · white 12% · Asian 1% · other 5% · Hispanic 3%". */
export function raceBreakdown(d: NsaDemo): string {
  const p = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
  return RACE_GROUPS.map((g) => `${g.label} ${p(d[g.id])}`).join(" · ") + ` · Hispanic/Latino (any race) ${p(d.hispanic)}`;
}

// --- Outcomes (right map) ------------------------------------------------------------

export const OUTCOMES = [
  { id: "rate", label: "Requests per 1,000 residents" },
  { id: "speed", label: "Close time vs. city" },
  { id: "week", label: "% closed within 1 week" },
  { id: "open", label: "% still open" },
] as const;
export type OutcomeId = (typeof OUTCOMES)[number]["id"];

/** Equity page only: median close time (hours), offered when a single request type is picked. */
const MEDIAN_OUTCOME = { id: "median", label: "Median close time" } as const;
export type EquityOutcomeId = OutcomeId | typeof MEDIAN_OUTCOME.id;

export const equityOutcomes = (hasType: boolean): { id: EquityOutcomeId; label: string }[] =>
  OUTCOMES.flatMap<{ id: EquityOutcomeId; label: string }>((o) => (o.id === "speed" && hasType ? [o, MEDIAN_OUTCOME] : [o]));

export function parseEquityOutcome(v: string | string[] | undefined, hasType: boolean): EquityOutcomeId {
  const s = Array.isArray(v) ? v[0] : v;
  return equityOutcomes(hasType).find((o) => o.id === s)?.id ?? "speed";
}

const MIN_N = 20; // requests needed for % open / % within a week to mean something

/**
 * rate = per 1,000 residents; speed = typical close time ÷ city − 1 (+0.12 = 12% slower,
 * already adjusted for request type); week / open = shares (NOT adjusted for type).
 */
export function nsaOutcome(r: NsaYearRow, o: OutcomeId, oneType: boolean): number | null {
  if (!shown(r.population)) return null;
  switch (o) {
    case "rate": return (r.n / r.population!) * 1000;
    case "speed":
      return r.speedRatio !== null && r.speedTimed >= (oneType ? MIN_SPEED_TIMED_TYPE : MIN_SPEED_TIMED)
        ? r.speedRatio - 1 : null;
    case "week": return r.timed >= MIN_N ? r.withinWeek / r.timed : null;
    case "open": return r.n >= MIN_N ? (r.n - r.closed) / r.n : null;
  }
}
