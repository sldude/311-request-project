// Search page + single-request page. Unlike the other pages, these read the full
// request tables (10.8M located + 2.3M without a location), so every query is
// narrowed by an index: request number (primary key), address (trigram index on
// street_key), neighborhood (requests_map_idx) or type (requests_sr_type_idx),
// and returns at most PAGE_SIZE rows, newest first, with keyset paging.
// Times are shown in Baltimore local time.
import "server-only";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";

export const PAGE_SIZE = 50;
const TZ = "America/New_York";
const LOCAL = (col: string) => `to_char(${col} AT TIME ZONE '${TZ}', 'YYYY-MM-DD HH24:MI')`;

export type SearchFilters = {
  number: string | null; // normalized "YY-NNNNNNNN"
  address: string | null; // one exact street_key, picked from getAddressSuggestions
  group: string | null; // type group (or a plain sr_type)
  nsa: number | null;
  status: "open" | "closed" | null;
  from: string | null; // YYYY-MM-DD, Baltimore local, inclusive
  to: string | null; // YYYY-MM-DD, inclusive
  before: { created: string; num: string } | null; // keyset: rows older than this one
};

/** At least one indexed filter is needed; status and dates alone would scan too much. */
export const isNarrow = (f: SearchFilters) => !!(f.number || f.address || f.group || f.nsa);

export type ResultRow = {
  num: string; type: string; group: string; address: string | null;
  nsaId: number | null; nsaName: string | null;
  created: string; // local "YYYY-MM-DD HH:MI"
  createdUtc: string; // exact timestamptz text, for the "older results" link
  status: string | null;
  closeHrs: number | null; // only for usable closures (same rule as the summary views)
};

const CLOSE_HRS = `CASE WHEN r.sr_status LIKE 'Closed%' AND r.sr_status NOT LIKE '%Duplicate%'
  AND r.sr_status NOT LIKE '%Transferred%' AND r.close_date >= r.created_date AND r.close_date <= now()
  THEN extract(epoch FROM r.close_date - r.created_date) / 3600 END`;

