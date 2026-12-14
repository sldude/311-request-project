// Queries for the Neighborhoods pages. Everything except the points map reads
// summary views; the points map reads the requests table through the covering
// index requests_map_idx (nsa_id, sr_type, created_date) INCLUDE (lon, lat).
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import type { CategoryId } from "@/lib/categories";

const CAT_JOIN = "LEFT JOIN sr_type_category c USING (sr_type)";
const CAT_WHERE = "($1 = 'all' OR c.category = $1)";

// Neighborhoods with fewer residents (parks, industrial areas) get no per-capita rate.
export const MIN_POPULATION = 500;

/** Newest request date in the data (YYYY-MM-DD). */
export async function getAsOf(): Promise<string> {
  "use cache: remote";
  cacheLife("hours");
  const [r] = await query<{ as_of: string }>("SELECT max(as_of)::text AS as_of FROM mv_ytd_yoy");
  return r.as_of;
}

/** All 279 neighborhood outlines as GeoJSON, simplified (~120 KB). Boundaries rarely change. */
export async function getNsaGeojson(): Promise<unknown> {
  "use cache: remote";
  cacheLife("days");
  const [r] = await query<{ fc: unknown }>(
    `SELECT json_build_object('type', 'FeatureCollection', 'features', json_agg(json_build_object(
              'type', 'Feature', 'id', nsa_id,
              'properties', json_build_object('nsa_id', nsa_id, 'name', name),
              'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0001), 5)::json)
            ORDER BY nsa_id)) AS fc
     FROM neighborhoods`);
  return r.fc;
}

export type NsaRow = {
  nsaId: number; name: string; population: number | null;
  ytd: number; prevYtd: number; // the chosen type group (or the whole category)
  total: number; // all requests in the category this year (for "share of requests")
  topGroup: string | null;
};

/**
 * Every neighborhood with this year's and last year's counts for one type group
 * (group = null: the whole category), its category total and most common type group.
 */
export async function getNsaRanking(cat: CategoryId, group: string | null): Promise<NsaRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<NsaRow>(
    `WITH t AS (
       SELECT y.nsa_id, coalesce(c.type_group, y.sr_type) AS g, sum(ytd_n) AS n, sum(prev_ytd_n) AS p
       FROM mv_ytd_yoy y ${CAT_JOIN}
       WHERE y.nsa_id > 0 AND ${CAT_WHERE}
       GROUP BY 1, 2
     ), s AS (
       SELECT nsa_id, sum(n) FILTER (WHERE $2::text IS NULL OR g = $2) AS ytd,
              sum(p) FILTER (WHERE $2::text IS NULL OR g = $2) AS prev, sum(n) AS total
       FROM t GROUP BY 1
     ),
     top AS (SELECT DISTINCT ON (nsa_id) nsa_id, g FROM t WHERE n > 0 ORDER BY nsa_id, n DESC)
     SELECT n.nsa_id AS "nsaId", n.name, n.population::int AS population,
            coalesce(s.ytd, 0)::int AS ytd, coalesce(s.prev, 0)::int AS "prevYtd",
            coalesce(s.total, 0)::int AS total, top.g AS "topGroup"
     FROM neighborhoods n LEFT JOIN s USING (nsa_id) LEFT JOIN top USING (nsa_id)
     ORDER BY n.name`,
    [cat, group],
  );
}

export type GroupOption = { group: string; ytd: number };

/** Type groups in the category with requests this year, most common first (map dropdown). */
export async function getTypeGroupOptions(cat: CategoryId): Promise<GroupOption[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<GroupOption>(
    `SELECT coalesce(c.type_group, y.sr_type) AS "group", sum(ytd_n)::int AS ytd
     FROM mv_ytd_yoy y ${CAT_JOIN}
     WHERE y.nsa_id > 0 AND ${CAT_WHERE}
     GROUP BY 1 HAVING sum(ytd_n) > 0
     ORDER BY 2 DESC`,
    [cat],
  );
}

