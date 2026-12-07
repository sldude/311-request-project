// Per-request-type rankings for one calendar year: most frequent, fastest and
// slowest to close. Used citywide (Overview, nsaId = 0) and per neighborhood.
// Close times come from mv_close_time_stats (exact medians); counts from the
// monthly views. Types are individual sr_types (medians can't be added up into groups).
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import type { CategoryId } from "@/lib/categories";

export const CITY = 0;

export type TypeStat = {
  type: string; department: string;
  n: number; // requests created that year
  nTimed: number; // of those, closed with a usable close time
  medianHrs: number | null; p90Hrs: number | null;
  // For a neighborhood: the same type citywide, for "% above/below the city".
  cityMedianHrs: number | null;
  cityN: number; // requests of this type in ALL neighborhoods that year (per-resident comparison)
};

/** Every type with requests in `year` for the city (nsaId 0) or one neighborhood. */
export async function getTypeStats(nsaId: number, cat: CategoryId, year: number): Promise<TypeStat[]> {
  "use cache: remote";
  cacheLife("hours");
  // Counts: citywide from mv_city_monthly (includes requests without a location),
  // neighborhood from mv_nsa_monthly. Months are Baltimore-local calendar months.
  const counts = nsaId === CITY
    ? `SELECT sr_type, sum(n) AS n FROM mv_city_monthly
       WHERE month >= make_date($3, 1, 1) AND month < make_date($3 + 1, 1, 1) GROUP BY 1`
    : `SELECT sr_type, sum(n) AS n FROM mv_nsa_monthly
       WHERE nsa_id = $2 AND month >= make_date($3, 1, 1) AND month < make_date($3 + 1, 1, 1) GROUP BY 1`;
  // All-neighborhood counts per type are only needed for a single neighborhood.
  const allNsa = nsaId === CITY
    ? "SELECT NULL::text AS sr_type, 0 AS n WHERE false"
    : `SELECT sr_type, sum(n) AS n FROM mv_nsa_monthly
       WHERE month >= make_date($3, 1, 1) AND month < make_date($3 + 1, 1, 1) GROUP BY 1`;
  return query<TypeStat>(
    `WITH n AS (${counts}), a AS (${allNsa})
     SELECT n.sr_type AS type, coalesce(c.department, 'Unassigned') AS department, n.n::int AS n,
            coalesce(s.n_timed, 0)::int AS "nTimed", s.median_hrs AS "medianHrs", s.p90_hrs AS "p90Hrs",
            cs.median_hrs AS "cityMedianHrs", coalesce(a.n, 0)::int AS "cityN"
     FROM n
     LEFT JOIN sr_type_category c USING (sr_type)
     LEFT JOIN mv_close_time_stats s ON s.nsa_id = $2 AND s.sr_type = n.sr_type AND s.year = $3
     LEFT JOIN mv_close_time_stats cs ON cs.nsa_id = ${CITY} AND cs.sr_type = n.sr_type AND cs.year = $3
     LEFT JOIN a ON a.sr_type = n.sr_type
     WHERE ($1 = 'all' OR c.category = $1) AND n.n > 0
     ORDER BY n.n DESC`,
    [cat, nsaId, year],
  );
}

/** Years that have data, newest first (for the year picker). */
export async function getYears(): Promise<number[]> {
  "use cache: remote";
  cacheLife("hours");
  const rows = await query<{ year: number }>(
    `SELECT DISTINCT year::int AS year FROM mv_close_time_stats WHERE nsa_id = 0 AND sr_type = '(all)' ORDER BY 1 DESC`);
  return rows.map((r) => r.year);
}

// How many years the year picker offers (newest first).
export const YEAR_CHOICES = 6;

/**
 * Year from the URL (?year=), if it has data; otherwise the last COMPLETE year,
 * because the current year's close times are biased fast (slow requests still open).
 */
export function pickYear(v: string | string[] | undefined, years: number[], currentYear: number): number {
  const y = Number(Array.isArray(v) ? v[0] : v);
  if (years.includes(y)) return y;
  return years.includes(currentYear - 1) ? currentYear - 1 : years[0];
}
