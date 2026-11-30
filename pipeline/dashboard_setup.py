"""Stage 9a: summary tables (materialized views) for the dashboard.

The dashboard never scans the 10.8M-row requests table for its charts. It reads
small, precomputed materialized views instead. Each view stores COUNTS at a
fine grain; rankings, percentages and year-over-year changes are computed from
them at query time.

Views (nsa_id = 0 means "all of Baltimore"; citywide rows also include the
requests without a location, which never belong to a neighborhood):

  mv_nsa_monthly       neighborhood x type x created month: counts, closed, close-time buckets
  mv_city_monthly      type x agency x created month (citywide, incl. no-location rows)
  mv_close_monthly     neighborhood/city x type x CLOSE month: how much was closed that month
  mv_ytd_yoy           neighborhood/city x type: Jan 1 - as_of this year vs same window last year
  mv_weekday_hour      neighborhood/city x year x weekday x hour (Baltimore local time)
  mv_repeat_addresses  cleaned address x neighborhood x year, addresses with 3+ requests
  mv_close_time_stats  exact median / p90 / mean close time by type (city) and by neighborhood

Rules applied everywhere:
  - deleted requests (is_deleted) are excluded
  - months, years, weekdays, hours and "Jan 1" use America/New_York local time
  - "closed" = status starts with 'Closed' (incl. Duplicate / Transferred)
  - close times use only closed requests with a valid close date (on or after
    created, not in the future) and EXCLUDE Duplicate / Transferred closures,
    which are closed almost instantly because another request handles the problem
  - close-time buckets: <4h, 4-24h, 1-2d, 2-7d, 1-2w, 2-4w, 1-3mo (90 d), >3mo

Also (admin setup only):
  sr_type_category     lookup table loaded from reference/sr_type_categories.csv (hand-reviewed):
                       category = complaint | service | city_initiated | info | admin,
                       department = the agency that handles the type, per the data's own agency
                       column ('Multiple' if no agency handles 60%+), and
                       type_group = one name for request types that were renamed over the years
                       (counts are additive, so the dashboard can sum views by group)
  requests_map_idx     index for the dashboard's live map-point query

Ownership: the views are owned by the pipeline role (PIPELINE_USER), because
Postgres only lets the owner refresh a materialized view and the daily GitHub
Actions job runs as that role. The dashboard role can only SELECT from them.

Usage (setup needs the admin user from .env):
    .venv/Scripts/python pipeline/dashboard_setup.py               # create missing views, indexes, grants
    .venv/Scripts/python pipeline/dashboard_setup.py --rebuild mv_x  # drop + recreate (after changing its SQL)
    .venv/Scripts/python pipeline/dashboard_setup.py --verify      # compare view totals to the source tables
    .venv/Scripts/python pipeline/dashboard_setup.py --refresh     # refresh all views (what Actions runs)
    .venv/Scripts/python pipeline/dashboard_setup.py --refresh --as-pipeline   # same, as PIPELINE_USER
"""

import argparse
import csv
import hashlib
import os
import time
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg import sql

ROOT = Path(__file__).resolve().parent.parent
TZ = "America/New_York"
CITY = 0                      # nsa_id used for "all of Baltimore" rows
REPEAT_MIN = 3                # mv_repeat_addresses keeps addresses with at least this many requests
DASHBOARD_TIMEOUT = "5s"      # statement_timeout for the read-only dashboard role

# --- shared SQL pieces --------------------------------------------------------

def _source(table: str, located: bool) -> str:
    nsa = "nsa_id" if located else "NULL::smallint AS nsa_id"
    return f"""
        SELECT {nsa}, {str(located).upper()} AS located,
               coalesce(sr_type, '(none)') AS sr_type, coalesce(agency, '(none)') AS agency,
               sr_status, created_date, close_date
        FROM {table}
        WHERE NOT is_deleted AND created_date IS NOT NULL"""