/** Type groups in the category with requests created in `year`, most common first (Relationships dropdowns). */
export async function getTypeGroupsInYear(cat: CategoryId, year: number): Promise<{ group: string; n: number }[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<{ group: string; n: number }>(
    `SELECT coalesce(c.type_group, sr_type) AS "group", sum(n)::int AS n
     FROM mv_nsa_monthly ${CAT_JOIN}
     WHERE nsa_id > 0 AND month >= make_date($2, 1, 1) AND month < make_date($2 + 1, 1, 1) AND ${CAT_WHERE}
     GROUP BY 1 HAVING sum(n) > 0
     ORDER BY 2 DESC`,
    [cat, year],
  );
}

/** id + name of every neighborhood, alphabetical (sidebar). */
export async function getNsaList(): Promise<{ id: number; name: string }[]> {
  "use cache: remote";
  cacheLife("days");
  return query<{ id: number; name: string }>("SELECT nsa_id AS id, name FROM neighborhoods ORDER BY name");
}

export type NsaInfo = {
  nsaId: number; name: string; population: number | null;
  units: number | null; vacant: number | null; renters: number | null; occupied: number | null;
};

export async function getNsaInfo(id: number): Promise<NsaInfo | undefined> {
  "use cache: remote";
  cacheLife("days");
  const [r] = await query<NsaInfo>(
    `SELECT nsa_id AS "nsaId", name, population::int AS population, total_units::int AS units,
            occ_vacant::int AS vacant, tenure_renter::int AS renters, occ_occupied::int AS occupied
     FROM neighborhoods WHERE nsa_id = $1`,
    [id],
  );
  return r;
}

// Raw counts from the neighborhoods table for the "Who lives here" section.
// The source doesn't state a year, but populations equal 2020 Census block totals in 263 of 279
// neighborhoods (pipeline/acs_neighborhoods.py prints this), so say "appear to be 2020 Census".
export type DemoCounts = {
  population: number; medAge: number | null;
  black: number; white: number; asian: number; other: number; hispanic: number;
  ages: number[]; // under 18, 18–24, 25–34, 35–44, 45–54, 55–64, 65–74, 75+
  units: number; vacant: number; occupied: number; renters: number; owners: number;
  households: number; withKids: number; alone: number;
};
export const AGE_BAND_LABELS = ["Under 18", "18–24", "25–34", "35–44", "45–54", "55–64", "65–74", "75+"];

const DEMO_COLS = (agg: (c: string) => string) => `
  ${agg("population")} AS population,
  ${agg("blk_afam")} AS black, ${agg("white")} AS white, ${agg("asian")} AS asian,
  ${agg("amind_akna + nathaw_pac + other_race + twoormore")} AS other, ${agg("hisp_lat")} AS hispanic,
  ARRAY[${agg("age_u5 + age_5_9 + age_10_14 + age_15_17")}, ${agg("age_18_21 + age_22_24")},
        ${agg("age_25_29 + age_30_34")}, ${agg("age_35_39 + age_40_44")}, ${agg("age_45_49 + age_50_54")},
        ${agg("age_55_59 + age_60_64")}, ${agg("age_65_69 + age_70_74")}, ${agg("age_75_79 + age_80_84 + age_85up")}] AS ages,
  ${agg("total_units")} AS units, ${agg("occ_vacant")} AS vacant, ${agg("occ_occupied")} AS occupied,
  ${agg("tenure_renter")} AS renters, ${agg("tenure_owner")} AS owners,
  ${agg("hh_total")} AS households, ${agg("hh18_with18")} AS "withKids", ${agg("hh_nonfamilyalone")} AS alone`;

