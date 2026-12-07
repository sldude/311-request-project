"""ACS step 1: download census data for the Equity page.

Downloads, for Baltimore City (state 24, county 510):
  - ACS 5-year Detailed Tables (TABLES below) by block group, plus the same tables
    for the whole city, used to check the block group figures
  - 2020 Census housing units (all / occupied) and population by block: the weights used in the next
    step to split block groups that cross neighborhood lines
  - 2020 block boundaries (TIGER/Line), which say where those homes are

Outputs (data/raw/acs/<YEAR>/, not in git):
    <table>_bg.csv, <table>_city.csv   estimates (..E) and margins of error (..M)
    variables.csv                      what each column means
    blocks_2020.csv                    housing units (all / occupied) + population per block
    tl_2020_24510_tabblock20.zip       block boundaries

Checks: every table must have values at block group level, and its block group
totals must add up to (about) the published city total. Tables that fail are listed.

Needs CENSUS_API_KEY in .env. The key is never printed or saved with the data.
Run about once a year: change YEAR when a new 5-year release comes out.

Usage:
    .venv/Scripts/python pipeline/download_acs.py
"""

import os
from pathlib import Path

import pandas as pd
import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
YEAR = 2024  # last year of the 5-year period: 2024 = 2020-2024
OUT = ROOT / "data" / "raw" / "acs" / str(YEAR)
API = "https://api.census.gov/data"
STATE, COUNTY = "24", "510"  # Baltimore City
TIGER_URL = ("https://www2.census.gov/geo/tiger/TIGER2020PL/STATE/24_MARYLAND/24510/"
             "tl_2020_24510_tabblock20.zip")

TABLES = {
    "B19001": "household income brackets",
    "C17002": "income relative to poverty line",
    "B22010": "SNAP",
    "B23025": "employment status",
    "B25070": "rent as % of income",
    "B25034": "year built",
    "B25075": "home value brackets",
    "B25014": "people per room",
    "B28002": "internet",
    "B25044": "vehicles",
    "C16002": "limited-English households",
    "B15003": "education (25+)",
    "B27010": "health insurance",
}


def get(url: str, params: dict | None = None) -> requests.Response:
    """GET with errors that never contain the API key (requests puts the full URL in its own)."""
    try:
        r = requests.get(url, params=params, timeout=120)
    except requests.RequestException as e:
        raise RuntimeError(f"{url}: {type(e).__name__}") from None
    if r.status_code != 200:
        text = r.text[:300].replace(os.environ["CENSUS_API_KEY"], "<key>")
        raise RuntimeError(f"{url}: HTTP {r.status_code} {text}")
    return r


def get_table(dataset: str, variables: str, geo: dict) -> pd.DataFrame:
    """One Census API query as a table of strings (ids keep their leading zeros)."""
    r = get(f"{API}/{dataset}", {"get": variables, **geo, "key": os.environ["CENSUS_API_KEY"]})
    try:
        rows = r.json()
    except ValueError:  # a bad or inactive key returns an HTML page with status 200
        raise RuntimeError(f"{dataset} {variables}: reply is not JSON; is CENSUS_API_KEY valid and activated?") from None
    df = pd.DataFrame(rows[1:], columns=rows[0])
    return df.loc[:, ~df.columns.duplicated()]


def save(df: pd.DataFrame, name: str) -> None:
    tmp = OUT / f"{name}.tmp"
    df.to_csv(tmp, index=False)
    tmp.replace(OUT / name)


def download_tables() -> list[str]:
    dataset = f"{YEAR}/acs/acs5"
    in_city = {"in": f"state:{STATE} county:{COUNTY}"}
    labels, failed = [], []
    print(f"ACS {YEAR - 4}-{YEAR} 5-year\n{'table':8}{'block groups':>13}{'no value':>10}{'sum':>10}{'city':>10}{'diff':>8}")
    for table, what in TABLES.items():
        variables = get(f"{API}/{dataset}/groups/{table}.json").json()["variables"]
        labels += [{"table": table, "variable": v, "label": d["label"]}
                   for v, d in variables.items() if v.startswith(table) and v.endswith("E")]

        bg = get_table(dataset, f"group({table})", {"for": "block group:*", **in_city})
        city = get_table(dataset, f"group({table})", {"for": f"county:{COUNTY}", "in": f"state:{STATE}"})
        save(bg, f"{table}_bg.csv")
        save(city, f"{table}_city.csv")

        # Every estimate column, not just the total: a table can have totals but empty detail.
        est = [c for c in bg.columns if c.startswith(f"{table}_") and c.endswith("E")]
        values = bg[est].apply(pd.to_numeric)
        n_missing = int((values.isna() | (values < 0)).any(axis=1).sum())  # negative = Census "no value" code
        total, city_total = values[f"{table}_001E"].sum(), float(city[f"{table}_001E"].iloc[0])
        diff = total / city_total - 1
        ok = n_missing == 0 and abs(diff) < 0.01
        if not ok:
            failed.append(table)
        print(f"{table:8}{len(bg):>13,}{n_missing:>10,}{total:>10,.0f}{city_total:>10,.0f}{diff:>8.2%}"
              f"  {what}{'' if ok else '  <-- CHECK'}")
    save(pd.DataFrame(labels).sort_values("variable"), "variables.csv")
    return failed


def download_blocks() -> None:
    blocks = get_table("2020/dec/pl", "H1_001N,H1_002N,P1_001N",
                       {"for": "block:*", "in": f"state:{STATE} county:{COUNTY}"})
    blocks["geoid"] = blocks["state"] + blocks["county"] + blocks["tract"] + blocks["block"]
    blocks = blocks.rename(columns={"H1_001N": "housing_units", "H1_002N": "occupied_units", "P1_001N": "population"})
    counts = ["housing_units", "occupied_units", "population"]
    blocks = blocks[["geoid", *counts]].astype({c: int for c in counts})
    save(blocks, "blocks_2020.csv")

    zip_path = OUT / TIGER_URL.rsplit("/", 1)[1]
    tmp = zip_path.with_suffix(".zip.tmp")
    tmp.write_bytes(get(TIGER_URL).content)
    tmp.replace(zip_path)

    import geopandas as gpd
    shapes = gpd.read_file(zip_path)
    print(f"\n2020 blocks : {len(blocks):,} with {blocks['housing_units'].sum():,} homes, "
          f"{blocks['population'].sum():,} residents")
    if set(shapes["GEOID20"]) != set(blocks["geoid"]):
        raise RuntimeError("block boundaries and block counts do not cover the same blocks")
    print("boundaries  : one shape for every block")

    # ACS block group ids must be the 2020 ones, or the weights will not line up.
    bg = pd.read_csv(OUT / f"{next(iter(TABLES))}_bg.csv", dtype=str)
    acs_ids = set(bg["state"] + bg["county"] + bg["tract"] + bg["block group"])
    if acs_ids != set(blocks["geoid"].str[:12]):
        raise RuntimeError("ACS block groups do not match the 2020 Census block groups")
    print(f"block groups: all {len(acs_ids):,} match the 2020 Census")


def main() -> None:
    load_dotenv(ROOT / ".env")
    if not os.environ.get("CENSUS_API_KEY"):
        raise SystemExit("CENSUS_API_KEY is missing from .env")
    OUT.mkdir(parents=True, exist_ok=True)
    failed = download_tables()
    download_blocks()
    print(f"\nsaved to {OUT.relative_to(ROOT)}")
    if failed:
        raise SystemExit(f"tables to check: {', '.join(failed)}")


if __name__ == "__main__":
    main()