def base(include_no_location: bool) -> str:
    """One row per request, with the derived columns every view uses."""
    src = _source("requests", True)
    if include_no_location:
        src += "\n        UNION ALL" + _source("requests_no_location", False)
    return f"""(
    SELECT s.*,
           s.created_date AT TIME ZONE '{TZ}' AS created_local,
           s.close_date   AT TIME ZONE '{TZ}' AS close_local,
           s.sr_status LIKE 'Closed%' AS is_closed,
           -- has a usable close date (used for "closed in month X")
           (s.sr_status LIKE 'Closed%' AND s.close_date >= s.created_date
            AND s.close_date <= now()) AS has_close,
           -- hours to close; NULL when not usable for close-time stats
           CASE WHEN s.sr_status LIKE 'Closed%'
                 AND s.sr_status NOT LIKE '%Duplicate%' AND s.sr_status NOT LIKE '%Transferred%'
                 AND s.close_date >= s.created_date AND s.close_date <= now()
                THEN extract(epoch FROM s.close_date - s.created_date)::float8 / 3600 END AS close_hrs
    FROM ({src}
    ) s
) r"""


BUCKETS = [  # (column, lower hours inclusive, upper hours exclusive)
    ("b_lt4h", None, 4), ("b_4_24h", 4, 24), ("b_1_2d", 24, 48), ("b_2_7d", 48, 168),
    ("b_1_2w", 168, 336), ("b_2_4w", 336, 672), ("b_1_3mo", 672, 2160), ("b_gt3mo", 2160, None),
]


def bucket_cols() -> str:
    out = []
    for name, lo, hi in BUCKETS:
        cond = " AND ".join(c for c in [f"close_hrs >= {lo}" if lo is not None else "",
                                         f"close_hrs < {hi}" if hi is not None else ""] if c)
        out.append(f"count(*) FILTER (WHERE {cond}) AS {name}")
    return ",\n       ".join(out)


CLOSE_METRICS = f"""count(close_hrs) AS n_timed,
       {bucket_cols()},
       coalesce(sum(close_hrs), 0) AS close_hrs_sum"""

CREATED_METRICS = f"""count(*) AS n,
       count(*) FILTER (WHERE is_closed) AS n_closed,
       {CLOSE_METRICS}"""

# In GROUPING SETS queries: the set without nsa_id is the citywide row (nsa_id = 0);
# located rows outside every neighborhood (NULL nsa_id) only count toward the city.
CITY_NSA = f"CASE WHEN grouping(nsa_id) = 1 THEN {CITY} ELSE nsa_id END::smallint AS nsa_id"
CITY_HAVING = "(grouping(nsa_id) = 1 OR nsa_id IS NOT NULL)"

# --- the views: name -> (SELECT, [unique index columns], [extra index column lists]) ----------