/** One neighborhood's demographic counts, and the same summed over all neighborhoods (Baltimore). */
export async function getNsaDemographics(id: number): Promise<{ nsa: DemoCounts; city: DemoCounts } | undefined> {
  "use cache: remote";
  cacheLife("days");
  const [nsa] = await query<DemoCounts>(
    `SELECT ${DEMO_COLS((c) => `coalesce(${c}, 0)::int`)}, med_age::float8 AS "medAge"
     FROM neighborhoods WHERE nsa_id = $1`, [id]);
  const [city] = await query<DemoCounts>(
    `SELECT ${DEMO_COLS((c) => `coalesce(sum(${c}), 0)::int`)}, NULL::float8 AS "medAge" FROM neighborhoods`);
  return nsa && city ? { nsa, city } : undefined;
}

/** Median age estimated from age-band counts (for citywide, where no median is stored). */
export function medianFromBands(ages: number[]): number | null {
  const edges = [0, 18, 25, 35, 45, 55, 65, 75, 95];
  const total = ages.reduce((s, x) => s + x, 0);
  let cum = 0;
  for (let i = 0; i < ages.length; i++) {
    if (ages[i] > 0 && cum + ages[i] >= total / 2) return edges[i] + ((total / 2 - cum) / ages[i]) * (edges[i + 1] - edges[i]);
    cum += ages[i];
  }
  return null;
}

/**
 * Monthly counts by department for one neighborhood (complete months only).
 * asOf is passed in as a value, not looked up inside the query: with a subquery
 * Postgres doesn't know the cutoff when planning and reads the history table by
 * month, filtering out ~640k rows (about 10× slower).
 */
export async function getNsaMonthly(id: number, cat: CategoryId, asOf: string) {
  "use cache: remote";
  cacheLife("hours");
  return query<{ month: string; dept: string; n: number }>(
    `SELECT to_char(month, 'YYYY-MM') AS month, coalesce(c.department, 'Unassigned') AS dept, sum(n)::int AS n
     FROM mv_nsa_monthly ${CAT_JOIN}
     WHERE nsa_id = $2 AND ${CAT_WHERE}
       AND month < date_trunc('month', $3::date + 1)
     GROUP BY 1, 2 ORDER BY 1`,
    [cat, id, asOf],
  );
}

export type NsaTypeRow = { group: string; ytd: number; prevYtd: number; lq: number | null };

/**
 * Type groups this year with a location quotient (lq): the group's share of this
 * neighborhood's requests divided by its share of all neighborhoods' requests.
 * lq 2.0 = this type makes up twice as large a share here as citywide.
 */
export async function getNsaTypes(id: number, cat: CategoryId, limit = 20): Promise<NsaTypeRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<NsaTypeRow>(
    `WITH t AS (
       SELECT y.nsa_id = $2 AS here, coalesce(c.type_group, y.sr_type) AS g,
              sum(ytd_n) AS n, sum(prev_ytd_n) AS p
       FROM mv_ytd_yoy y ${CAT_JOIN}
       WHERE y.nsa_id > 0 AND ${CAT_WHERE}
       GROUP BY 1, 2
     ), city AS (SELECT g, sum(n) AS n FROM t GROUP BY g),
     tot AS (SELECT sum(n) FILTER (WHERE here) AS here_n, sum(n) AS city_n FROM t)
     SELECT t.g AS "group", t.n::int AS ytd, t.p::int AS "prevYtd",
            CASE WHEN tot.here_n > 0 AND city.n > 0
                 THEN ((t.n / tot.here_n) / (city.n / tot.city_n))::float8 END AS lq
     FROM t JOIN city USING (g) CROSS JOIN tot
     WHERE t.here AND t.n > 0
     ORDER BY t.n DESC
     LIMIT $3`,
    [cat, id, limit],
  );
}

/** Requests by weekday (1 = Mon) and hour for one year; all request types (the view has no type split). */
export async function getNsaWeekdayHour(id: number, year: number) {
  "use cache: remote";
  cacheLife("hours");
  return query<{ dow: number; hour: number; n: number }>(
    `SELECT dow, hour, n::int AS n FROM mv_weekday_hour WHERE nsa_id = $1 AND year = $2`,
    [id, year],
  );
}

