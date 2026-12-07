// Queries for the Overview page. All read small summary views (mv_*), never the
// 13M-row request tables. Each result is cached for about an hour ("use cache"),
// so the database sees at most one query per function + category per hour.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import type { CategoryId } from "@/lib/categories";

// Category filter shared by every query; $1 is the category id ('all' = no filter).
// LEFT JOIN so request types missing from the lookup still count under "all".
const CAT_JOIN = "LEFT JOIN sr_type_category c USING (sr_type)";
const CAT_WHERE = "($1 = 'all' OR c.category = $1)";

export type Kpis = {
  asOf: string; // newest request date in the data, YYYY-MM-DD
  ytd: number;
  prevYtd: number;
  n: number; // this calendar year, from monthly view
  closed: number;
  timed: number; // closed with a usable close time (excl. duplicates/transfers)
  withinWeek: number;
};

export async function getKpis(cat: CategoryId): Promise<Kpis> {
  "use cache: remote";
  cacheLife("hours");
  const [r] = await query<Kpis>(
    `WITH y AS (
       SELECT max(as_of)::text AS "asOf", sum(ytd_n)::int AS ytd, sum(prev_ytd_n)::int AS "prevYtd"
       FROM mv_ytd_yoy ${CAT_JOIN} WHERE nsa_id = 0 AND ${CAT_WHERE}
     ), m AS (
       SELECT coalesce(sum(n), 0)::int AS n, coalesce(sum(n_closed), 0)::int AS closed,
              coalesce(sum(n_timed), 0)::int AS timed,
              coalesce(sum(b_lt4h + b_4_24h + b_1_2d + b_2_7d), 0)::int AS "withinWeek"
       FROM mv_city_monthly ${CAT_JOIN}
       WHERE month >= date_trunc('year', (SELECT "asOf"::date FROM y)) AND ${CAT_WHERE}
     )
     SELECT * FROM y, m`,
    [cat],
  );
  return r;
}

export type MonthDept = { month: string; dept: string; n: number };

/** Requests per month and department, complete months only (2010 → last full month). */
export async function getMonthlyByDepartment(cat: CategoryId): Promise<MonthDept[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<MonthDept>(
    `SELECT to_char(month, 'YYYY-MM') AS month, coalesce(c.department, 'Unassigned') AS dept,
            sum(n)::int AS n
     FROM mv_city_monthly ${CAT_JOIN}
     WHERE ${CAT_WHERE}
       AND month < date_trunc('month', (SELECT max(as_of) FROM mv_ytd_yoy) + 1)
     GROUP BY 1, 2
     ORDER BY 1`,
    [cat],
  );
}

export type TypeGroupRow = { group: string; department: string; ytd: number; prevYtd: number; nTypes: number };

/** Top request type groups this year (renamed types are combined into one group). */
export async function getTopTypeGroups(cat: CategoryId, limit = 15): Promise<TypeGroupRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<TypeGroupRow>(
    `SELECT coalesce(c.type_group, sr_type) AS "group",
            CASE WHEN count(DISTINCT c.department) > 1 THEN 'Multiple'
                 ELSE coalesce(min(c.department), 'Unassigned') END AS department,
            sum(ytd_n)::int AS ytd, sum(prev_ytd_n)::int AS "prevYtd", count(*)::int AS "nTypes"
     FROM mv_ytd_yoy ${CAT_JOIN}
     WHERE nsa_id = 0 AND ${CAT_WHERE}
     GROUP BY 1
     ORDER BY ytd DESC
     LIMIT $2`,
    [cat, limit],
  );
}

export type DeptRow = { department: string; ytd: number; prevYtd: number };

export async function getDepartments(cat: CategoryId): Promise<DeptRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<DeptRow>(
    `SELECT coalesce(c.department, 'Unassigned') AS department,
            sum(ytd_n)::int AS ytd, sum(prev_ytd_n)::int AS "prevYtd"
     FROM mv_ytd_yoy ${CAT_JOIN}
     WHERE nsa_id = 0 AND ${CAT_WHERE}
     GROUP BY 1
     HAVING sum(ytd_n) > 0
     ORDER BY ytd DESC`,
    [cat],
  );
}