VIEWS: dict[str, tuple[str, list[str], list[str]]] = {
    "mv_nsa_monthly": (f"""
SELECT nsa_id, sr_type, date_trunc('month', created_local)::date AS month,
       {CREATED_METRICS}
FROM {base(False)}
WHERE nsa_id IS NOT NULL
GROUP BY 1, 2, 3
ORDER BY month  -- stored in month order: "all neighborhoods, this year" reads one compact block""",
        ["nsa_id", "sr_type", "month"], ["month"]),

    "mv_city_monthly": (f"""
SELECT sr_type, agency, date_trunc('month', created_local)::date AS month,
       {CREATED_METRICS},
       count(*) FILTER (WHERE NOT located) AS n_no_location
FROM {base(True)}
GROUP BY 1, 2, 3""",
        ["sr_type", "agency", "month"], ["month"]),

    "mv_close_monthly": (f"""
SELECT {CITY_NSA}, sr_type, close_month,
       count(*) AS n_closed,
       {CLOSE_METRICS}
FROM (SELECT *, date_trunc('month', close_local)::date AS close_month
      FROM {base(True)} WHERE has_close) c
GROUP BY GROUPING SETS ((nsa_id, sr_type, close_month), (sr_type, close_month))
HAVING {CITY_HAVING}
ORDER BY close_month""",
        ["nsa_id", "sr_type", "close_month"], ["close_month"]),

    # as_of = newest request in the data (not "now"), so a few missed daily
    # updates don't make this year look artificially low.
    "mv_ytd_yoy": (f"""
WITH a AS (
    SELECT greatest((SELECT max(created_date) FROM requests),
                    (SELECT max(created_date) FROM requests_no_location)) AT TIME ZONE '{TZ}' AS t
)
SELECT {CITY_NSA}, sr_type,
       count(*) FILTER (WHERE created_local >= date_trunc('year', a.t)) AS ytd_n,
       count(*) FILTER (WHERE created_local <  date_trunc('year', a.t)
                          AND created_local <= a.t - interval '1 year') AS prev_ytd_n,
       max(a.t)::date AS as_of
FROM {base(True)} CROSS JOIN a
WHERE created_local >= date_trunc('year', a.t) - interval '1 year' AND created_local <= a.t
GROUP BY GROUPING SETS ((nsa_id, sr_type), (sr_type))
HAVING {CITY_HAVING}
   AND count(*) FILTER (WHERE created_local >= date_trunc('year', a.t)
                           OR created_local <= a.t - interval '1 year') > 0""",
        ["nsa_id", "sr_type"], []),

    "mv_weekday_hour": (f"""
SELECT {CITY_NSA}, year, dow, hour, count(*) AS n
FROM (SELECT nsa_id,
             extract(year FROM created_local)::smallint AS year,
             extract(isodow FROM created_local)::smallint AS dow,   -- 1 = Monday ... 7 = Sunday
             extract(hour FROM created_local)::smallint AS hour
      FROM {base(True)}) w
GROUP BY GROUPING SETS ((nsa_id, year, dow, hour), (year, dow, hour))
HAVING {CITY_HAVING}""",
        ["nsa_id", "year", "dow", "hour"], []),

    "mv_repeat_addresses": (f"""
SELECT street_key, nsa_id,
       extract(year FROM created_date AT TIME ZONE '{TZ}')::smallint AS year,
       count(*) AS n,
       count(DISTINCT sr_type) AS n_types,
       mode() WITHIN GROUP (ORDER BY sr_type) AS top_type,
       mode() WITHIN GROUP (ORDER BY address) AS sample_address,
       avg(longitude) AS lon, avg(latitude) AS lat,
       min(created_date) AS first_created, max(created_date) AS last_created
FROM requests
WHERE NOT is_deleted AND created_date IS NOT NULL AND street_key IS NOT NULL AND nsa_id IS NOT NULL
GROUP BY 1, 2, 3
HAVING count(*) >= {REPEAT_MIN}""",
        ["street_key", "nsa_id", "year"], ["nsa_id, year, n DESC", "year, n DESC"]),

    # Grouping sets: type x year (city), neighborhood x year (all types), year (city, all types).
    "mv_close_time_stats": (f"""
SELECT {CITY_NSA},
       CASE WHEN grouping(sr_type) = 1 THEN '(all)' ELSE sr_type END AS sr_type,
       year,
       count(*) AS n_timed,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY close_hrs) AS median_hrs,
       percentile_cont(0.9) WITHIN GROUP (ORDER BY close_hrs) AS p90_hrs,
       avg(close_hrs) AS mean_hrs
FROM (SELECT nsa_id, sr_type, extract(year FROM created_local)::smallint AS year, close_hrs
      FROM {base(True)} WHERE close_hrs IS NOT NULL) t
GROUP BY GROUPING SETS ((sr_type, year), (nsa_id, year), (year))
HAVING {CITY_HAVING}""",
        ["nsa_id", "sr_type", "year"], []),
}


# Indexes on the base tables for the dashboard's live (non-summary) queries.
BASE_INDEXES = [
    # Map points: one neighborhood + one type + a date range. INCLUDE lets Postgres
    # answer from the index alone (no reads of the 4 GB table).
    "CREATE INDEX IF NOT EXISTS requests_map_idx ON requests (nsa_id, sr_type, created_date)"
    " INCLUDE (longitude, latitude) WHERE NOT is_deleted",
]