export type RepeatRow = { address: string; n: number; nTypes: number; topType: string; last: string };

/** Addresses with the most requests this year (3+), all request types. */
export async function getNsaRepeatAddresses(id: number, year: number, limit = 15): Promise<RepeatRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<RepeatRow>(
    `SELECT sample_address AS address, n::int AS n, n_types::int AS "nTypes", top_type AS "topType",
            to_char(last_created AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS last
     FROM mv_repeat_addresses WHERE nsa_id = $1 AND year = $2
     ORDER BY n DESC LIMIT $3`,
    [id, year, limit],
  );
}

export const POINT_LIMIT = 5000;
export type PointsResult = {
  lon: number[]; lat: number[]; type: string[]; date: string[];
  status: string[]; open: boolean[]; // open = status doesn't start with "Closed"
  capped: boolean;
};

/**
 * SQL for the start of a map period: Baltimore-local midnight at the start of the
 * `days`-day window ending on asOf (inclusive), e.g. 30 days ending Dec 1 starts
 * Nov 2 00:00 local. The date is cast to a plain timestamp FIRST, so AT TIME ZONE
 * reads it as local time (casting a date straight to timestamptz would use the
 * session's UTC midnight and start the window at 8 PM the evening before).
 */
const periodStart = (asOf: string, days: string) =>
  `((${asOf}::date - ${days} + 1)::timestamp AT TIME ZONE 'America/New_York')`;

// Map periods in days (the map's 30 days / 90 days / 1 year buttons).
export const MAP_PERIODS = [30, 90, 365] as const;
export type PeriodCounts = { group: string; n: Record<number, number>; open: Record<number, number> };

/**
 * Requests per type group in one neighborhood for each map period, with how many
 * are still open, all computed in one pass over the last year (so switching the
 * period needs no new query).
 */
export async function getNsaPeriodCounts(id: number, cat: CategoryId, asOf: string): Promise<PeriodCounts[]> {
  "use cache: remote";
  cacheLife("hours");
  const rows = await query<Record<string, string | number>>(
    `WITH p AS MATERIALIZED (
       SELECT sr_type, sr_status LIKE 'Closed%' AS closed,
              ($3::date - (created_date AT TIME ZONE 'America/New_York')::date) AS age
       FROM requests
       WHERE NOT is_deleted AND nsa_id = $1
         AND created_date >= ${periodStart("$3", String(Math.max(...MAP_PERIODS)))}
     )
     SELECT coalesce(c.type_group, p.sr_type) AS "group",
            ${MAP_PERIODS.map((d) => `count(*) FILTER (WHERE age < ${d})::int AS n${d},
            count(*) FILTER (WHERE age < ${d} AND NOT closed)::int AS o${d}`).join(",\n            ")}
     FROM p LEFT JOIN sr_type_category c USING (sr_type)
     WHERE ($2 = 'all' OR c.category = $2)
     GROUP BY 1`,
    [id, cat, asOf],
  );
  return rows.map((r) => ({
    group: String(r.group),
    n: Object.fromEntries(MAP_PERIODS.map((d) => [d, Number(r[`n${d}`])])),
    open: Object.fromEntries(MAP_PERIODS.map((d) => [d, Number(r[`o${d}`])])),
  }));
}

/**
 * Individual requests for the points map: one type group (or every type in the
 * category) created in the last `days` days before the newest data.
 * Returned as parallel arrays to keep the page small.
 */
