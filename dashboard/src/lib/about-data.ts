// Live figures for the About page: totals, last update, and the request-type lookup.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";

export type AboutStats = {
  total: number; noLocation: number; inNeighborhood: number;
  firstMonth: string; asOf: string;
  lastRun: { finished: string; mode: string; inserted: number; updated: number } | null;
  cityHall: number; // requests at the 200 N Holliday St placeholder address
};

export async function getAboutStats(): Promise<AboutStats> {
  "use cache: remote";
  cacheLife("hours");
  const [c] = await query<{ total: number; noLocation: number; firstMonth: string }>(
    `SELECT sum(n)::int AS total, sum(n_no_location)::int AS "noLocation", to_char(min(month), 'YYYY-MM') AS "firstMonth"
     FROM mv_city_monthly`);
  const [n] = await query<{ n: number }>("SELECT sum(n)::int AS n FROM mv_nsa_monthly");
  const [a] = await query<{ asOf: string }>(`SELECT max(as_of)::text AS "asOf" FROM mv_ytd_yoy`);
  const [h] = await query<{ n: number }>("SELECT coalesce(sum(n), 0)::int AS n FROM mv_addresses WHERE street_key = '200 N HOLLIDAY ST'");
  const runs = await query<{ finished: string; mode: string; inserted: number; updated: number }>(
    `SELECT to_char(finished_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD HH24:MI') AS finished, mode,
            inserted::int AS inserted, updated::int AS updated
     FROM sync_log WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`);
  return {
    total: c.total, noLocation: c.noLocation, inNeighborhood: n.n, firstMonth: c.firstMonth,
    asOf: a.asOf, lastRun: runs[0] ?? null, cityHall: h.n,
  };
}

export type TypeRow = {
  type: string; category: string; department: string; group: string; note: string | null; n: number;
};

/** Every request type in the lookup table, with how many requests it has (all years). */
export async function getTypeCatalog(): Promise<TypeRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<TypeRow>(
    `SELECT c.sr_type AS type, c.category, c.department, c.type_group AS "group", c.note,
            coalesce(m.n, 0)::int AS n
     FROM sr_type_category c
     LEFT JOIN (SELECT sr_type, sum(n) AS n FROM mv_city_monthly GROUP BY 1) m USING (sr_type)
     ORDER BY m.n DESC NULLS LAST, c.sr_type`);
}
