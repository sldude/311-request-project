"""CDC/ATSDR Social Vulnerability Index (SVI): average it per neighborhood and load it into RDS.

Input : data/raw/svi/<YEAR>/MARYLAND.csv, downloaded by hand from the CDC/ATSDR SVI site
        (Maryland, census tracts, CSV)
        2020 Census blocks (from download_acs.py) and neighborhoods.parquet
Output: table neighborhood_svi, one row per NSA plus nsa_id 0 = Baltimore (average over all its homes):
        nsa_id, svi_year, svi (overall), svi_socioeconomic, svi_household, svi_minority,
        svi_housing_transport (the four themes)

Scores run from 0 (least vulnerable) to 1 (most): a tract at 0.75 is more vulnerable than about
75% of Maryland's tracts. CDC publishes them by tract, so an NSA gets the average of its
tracts, weighted by how many of its occupied homes are in each. That is approximate: ranks
do not average exactly, and NSAs inside the same tract get the same score.
Tracts without a score are skipped. NSAs under MIN_HOUSEHOLDS occupied homes get none.

Usage:
    .venv/Scripts/python pipeline/load_svi.py
"""

import pandas as pd
from dotenv import load_dotenv

from acs_neighborhoods import MIN_HOUSEHOLDS, NSA_PATH, block_to_nsa
from load_acs import CITY, load_table
from load_db import ROOT

YEAR = 2022  # SVI release; built from ACS 2018-2022
CSV_PATH = ROOT / "data" / "raw" / "svi" / str(YEAR) / "MARYLAND.csv"
SCORES = {
    "RPL_THEMES": "svi",
    "RPL_THEME1": "svi_socioeconomic",
    "RPL_THEME2": "svi_household",
    "RPL_THEME3": "svi_minority",
    "RPL_THEME4": "svi_housing_transport",
}
NO_SCORE = -999


def main() -> None:
    load_dotenv(ROOT / ".env")
    svi = pd.read_csv(CSV_PATH, dtype={"FIPS": str, "STCNTY": str})
    svi = svi[svi["STCNTY"] == "24510"].rename(columns=SCORES).set_index("FIPS")[list(SCORES.values())]
    svi = svi.mask(svi == NO_SCORE)
    if not ((svi >= 0) & (svi <= 1) | svi.isna()).all(axis=None):
        raise SystemExit("SVI scores outside 0-1")

    blocks = block_to_nsa()
    blocks["tract"] = blocks["geoid"].str[:11]
    if not set(blocks["tract"]) <= set(svi.index):
        raise SystemExit("some 2020 Census tracts are missing from the SVI file")
    homes = blocks.groupby(["nsa_id", "tract"])["occupied_units"].sum().reset_index()
    homes = homes[homes["occupied_units"] > 0]

    ids = pd.Index(sorted(pd.read_parquet(NSA_PATH, columns=["nsa_id"])["nsa_id"]), name="nsa_id")
    total = homes.groupby("nsa_id")["occupied_units"].sum().reindex(ids, fill_value=0)
    out = pd.DataFrame({"svi_year": YEAR}, index=ids)
    for c in SCORES.values():
        h = homes.assign(score=homes["tract"].map(svi[c])).dropna(subset="score")
        w = h.groupby("nsa_id")["occupied_units"].sum()
        mean = (h["score"] * h["occupied_units"]).groupby(h["nsa_id"]).sum() / w
        out[c] = mean.reindex(ids).where(total >= MIN_HOUSEHOLDS)

    city = {"svi_year": YEAR}
    for c in SCORES.values():
        h = homes.assign(score=homes["tract"].map(svi[c])).dropna(subset="score")
        city[c] = (h["score"] * h["occupied_units"]).sum() / h["occupied_units"].sum()

    n_tracts = homes.groupby("nsa_id").size().reindex(ids, fill_value=0)[out["svi"].notna()]
    print(f"tracts      : {len(svi)} in Baltimore, {svi['svi'].isna().sum()} without a score")
    print(f"NSAs        : {out['svi'].notna().sum()} with a score; {(n_tracts == 1).sum()} of them lie in a single tract")
    print(f"overall SVI : {out['svi'].min():.2f} lowest, {out['svi'].median():.2f} middle, {out['svi'].max():.2f} highest; "
          f"Baltimore average {city['svi']:.2f}")
    city_row = pd.DataFrame(city, index=pd.Index([CITY], name="nsa_id"))
    load_table("neighborhood_svi", pd.concat([city_row, out]).reset_index())


if __name__ == "__main__":
    main()