export async function getNsaPoints(id: number, cat: CategoryId, group: string | null, days: number,
  asOf: string): Promise<PointsResult> {
  "use cache: remote";
  cacheLife("hours");
  // $3 = the type group, or the category when no group is chosen ('all' = no type filter).
  const typeFilter = group
    ? "sr_type IN (SELECT sr_type FROM sr_type_category WHERE type_group = $3 UNION SELECT $3)"
    : "($3 = 'all' OR sr_type IN (SELECT sr_type FROM sr_type_category WHERE category = $3))";
  // MATERIALIZED: first collect this neighborhood's rows via requests_map_idx, then
  // sort. Without it Postgres walks the whole city's requests newest-first (11 s).
  const rows = await query<{ lon: number; lat: number; type: string; date: string; status: string }>(
    `WITH p AS MATERIALIZED (
       SELECT longitude, latitude, sr_type, created_date, sr_status
       FROM requests
       WHERE NOT is_deleted AND nsa_id = $1 AND ${typeFilter}
         AND created_date >= ${periodStart("$4", "$2::int")}
     )
     SELECT longitude AS lon, latitude AS lat, sr_type AS type, coalesce(sr_status, '') AS status,
            to_char(created_date AT TIME ZONE 'America/New_York', 'YYYY-MM-DD') AS date
     FROM p ORDER BY created_date DESC LIMIT ${POINT_LIMIT + 1}`,
    [id, days, group ?? cat, asOf],
  );
  const capped = rows.length > POINT_LIMIT;
  const kept = rows.slice(0, POINT_LIMIT);
  return {
    lon: kept.map((r) => r.lon), lat: kept.map((r) => r.lat),
    type: kept.map((r) => r.type), date: kept.map((r) => r.date),
    status: kept.map((r) => r.status), open: kept.map((r) => !r.status.startsWith("Closed")),
    capped,
  };
}

// --- Year summaries for comparing neighborhoods with each other and with the city ---

// Close-time comparison: only types with at least this many closed requests in the
// neighborhood count, and each type's weight is capped, so a single type logged in
// bulk (e.g. 2,450 High Grass & Weeds closed instantly in Poppleton in 2025) can't
// decide a neighborhood's score.
const SPEED_MIN_TYPE_N = 5;
const SPEED_WEIGHT_CAP = 100;
// A neighborhood needs this many closed requests in the year to be ranked by close speed.
export const MIN_SPEED_TIMED = 50;
// ...or this many when comparing a single request type.
export const MIN_SPEED_TIMED_TYPE = 10;

export type NsaYearRow = {
  nsaId: number; name: string; population: number | null;
  n: number; // requests created in the year (category, or one type group)
  closed: number; // of those, closed so far (incl. duplicates / transfers); open = n - closed
  timed: number; withinWeek: number; // closed with a usable time / of those, within 7 days
  speedRatio: number | null; // typical close time ÷ citywide, same types (1.2 = 20% slower)
  speedTimed: number; // closed requests behind speedRatio
};

/**
 * One row per neighborhood for a calendar year: counts, % closed within a week and a
 * type-by-type close-time ratio vs. the citywide median of each type:
 *   ratio = weighted geometric mean over types of (median here + 1 h) / (city median + 1 h)
 * (+1 h keeps types closed "instantly", median 0, from dividing by zero.)
 */