# sr_type -> category / type_group lookup, edited by hand in reference/sr_type_categories.csv.
CATEGORY_CSV = ROOT / "reference" / "sr_type_categories.csv"
CATEGORIES = ["complaint", "service", "city_initiated", "info", "admin"]
CATEGORY_COLUMNS = ["sr_type", "category", "department", "type_group", "note"]
CATEGORY_DDL = f"""
CREATE TABLE sr_type_category (
    sr_type    text PRIMARY KEY,
    category   text NOT NULL CHECK (category IN ({', '.join(f"'{c}'" for c in CATEGORIES)})),
    department text NOT NULL,
    type_group text NOT NULL,
    note       text
)"""


def definition_tag(name: str) -> str:
    """Short hash of a view's SQL, stored as its COMMENT to detect stale definitions."""
    return "dashboard_setup.py " + hashlib.sha256(VIEWS[name][0].encode()).hexdigest()[:12]


# --- database helpers ---------------------------------------------------------

def connect(user: str, password: str) -> psycopg.Connection:
    return psycopg.connect(
        host=os.environ["PGHOST"], port=os.environ.get("PGPORT", "5432"), dbname=os.environ["PGDATABASE"],
        user=user, password=password, sslmode="require", connect_timeout=10, autocommit=True,
        # view builds run minutes with no traffic; keep the connection alive
        keepalives=1, keepalives_idle=30, keepalives_interval=10, keepalives_count=5,
    )


def view_exists(con: psycopg.Connection, name: str) -> bool:
    return con.execute("SELECT to_regclass(%s) IS NOT NULL", (f"public.{name}",)).fetchone()[0]


def size(con: psycopg.Connection, name: str) -> str:
    return con.execute("SELECT pg_size_pretty(pg_total_relation_size(%s::regclass))", (name,)).fetchone()[0]


def create_view(con: psycopg.Connection, name: str, owner: str, ro_user: str) -> None:
    select, unique_cols, extra = VIEWS[name]
    s = time.time()
    con.execute(f"CREATE MATERIALIZED VIEW {name} AS {select}\nWITH DATA")
    built = time.time() - s
    # A unique index is required for REFRESH ... CONCURRENTLY (readers keep the old data meanwhile).
    con.execute(f"CREATE UNIQUE INDEX {name}_key ON {name} ({', '.join(unique_cols)})")
    for i, cols in enumerate(extra, 1):
        con.execute(f"CREATE INDEX {name}_idx{i} ON {name} ({cols})")
    con.execute(f"ANALYZE {name}")
    con.execute(sql.SQL("COMMENT ON MATERIALIZED VIEW {} IS {}").format(
        sql.Identifier(name), sql.Literal(definition_tag(name))))
    con.execute(sql.SQL("ALTER MATERIALIZED VIEW {} OWNER TO {}").format(sql.Identifier(name), sql.Identifier(owner)))
    con.execute(sql.SQL("GRANT SELECT ON {} TO {}").format(sql.Identifier(name), sql.Identifier(ro_user)))
    rows = con.execute(f"SELECT count(*) FROM {name}").fetchone()[0]
    print(f"  created  {name:<21} {rows:>10,} rows  {size(con, name):>8}  built in {built:5.1f}s")


def load_categories(con: psycopg.Connection, ro_user: str) -> None:
    """Replace the sr_type_category table with the contents of the reviewed CSV."""
    with open(CATEGORY_CSV, newline="", encoding="utf-8") as f:
        rows = [(r["sr_type"], r["category"], r["department"], r["type_group"] or r["sr_type"], r["note"] or None)
                for r in csv.DictReader(f)]
    bad = sorted({r[1] for r in rows} - set(CATEGORIES))
    if bad:
        raise SystemExit(f"{CATEGORY_CSV.name}: unknown categories {bad}; allowed: {CATEGORIES}")
    # Small lookup: drop and recreate on every load so new columns are always picked up.
    with con.transaction():
        con.execute("DROP TABLE IF EXISTS sr_type_category")
        con.execute(CATEGORY_DDL)
        with con.cursor() as cur, cur.copy(f"COPY sr_type_category ({', '.join(CATEGORY_COLUMNS)}) "
                                           "FROM STDIN") as copy:
            for r in rows:
                copy.write_row(r)
        con.execute(sql.SQL("GRANT SELECT ON sr_type_category TO {}").format(sql.Identifier(ro_user)))
    counts = con.execute("SELECT category, count(*) FROM sr_type_category GROUP BY 1 ORDER BY 2 DESC").fetchall()
    print(f"categories  : loaded {len(rows)} types (" + ", ".join(f"{c} {n}" for c, n in counts) + ")")