export async function searchRequests(f: SearchFilters): Promise<{ rows: ResultRow[]; more: boolean }> {
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where: string[] = ["NOT r.is_deleted", "r.created_date IS NOT NULL"];
  if (f.number) where.push(`r.service_request_num = ${p(f.number)}`);
  if (f.address) where.push(`r.street_key = ${p(f.address)}`);
  // A type group can hold several renamed sr_types: search each one separately
  // (newest LIMIT rows via requests_type_created_idx) and merge, see part() below.
  const g = f.group ? p(f.group) : null;
  if (f.status === "open") where.push("r.sr_status NOT LIKE 'Closed%'");
  if (f.status === "closed") where.push("r.sr_status LIKE 'Closed%'");
  if (f.from) where.push(`r.created_date >= (${p(f.from)}::date)::timestamp AT TIME ZONE '${TZ}'`);
  if (f.to) where.push(`r.created_date < (${p(f.to)}::date + 1)::timestamp AT TIME ZONE '${TZ}'`);
  if (f.before) {
    where.push(`(r.created_date, r.service_request_num) < (${p(f.before.created)}::timestamptz, ${p(f.before.num)})`);
  }
  const nsaCond = f.nsa ? ` AND r.nsa_id = ${p(f.nsa)}` : "";
  const limit = PAGE_SIZE + 1; // one extra row tells us whether there is another page

  const part = (table: string, located: boolean) => g === null ? inner(table, located, "") : `(
    SELECT x.* FROM (SELECT sr_type FROM sr_type_category WHERE type_group = ${g} UNION SELECT ${g}::text) t
    CROSS JOIN LATERAL ${inner(table, located, " AND r.sr_type = t.sr_type")} x
    ORDER BY x.sort_ts DESC, x.num DESC
    LIMIT ${limit})`;

  const inner = (table: string, located: boolean, typeCond: string) => `(
    SELECT r.service_request_num AS num, r.sr_type AS type, coalesce(c.type_group, r.sr_type) AS "group",
           r.address, ${located ? "r.nsa_id" : "NULL::smallint"} AS "nsaId", ${located ? "nb.name" : "NULL"} AS "nsaName",
           ${LOCAL("r.created_date")} AS created, r.created_date::text AS "createdUtc",
           r.created_date AS sort_ts, r.sr_status AS status, (${CLOSE_HRS})::float8 AS "closeHrs"
    FROM ${table} r
    LEFT JOIN sr_type_category c USING (sr_type)
    ${located ? "LEFT JOIN neighborhoods nb USING (nsa_id)" : ""}
    WHERE ${where.join(" AND ")}${located ? nsaCond : ""}${typeCond}
    ORDER BY r.created_date DESC, r.service_request_num DESC
    LIMIT ${limit})`;

  // Requests without a location have no neighborhood, so a neighborhood filter skips them.
  const sql = f.nsa
    ? part("requests", true)
    : `SELECT * FROM (${part("requests", true)} UNION ALL ${part("requests_no_location", false)}) u
       ORDER BY sort_ts DESC, num DESC LIMIT ${limit}`;
  const rows = await query<ResultRow & { sort_ts?: unknown }>(sql, params);
  for (const r of rows) delete r.sort_ts;
  return { rows: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

export const SUGGESTION_LIMIT = 30;

export type AddressSuggestion = {
  key: string; // street_key, passed back as ?addr=
  sample: string | null; // the address as most often written
  n: number; open: number;
  last: string; // local date of the newest request, YYYY-MM-DD
  nsaId: number | null; nsaName: string | null;
  total: number; // how many addresses matched in all (before the limit)
};

/**
 * Step 1 of an address search: addresses whose cleaned form contains `text`
 * (already normalized), busiest first. Reads only mv_addresses (trigram index),
 * never the request tables. A key can be in both the history and current parts,
 * so counts are summed per key. `nsa` keeps addresses usually in that neighborhood.
 */
export async function getAddressSuggestions(text: string, nsa: number | null): Promise<AddressSuggestion[]> {
  "use cache";
  cacheLife("hours");
  return query<AddressSuggestion>(
    `WITH m AS (
       SELECT street_key AS key, sum(n)::int AS n, sum(n_open)::int AS open, max(last_created) AS last_ts,
              (array_agg(sample_address ORDER BY n DESC))[1] AS sample,
              (array_agg(nsa_id ORDER BY n DESC) FILTER (WHERE nsa_id IS NOT NULL))[1] AS nsa_id
       FROM mv_addresses
       WHERE street_key LIKE $1
       GROUP BY street_key
     )
     SELECT m.key, m.sample, m.n, m.open, to_char(m.last_ts AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS last,
            m.nsa_id::int AS "nsaId", nb.name AS "nsaName", count(*) OVER ()::int AS total
     FROM m LEFT JOIN neighborhoods nb USING (nsa_id)
     WHERE $2::int IS NULL OR m.nsa_id = $2
     ORDER BY (m.key = $3) DESC, m.n DESC, m.key
     LIMIT ${SUGGESTION_LIMIT}`,
    [`%${text}%`, nsa, text],
  );
}

/** Type groups for the dropdown (all categories), alphabetical. */
export async function getTypeGroups(): Promise<string[]> {
  "use cache: remote";
  cacheLife("days");
  const rows = await query<{ g: string }>("SELECT DISTINCT type_group AS g FROM sr_type_category ORDER BY 1");
  return rows.map((r) => r.g);
}

export type RequestDetail = {
  num: string; recordId: string | null; type: string; group: string; category: string | null; department: string | null;
  method: string | null; status: string | null; agency: string | null;
  lastActivity: string | null; outcome: string | null;
  created: string | null; statusDate: string | null; due: string | null; closed: string | null; lastActivityDate: string | null;
  closeHrs: number | null;
  address: string | null; zip: string | null; neighborhoodText: string | null;
  councilDistrict: number | null; policeDistrict: string | null; policePost: string | null;
  nsaId: number | null; nsaName: string | null; lat: number | null; lon: number | null;
  locationSource: string | null; tsSuspect: boolean; isDeleted: boolean; source: string | null;
};

/** One request by number, from whichever table holds it. */
export async function getRequest(num: string): Promise<RequestDetail | undefined> {
  "use cache";
  cacheLife("minutes");
  const cols = (located: boolean) => `
    r.service_request_num AS num, r.sr_record_id AS "recordId", r.sr_type AS type,
    coalesce(c.type_group, r.sr_type) AS "group", c.category, c.department,
    r.method_received AS method, r.sr_status AS status, r.agency,
    r.last_activity AS "lastActivity", r.outcome,
    ${LOCAL("r.created_date")} AS created, ${LOCAL("r.status_date")} AS "statusDate", ${LOCAL("r.due_date")} AS due,
    ${LOCAL("r.close_date")} AS closed, ${LOCAL("r.last_activity_date")} AS "lastActivityDate",
    (${CLOSE_HRS})::float8 AS "closeHrs",
    r.address, r.zip_code AS zip, r.neighborhood AS "neighborhoodText",
    r.council_district::int AS "councilDistrict", r.police_district AS "policeDistrict", r.police_post AS "policePost",
    ${located ? `r.nsa_id::int AS "nsaId", nb.name AS "nsaName", r.latitude AS lat, r.longitude AS lon, r.location_source AS "locationSource"`
      : `NULL::int AS "nsaId", NULL AS "nsaName", NULL::float8 AS lat, NULL::float8 AS lon, NULL AS "locationSource"`},
    r.ts_suspect AS "tsSuspect", r.is_deleted AS "isDeleted", r.source_file AS source`;
  const [row] = await query<RequestDetail>(
    `SELECT ${cols(true)} FROM requests r LEFT JOIN sr_type_category c USING (sr_type)
       LEFT JOIN neighborhoods nb USING (nsa_id) WHERE r.service_request_num = $1
     UNION ALL
     SELECT ${cols(false)} FROM requests_no_location r LEFT JOIN sr_type_category c USING (sr_type)
       WHERE r.service_request_num = $1`,
    [num],
  );
  return row;
}
