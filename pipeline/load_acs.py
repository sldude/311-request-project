"""ACS step 3: load the neighborhood ACS estimates into RDS PostgreSQL.

Input : data/interim/neighborhood_acs.parquet (from acs_neighborhoods.py)
Output: table neighborhood_acs, one row per NSA plus nsa_id 0 = Baltimore. Columns are described in
        acs_neighborhoods.py. All 13 measures are loaded; the dashboard picks which to show.

The table is dropped and rebuilt in one transaction, so the dashboard sees either the old
figures or the new ones, and a failed run changes nothing. No other table is touched.
nsa_id has no foreign key: load_db.py --replace drops neighborhoods with CASCADE, which would
silently remove it. This script checks that the ids match on every load instead.

Run after acs_neighborhoods.py, about once a year.

Usage:
    .venv/Scripts/python pipeline/load_acs.py
"""

import os

import pandas as pd
from dotenv import load_dotenv
from psycopg import sql

from load_db import INTERIM, ROOT, connect

CITY = 0  # nsa_id of a Baltimore-wide row


def column_type(name: str) -> str:
    if name == "nsa_id":
        return "smallint PRIMARY KEY"
    if name.endswith("_year"):
        return "smallint NOT NULL"
    return "boolean NOT NULL" if name.endswith("_ok") else "double precision"


def load_table(name: str, df: pd.DataFrame) -> None:
    """Replace table `name` with df (one row per NSA, optionally CITY). Also used by load_svi.py."""
    # NaN -> NULL; .item() turns numpy values into plain Python ones
    rows = [tuple(None if pd.isna(v) else getattr(v, "item", lambda v=v: v)() for v in r)
            for r in df.itertuples(index=False, name=None)]
    table = sql.Identifier(name)
    columns = sql.SQL(", ").join(sql.SQL("{} " + column_type(c)).format(sql.Identifier(c)) for c in df.columns)
    insert = sql.SQL("INSERT INTO {} VALUES ({})").format(table, sql.SQL(", ").join([sql.Placeholder()] * len(df.columns)))

    with connect() as con:
        ids = {r[0] for r in con.execute("SELECT nsa_id FROM neighborhoods")}
        if ids != set(df["nsa_id"]) - {CITY}:
            raise SystemExit("nsa_id values differ from the neighborhoods table; nothing was changed")
        with con.transaction():
            con.execute(sql.SQL("DROP TABLE IF EXISTS {}").format(table))
            con.execute(sql.SQL("CREATE TABLE {} ({})").format(table, columns))
            with con.cursor() as cur:
                cur.executemany(insert, rows)
            con.execute(sql.SQL("GRANT SELECT ON {} TO {}").format(table, sql.Identifier(os.environ["DASHBOARD_USER"])))
        con.execute(sql.SQL("ANALYZE {}").format(table))
    print(f"loaded      : {len(rows)} rows, {len(df.columns)} columns -> {name}")

    # Read everything back with the dashboard's own login and compare it with what was sent.
    with connect(os.environ["DASHBOARD_USER"], os.environ["DASHBOARD_PASSWORD"]) as ro:
        cur = ro.execute(sql.SQL("SELECT * FROM {} ORDER BY nsa_id").format(table))
        back = pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description])
    pd.testing.assert_frame_equal(back, df.sort_values("nsa_id").reset_index(drop=True), check_dtype=False)
    print(f"read check  : {os.environ['DASHBOARD_USER']} reads it, and every value matches")


def main() -> None:
    load_dotenv(ROOT / ".env")
    load_table("neighborhood_acs", pd.read_parquet(INTERIM / "neighborhood_acs.parquet"))


if __name__ == "__main__":
    main()