def setup(rebuild: list[str]) -> None:
    owner, ro_user = os.environ["PIPELINE_USER"], os.environ["DASHBOARD_USER"]
    unknown = [n for n in rebuild if n not in VIEWS]
    if unknown:
        raise SystemExit(f"unknown view(s): {', '.join(unknown)}; choose from {', '.join(VIEWS)}")

    with connect(os.environ["PGUSER"], os.environ["PGPASSWORD"]) as con:
        if con.execute("SELECT count(*) FROM neighborhoods WHERE nsa_id = %s", (CITY,)).fetchone()[0]:
            raise SystemExit(f"nsa_id {CITY} is a real neighborhood; pick another CITY value")

        # The admin must be a member of the owner role to hand views over to it.
        if not con.execute("SELECT pg_has_role(current_user, %s, 'SET')", (owner,)).fetchone()[0]:
            con.execute(sql.SQL("GRANT {} TO CURRENT_USER").format(sql.Identifier(owner)))
            print(f"roles       : granted {owner} to {os.environ['PGUSER']} (needed to set view owner)")

        con.execute(sql.SQL("ALTER ROLE {} SET statement_timeout = {}").format(
            sql.Identifier(ro_user), sql.Literal(DASHBOARD_TIMEOUT)))
        print(f"roles       : {ro_user} statement_timeout = {DASHBOARD_TIMEOUT}")

        load_categories(con, ro_user)

        con.execute("SET maintenance_work_mem = '256MB'")
        for stmt in BASE_INDEXES:
            s = time.time()
            con.execute(stmt)
            print(f"index       : {stmt.split(' ON ')[0].split()[-1]} ready ({time.time() - s:.1f}s)")

        print("views:")
        t0 = time.time()
        for name in VIEWS:
            exists = view_exists(con, name)
            if exists and name in rebuild:
                con.execute(f"DROP MATERIALIZED VIEW {name}")
                print(f"  dropped  {name}")
                exists = False
            if not exists:
                create_view(con, name, owner, ro_user)
                continue
            comment = con.execute("SELECT obj_description(%s::regclass, 'pg_class')", (name,)).fetchone()[0]
            stale = "" if comment == definition_tag(name) else "  <- SQL CHANGED: re-run with --rebuild " + name
            print(f"  exists   {name:<21} {size(con, name):>8}{stale}")
        print(f"done in {(time.time() - t0) / 60:.1f} min")


def refresh(as_pipeline: bool) -> None:
    user = os.environ["PIPELINE_USER"] if as_pipeline else os.environ["PGUSER"]
    pw = os.environ["PIPELINE_PASSWORD"] if as_pipeline else os.environ["PGPASSWORD"]
    t0 = time.time()
    with connect(user, pw) as con:
        for name in VIEWS:
            s = time.time()
            con.execute(f"REFRESH MATERIALIZED VIEW CONCURRENTLY {name}")
            print(f"  refreshed {name:<21} {time.time() - s:6.1f}s")
    print(f"refresh     : all {len(VIEWS)} views as {user} in {(time.time() - t0) / 60:.1f} min")


