// Queries for the Compare page that aren't already in neighborhood-data.ts /
// type-ranking-data.ts: monthly counts for the picked neighborhoods and for the city.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import type { CategoryId } from "@/lib/categories";
import { MIN_POPULATION } from "@/lib/neighborhood-data";

const CAT_JOIN = "LEFT JOIN sr_type_category c USING (sr_type)";
const CAT_WHERE = "($1 = 'all' OR c.category = $1)";
// Complete months only. asOf is passed in as a value (not looked up inside the
// query) so Postgres knows the cutoff when planning; otherwise it reads the history
// table through its month index and filters out ~640k rows (1.6 s instead of 0.15 s).
const COMPLETE_MONTHS = "month < date_trunc('month', $2::date + 1)";

export type MonthCount = { month: string; nsaId: number; n: number };

/** Monthly requests for each picked neighborhood (months with none are left out). */
export async function getCompareMonthly(ids: number[], cat: CategoryId, asOf: string): Promise<MonthCount[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<MonthCount>(
    `SELECT to_char(month, 'YYYY-MM') AS month, nsa_id AS "nsaId", sum(n)::int AS n
     FROM mv_nsa_monthly ${CAT_JOIN}
     WHERE nsa_id = ANY($3::int[]) AND ${CAT_WHERE} AND ${COMPLETE_MONTHS}
     GROUP BY 1, 2 ORDER BY 1`,
    [cat, asOf, ids],
  );
}

/**
 * Monthly requests summed over neighborhoods with at least MIN_POPULATION residents,
 * plus their population: the "Baltimore" per-resident line. (Same rule as the
 * citywide rate elsewhere; requests without a location aren't included.) ~2.5 s, cached.
 */
export async function getCityMonthly(cat: CategoryId, asOf: string): Promise<{ months: { month: string; n: number }[]; population: number }> {
  "use cache: remote";
  cacheLife("hours");
  const [months, [pop]] = await Promise.all([
    query<{ month: string; n: number }>(
      `SELECT to_char(month, 'YYYY-MM') AS month, sum(n)::int AS n
       FROM mv_nsa_monthly m ${CAT_JOIN} JOIN neighborhoods nb USING (nsa_id)
       WHERE nb.population >= ${MIN_POPULATION} AND ${CAT_WHERE} AND ${COMPLETE_MONTHS}
       GROUP BY 1 ORDER BY 1`,
      [cat, asOf],
    ),
    query<{ population: number }>(
      `SELECT sum(population)::int AS population FROM neighborhoods WHERE population >= ${MIN_POPULATION}`),
  ]);
  return { months, population: pop.population };
}
