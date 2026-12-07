// Queries for the Performance page. Like the other pages, they read only the
// summary views (mv_*) and are cached for about an hour.
//
// Department speed uses close-time BUCKETS (exact medians exist only per request
// type in mv_close_time_stats; medians can't be added up into departments), so
// department medians are estimates (see estimateMedian in lib/buckets.ts).
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import { BUCKET_ARRAY_SQL } from "@/lib/buckets";
import type { CategoryId } from "@/lib/categories";

const CAT_JOIN = "LEFT JOIN sr_type_category c USING (sr_type)";
const DEPT = "coalesce(c.department, 'Unassigned')";
// $1 = category ('all' = no filter), $2 = department ('' = all departments).
const FILTER = `($1 = 'all' OR c.category = $1) AND ($2 = '' OR ${DEPT} = $2)`;
// Last day in the data; months from its month on are incomplete.
const AS_OF = "(SELECT max(as_of) FROM mv_ytd_yoy)";

export type YearRow = {
  year: number;
  n: number; // requests created that year
  closed: number; // of those, closed by now (incl. duplicates / transfers)
  timed: number; // closed with a usable close time (excl. duplicates / transfers)
  b: number[]; // close-time bucket counts (sum = timed)
};

/** One row per created year, 2010 → now, for a category and optional department. */
export async function getYearRows(cat: CategoryId, dept: string): Promise<YearRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<YearRow>(
    `SELECT extract(year FROM month)::int AS year, sum(n)::int AS n, sum(n_closed)::int AS closed,
            sum(n_timed)::int AS timed, ${BUCKET_ARRAY_SQL}
     FROM mv_city_monthly ${CAT_JOIN}
     WHERE ${FILTER}
     GROUP BY 1 ORDER BY 1`,
    [cat, dept],
  );
}

export type DeptYearRow = YearRow & { department: string };

/** Per department, for `year` and the year before (for "vs. last year"). */
export async function getDeptYearRows(cat: CategoryId, year: number): Promise<DeptYearRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<DeptYearRow>(
    `SELECT ${DEPT} AS department, extract(year FROM month)::int AS year,
            sum(n)::int AS n, sum(n_closed)::int AS closed, sum(n_timed)::int AS timed, ${BUCKET_ARRAY_SQL}
     FROM mv_city_monthly ${CAT_JOIN}
     WHERE ($1 = 'all' OR c.category = $1)
       AND month >= make_date($2 - 1, 1, 1) AND month < make_date($2 + 1, 1, 1)
     GROUP BY 1, 2`,
    [cat, year],
  );
}

export type FlowRow = { month: string; created: number; closed: number };

/**
 * Requests created vs closed per month (complete months only). "Closed" counts by
 * the month of the close date, from mv_close_monthly's citywide rows (nsa_id 0),
 * which include requests without a location, like mv_city_monthly.
 */
export async function getMonthlyFlow(cat: CategoryId, dept: string): Promise<FlowRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<FlowRow>(
    `WITH cr AS (
       SELECT month, sum(n) AS n FROM mv_city_monthly ${CAT_JOIN} WHERE ${FILTER} GROUP BY 1
     ), cl AS (
       SELECT close_month AS month, sum(n_closed) AS n
       FROM mv_close_monthly ${CAT_JOIN} WHERE nsa_id = 0 AND ${FILTER} GROUP BY 1
     )
     SELECT to_char(month, 'YYYY-MM') AS month,
            coalesce(cr.n, 0)::int AS created, coalesce(cl.n, 0)::int AS closed
     FROM cr FULL JOIN cl USING (month)
     WHERE month >= DATE '2010-01-01' AND month < date_trunc('month', ${AS_OF})
     ORDER BY 1`,
    [cat, dept],
  );
}

export type OpenRow = { department: string; month: string; open: number };

/** Requests still open today, per department and created month (all departments). */
export async function getOpenByMonth(cat: CategoryId): Promise<OpenRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<OpenRow>(
    `SELECT ${DEPT} AS department, to_char(month, 'YYYY-MM') AS month, sum(n - n_closed)::int AS open
     FROM mv_city_monthly ${CAT_JOIN}
     WHERE ($1 = 'all' OR c.category = $1)
     GROUP BY 1, 2
     HAVING sum(n - n_closed) > 0`,
    [cat],
  );
}

// Age bands for open requests, by created month (the views are monthly, so "age"
// = whole months between the created month and the as-of month).
export const AGE_BANDS = [
  { label: "Under 2 months", maxMonths: 1 },
  { label: "2–6 months", maxMonths: 5 },
  { label: "6–12 months", maxMonths: 11 },
  { label: "1–2 years", maxMonths: 23 },
  { label: "2+ years", maxMonths: Infinity },
];

export function ageBand(month: string, asOf: string): number {
  const [y, m] = month.split("-").map(Number);
  const [ay, am] = asOf.split("-").map(Number);
  const ago = ay * 12 + am - (y * 12 + m);
  return AGE_BANDS.findIndex((b) => ago <= b.maxMonths);
}