def verify() -> None:
    """Totals in the views must match counts taken directly from the source tables."""
    checks = [
        ("all requests (excl. deleted)",
         "SELECT (SELECT count(*) FROM requests WHERE NOT is_deleted)"
         " + (SELECT count(*) FROM requests_no_location WHERE NOT is_deleted)",
         ["SELECT sum(n) FROM mv_city_monthly",
          f"SELECT sum(n) FROM mv_weekday_hour WHERE nsa_id = {CITY}"]),
        ("requests in a neighborhood",
         "SELECT count(*) FROM requests WHERE NOT is_deleted AND nsa_id IS NOT NULL",
         ["SELECT sum(n) FROM mv_nsa_monthly",
          f"SELECT sum(n) FROM mv_weekday_hour WHERE nsa_id <> {CITY}"]),
        ("no-location requests",
         "SELECT count(*) FROM requests_no_location WHERE NOT is_deleted",
         ["SELECT sum(n_no_location) FROM mv_city_monthly"]),
        ("closed with usable close date",
         f"SELECT count(*) FROM {base(True)} WHERE has_close",
         [f"SELECT sum(n_closed) FROM mv_close_monthly WHERE nsa_id = {CITY}"]),
        ("timed closes (excl. dup/transfer)",
         f"SELECT count(*) FROM {base(True)} WHERE close_hrs IS NOT NULL",
         ["SELECT sum(n_timed) FROM mv_city_monthly",
          f"SELECT sum(n_timed) FROM mv_close_time_stats WHERE nsa_id = {CITY} AND sr_type = '(all)'"]),
    ]
    bucket_sum = " + ".join(b for b, _, _ in BUCKETS)
    ok = True
    with connect(os.environ["PGUSER"], os.environ["PGPASSWORD"]) as con:
        for label, truth_sql, view_sqls in checks:
            truth = con.execute(truth_sql).fetchone()[0]
            for vs in view_sqls:
                got = con.execute(vs).fetchone()[0]
                flag = "OK" if got == truth else "MISMATCH"
                ok &= got == truth
                print(f"  {label:<36} {truth:>11,}  vs {got:>11,} {flag}  ({vs.split('FROM ')[1]})")
        for v in ["mv_nsa_monthly", "mv_city_monthly", "mv_close_monthly"]:
            bad = con.execute(f"SELECT count(*) FROM {v} WHERE {bucket_sum} <> n_timed").fetchone()[0]
            ok &= bad == 0
            print(f"  buckets add up to n_timed in {v:<17} {'OK' if bad == 0 else f'{bad} rows MISMATCH'}")
        ytd = con.execute(f"SELECT as_of, sum(ytd_n), sum(prev_ytd_n) FROM mv_ytd_yoy WHERE nsa_id = {CITY} "
                          "GROUP BY as_of").fetchall()
        for as_of, cur, prev in ytd:
            print(f"  year-to-date as of {as_of}: {cur:,} requests vs {prev:,} same window last year "
                  f"({(cur - prev) / prev:+.1%})")
        # New types appear over time (from the API); they need a row in the CSV.
        missing = con.execute("SELECT DISTINCT sr_type FROM mv_city_monthly "
                              "EXCEPT SELECT sr_type FROM sr_type_category ORDER BY 1").fetchall()
        print(f"  request types without a category: {len(missing)}"
              + (" -> add to reference/sr_type_categories.csv: " + "; ".join(r[0] for r in missing)
                 if missing else ""))

    # The dashboard role can read the views but not refresh them.
    ro_user = os.environ["DASHBOARD_USER"]
    with connect(ro_user, os.environ["DASHBOARD_PASSWORD"]) as ro:
        for name in VIEWS:
            ro.execute(f"SELECT 1 FROM {name} LIMIT 1")
        print(f"  {ro_user} can SELECT from all {len(VIEWS)} views")
        try:
            ro.execute("REFRESH MATERIALIZED VIEW mv_ytd_yoy")
        except psycopg.errors.InsufficientPrivilege:
            print(f"  {ro_user} cannot refresh views (expected)")
        else:
            ok = False
            print(f"  {ro_user} WAS able to refresh a view; it should be read-only")
    print("verify      :", "all checks passed" if ok else "SOME CHECKS FAILED")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--rebuild", nargs="+", default=[], metavar="VIEW", help="drop and recreate these views")
    parser.add_argument("--refresh", action="store_true", help="refresh all views (CONCURRENTLY)")
    parser.add_argument("--as-pipeline", action="store_true", help="with --refresh: connect as PIPELINE_USER")
    parser.add_argument("--verify", action="store_true", help="compare view totals to the source tables")
    args = parser.parse_args()
    load_dotenv(ROOT / ".env")

    if args.refresh:
        refresh(args.as_pipeline)
    elif args.verify:
        verify()
    else:
        setup(args.rebuild)


if __name__ == "__main__":
    main()