export async function getNsaYearSummary(cat: CategoryId, year: number, group: string | null = null): Promise<NsaYearRow[]> {
  "use cache: remote";
  cacheLife("hours");
  return query<NsaYearRow>(
    `WITH m AS (
       SELECT nsa_id, sum(n) AS n, sum(n_closed) AS closed, sum(n_timed) AS timed,
              sum(b_lt4h + b_4_24h + b_1_2d + b_2_7d) AS wk
       FROM mv_nsa_monthly ${CAT_JOIN}
       WHERE month >= make_date($2, 1, 1) AND month < make_date($2 + 1, 1, 1) AND ${CAT_WHERE}
         AND ($3::text IS NULL OR coalesce(c.type_group, sr_type) = $3)
       GROUP BY 1
     ), city AS (
       SELECT sr_type, median_hrs FROM mv_close_time_stats WHERE nsa_id = 0 AND year = $2 AND sr_type <> '(all)'
     ), t AS (
       SELECT s.nsa_id, s.n_timed, ln((s.median_hrs + 1) / (city.median_hrs + 1)) AS log_ratio,
              least(s.n_timed, ${SPEED_WEIGHT_CAP}) AS w
       FROM mv_close_time_stats s JOIN city USING (sr_type) ${CAT_JOIN}
       WHERE s.nsa_id > 0 AND s.year = $2 AND s.n_timed >= ${SPEED_MIN_TYPE_N} AND ${CAT_WHERE}
         AND ($3::text IS NULL OR coalesce(c.type_group, sr_type) = $3)
     ), sp AS (
       SELECT nsa_id, sum(n_timed) AS timed, exp(sum(w * log_ratio) / sum(w)) AS ratio FROM t GROUP BY 1
     )
     SELECT nb.nsa_id AS "nsaId", nb.name, nb.population::int AS population,
            coalesce(m.n, 0)::int AS n, coalesce(m.closed, 0)::int AS closed, coalesce(m.timed, 0)::int AS timed, coalesce(m.wk, 0)::int AS "withinWeek",
            sp.ratio::float8 AS "speedRatio", coalesce(sp.timed, 0)::int AS "speedTimed"
     FROM neighborhoods nb LEFT JOIN m USING (nsa_id) LEFT JOIN sp USING (nsa_id)
     ORDER BY nb.name`,
    [cat, year, group],
  );
}

export type NsaMedian = { nsaId: number; timed: number; medianHrs: number }; // nsaId 0 = citywide

/**
 * Exact median close time (hours) of ONE type group, per neighborhood and citywide, for
 * requests created in `year`. Most groups have a single request type in a given year, whose
 * median is stored. Medians of several types can't be combined, so groups that mix types
 * (e.g. trash can issues) are computed from the requests themselves (a few seconds, then cached).
 */
export async function getNsaMedians(cat: CategoryId, year: number, group: string): Promise<NsaMedian[]> {
  "use cache: remote";
  cacheLife("hours");
  const types = (await query<{ t: string }>(
    `SELECT sr_type AS t FROM mv_close_time_stats ${CAT_JOIN}
     WHERE nsa_id = 0 AND year = $2 AND sr_type <> '(all)' AND ${CAT_WHERE} AND coalesce(c.type_group, sr_type) = $3`,
    [cat, year, group])).map((r) => r.t);
  if (types.length === 0) return [];
  if (types.length === 1) {
    return query<NsaMedian>(
      `SELECT nsa_id::int AS "nsaId", n_timed::int AS timed, median_hrs::float8 AS "medianHrs"
       FROM mv_close_time_stats WHERE sr_type = $1 AND year = $2 AND nsa_id IS NOT NULL`,
      [types[0], year]);
  }
  // Same "usable close time" rules as close_hrs in pipeline/dashboard_setup.py.
  const source = (table: string, nsa: string) =>
    `SELECT ${nsa} AS nsa_id, extract(epoch FROM close_date - created_date)::float8 / 3600 AS hrs
     FROM ${table}
     WHERE NOT is_deleted AND sr_type = ANY($1::text[])
       AND created_date >= make_date($2::int, 1, 1)::timestamp AT TIME ZONE 'America/New_York'
       AND created_date < make_date($2::int + 1, 1, 1)::timestamp AT TIME ZONE 'America/New_York'
       AND sr_status LIKE 'Closed%' AND sr_status NOT LIKE '%Duplicate%' AND sr_status NOT LIKE '%Transferred%'
       AND close_date >= created_date AND close_date <= now()`;
  return query<NsaMedian>(
    `SELECT (CASE WHEN grouping(nsa_id) = 1 THEN 0 ELSE nsa_id END)::int AS "nsaId", count(*)::int AS timed,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY hrs) AS "medianHrs"
     FROM (${source("requests", "nsa_id")} UNION ALL ${source("requests_no_location", "NULL::smallint")}) t
     GROUP BY GROUPING SETS ((nsa_id), ())
     HAVING grouping(nsa_id) = 1 OR nsa_id IS NOT NULL`,
    [types, year]);
}
