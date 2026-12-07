"""ACS step 2: turn block group data into one row per neighborhood (NSA).

Inputs : data/raw/acs/<YEAR>/ (from download_acs.py)
         data/interim/neighborhoods.parquet (from spatial_join.py)
Output : data/interim/neighborhood_acs.parquet, one row per NSA plus nsa_id 0 = Baltimore:
         nsa_id, acs_year, acs_households, and for each measure
         <measure> (value), <measure>_moe (90% margin of error), <measure>_ok (steady
         enough to map). Shares are 0-1; median_income and home_value are dollars.

How a block group is split between neighborhoods:
  1. Each 2020 Census block goes to the NSA it overlaps most. Blocks are tiny, and
     over 96% of homes are in blocks at least 95% inside one NSA.
  2. A block group's counts are divided by where its homes are: if 70% of them are in
     NSA A, A gets 70% of every count. Occupied homes are used, except for year
     built, which covers all homes. A block group without homes uses its residents.
  This assumes households are alike throughout a block group.

Shares are computed from the added-up counts, never by averaging percentages. Medians
are estimated from the added-up brackets (linear within a bracket). Margins of error
follow the Census Bureau's approximation formulas for sums and shares; they do not
include the error from splitting block groups.

Not shown on the map (_ok = false): margin over MAX_MOE_SHARE points for a share, or over
MAX_MOE_MEDIAN of the value for a median. NSAs under MIN_HOUSEHOLDS households (campuses,
the jail) get no values at all. A median in the open-ended top bracket is stored as that
bracket's lower edge with no margin: read 200000 as "$200,000 or more".

Usage:
    .venv/Scripts/python pipeline/acs_neighborhoods.py
"""

import geopandas as gpd
import numpy as np
import pandas as pd

from download_acs import OUT as RAW, ROOT, YEAR

NSA_PATH = ROOT / "data" / "interim" / "neighborhoods.parquet"
OUT_PATH = ROOT / "data" / "interim" / "neighborhood_acs.parquet"
MIN_HOUSEHOLDS = 100
MAX_MOE_SHARE = 0.15
MAX_MOE_MEDIAN = 0.50
FEET = 2248  # Maryland State Plane, so areas are real areas

# measure: (table, columns counted, column for the total, columns taken out of the total)
SHARES = {
    "poverty": ("C17002", [2, 3], 1, []),                  # income below the poverty line
    "snap": ("B22010", [2], 1, []),
    "unemployed": ("B23025", [5], 3, []),                  # of the civilian labor force
    "rent_burdened": ("B25070", [7, 8, 9, 10], 1, [11]),   # 30%+ of income; 11 = not computed
    "pre_1940": ("B25034", [11], 1, []),
    "overcrowded": ("B25014", [5, 6, 7, 11, 12, 13], 1, []),  # more than 1 person per room
    "no_internet": ("B28002", [13], 1, []),
    "no_vehicle": ("B25044", [3, 10], 1, []),
    "limited_english": ("C16002", [4, 7, 10, 13], 1, []),
    "bachelors": ("B15003", [22, 23, 24, 25], 1, []),      # of adults 25+
    "uninsured": ("B27010", [17, 33, 50, 66], 1, []),
}
# measure: (table, lower edge of each bracket, starting at column 2). The last is open-ended.
MEDIANS = {
    "median_income": ("B19001", [0, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 100, 125, 150, 200]),
    "home_value": ("B25075", [0, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200,
                              250, 300, 400, 500, 750, 1000, 1500, 2000]),
}  # thousands of dollars


def block_to_nsa() -> pd.DataFrame:
    """Every 2020 block with its counts and the NSA it overlaps most."""
    blocks = gpd.read_file(RAW / "tl_2020_24510_tabblock20.zip")[["GEOID20", "geometry"]].to_crs(FEET)
    blocks = blocks.rename(columns={"GEOID20": "geoid"})
    nsa = gpd.read_parquet(NSA_PATH)[["nsa_id", "geometry"]].to_crs(FEET)
    parts = gpd.overlay(blocks, nsa, how="intersection", keep_geom_type=True)
    parts["area"] = parts.area
    best = parts.sort_values("area").drop_duplicates("geoid", keep="last")[["geoid", "nsa_id"]]
    counts = pd.read_csv(RAW / "blocks_2020.csv", dtype={"geoid": str})
    out = counts.merge(best, on="geoid", how="left")
    lost = out.loc[out["nsa_id"].isna(), ["housing_units", "population"]].sum()
    if lost.any():
        raise RuntimeError(f"blocks outside every NSA hold {lost.to_dict()}")
    out = out.dropna(subset="nsa_id").astype({"nsa_id": int})
    out["bg"] = out["geoid"].str[:12]
    return out


def split_weights(blocks: pd.DataFrame, column: str, nsa_ids: pd.Index, bgs: pd.Index) -> np.ndarray:
    """Matrix NSA x block group: share of the block group that belongs to the NSA (columns sum to 1)."""
    def matrix(col: str) -> pd.DataFrame:
        m = blocks.pivot_table(index="nsa_id", columns="bg", values=col, aggfunc="sum", fill_value=0)
        return m.reindex(index=nsa_ids, columns=bgs, fill_value=0).astype(float)

    m, people = matrix(column), matrix("population")
    empty = m.columns[m.sum() == 0]
    m[empty] = people[empty]
    return (m / m.sum().replace(0, np.nan)).fillna(0).to_numpy()


def read_table(table: str, bgs: pd.Index | None = None, where: str = "bg") -> tuple[np.ndarray, np.ndarray]:
    """Estimates and margins of error as arrays (row, column number); column 0 is unused."""
    df = pd.read_csv(RAW / f"{table}_{where}.csv", dtype={c: str for c in ("state", "county", "tract", "block group")})
    if bgs is not None:
        df = df.set_index(df["state"] + df["county"] + df["tract"] + df["block group"]).loc[bgs]
    n = sum(c.startswith(f"{table}_") and c.endswith("E") and c[-4:-1].isdigit() for c in df.columns)
    est, moe = (np.column_stack([np.zeros(len(df))] + [df[f"{table}_{i:03d}{s}"] for i in range(1, n + 1)]) for s in "EM")
    # Negative margins are codes; they appear where the figure is controlled to a known total (no sampling error).
    return est, np.where(moe < 0, 0, moe)


def add_up(w: np.ndarray, est: np.ndarray, moe: np.ndarray, cols: list[int]) -> tuple[np.ndarray, np.ndarray]:
    """Sum of columns over each NSA's block groups, with its margin of error.

    Zero estimates all carry the same fixed margin, so counting each one would overstate
    the error. The Census Bureau's advice is to count only the largest of them once.
    """
    e, m = est[:, cols], moe[:, cols]
    total = w @ e.sum(axis=1)
    var = (w ** 2) @ np.where(e > 0, m ** 2, 0).sum(axis=1)
    largest_zero = (w * np.where(e == 0, m, 0).max(axis=1)).max(axis=1)
    return total, np.sqrt(var + largest_zero ** 2)


def share(num, num_moe, den, den_moe) -> tuple[np.ndarray, np.ndarray]:
    with np.errstate(divide="ignore", invalid="ignore"):
        p = num / den
        inside = num_moe ** 2 - p ** 2 * den_moe ** 2
        inside = np.where(inside < 0, num_moe ** 2 + p ** 2 * den_moe ** 2, inside)  # Census fallback
        moe = np.sqrt(inside) / den
    ok = den > 0
    return np.where(ok, p, np.nan), np.where(ok, moe, np.nan)


def bracket_value(counts: np.ndarray, edges: np.ndarray, p: float) -> float:
    """Dollar value below which a share p of the households fall."""
    cum = np.concatenate([[0], np.cumsum(counts)])
    target = p * cum[-1]
    i = min(int(np.searchsorted(cum, target, side="left")) - 1, len(counts) - 1)
    i = max(i, 0)
    if i == len(counts) - 1 or counts[i] == 0:  # open-ended top bracket: report its lower edge
        return edges[i]
    return edges[i] + (edges[i + 1] - edges[i]) * (target - cum[i]) / counts[i]


def median(w: np.ndarray, est: np.ndarray, moe: np.ndarray, edges: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Median from brackets, its margin, and whether it is steady enough to map.

    Margin: how far the 50% point moves given the error in 'share below the median'. If the
    upper side reaches the open-ended top bracket its distance is unknown, so use the lower side.
    """
    n = len(edges)
    if est.shape[1] != n + 2:
        raise RuntimeError(f"expected {n} brackets, table has {est.shape[1] - 2}")
    counts = w @ est[:, 2:]
    total, total_moe = add_up(w, est, moe, [1])
    value, margin = np.full(len(w), np.nan), np.full(len(w), np.nan)
    ok = np.zeros(len(w), dtype=bool)
    for k in np.flatnonzero(total > 0):
        value[k] = bracket_value(counts[k], edges, 0.5)
        upto = int(np.searchsorted(edges, value[k], side="right"))  # brackets up to the one holding the median
        num, num_moe = add_up(w[[k]], est, moe, list(range(2, 2 + upto)))
        _, p_moe = share(num, num_moe, total[[k]], total_moe[[k]])
        d = min(float(p_moe[0]), 0.49)
        low, high = (bracket_value(counts[k], edges, 0.5 + x) for x in (-d, d))
        size = value[k] - low if high >= edges[-1] else (high - low) / 2
        ok[k] = size <= MAX_MOE_MEDIAN * value[k]
        if value[k] < edges[-1]:
            margin[k] = size
    return value, margin, ok


def compute(w_occ: np.ndarray, w_all: np.ndarray, bgs: pd.Index | None, where: str = "bg") -> pd.DataFrame:
    out = {}
    for name, (table, edges) in MEDIANS.items():
        est, moe = read_table(table, bgs, where)
        out[name], out[f"{name}_moe"], out[f"{name}_ok"] = median(w_occ, est, moe, np.array(edges) * 1000.0)
    for name, (table, cols, den, minus) in SHARES.items():
        est, moe = read_table(table, bgs, where)
        w = w_all if table == "B25034" else w_occ
        num, num_moe = add_up(w, est, moe, cols)
        total, total_moe = add_up(w, est, moe, [den])
        if minus:
            less, less_moe = add_up(w, est, moe, minus)
            total, total_moe = total - less, np.sqrt(total_moe ** 2 + less_moe ** 2)
        out[name], out[f"{name}_moe"] = share(num, num_moe, total, total_moe)
        out[f"{name}_ok"] = out[f"{name}_moe"] <= MAX_MOE_SHARE  # false when there is no value
    return pd.DataFrame(out)


def main() -> None:
    nsa = gpd.read_parquet(NSA_PATH).set_index("nsa_id").sort_index()
    blocks = block_to_nsa()
    bgs = pd.Index(sorted(blocks["bg"].unique()))
    w_occ = split_weights(blocks, "occupied_units", nsa.index, bgs)
    w_all = split_weights(blocks, "housing_units", nsa.index, bgs)

    df = compute(w_occ, w_all, bgs)
    df.insert(0, "nsa_id", nsa.index)
    df.insert(1, "acs_year", YEAR)
    est, _ = read_table("B19001", bgs)
    df.insert(2, "acs_households", w_occ @ est[:, 1])

    small = df["acs_households"] < MIN_HOUSEHOLDS
    for m in [*MEDIANS, *SHARES]:
        df.loc[small, [m, f"{m}_moe"]] = np.nan
        df.loc[small, f"{m}_ok"] = False

    # Checks: nothing lost in the split, and households agree with the city's own count.
    city_est, _ = read_table("B19001", where="city")
    if not np.isclose(df["acs_households"].sum(), city_est[0, 1]):
        raise RuntimeError(f"households: {df['acs_households'].sum():,.0f} split vs {city_est[0, 1]:,.0f} in the city")
    for w in (w_occ, w_all):
        if not np.allclose(w.sum(axis=0), 1):
            raise RuntimeError("a block group is not fully assigned to neighborhoods")
    pop = blocks.groupby("nsa_id")["population"].sum().reindex(nsa.index, fill_value=0)
    print(f"neighborhoods: {len(df)}, from {len(bgs)} block groups and {len(blocks):,} blocks")
    print(f"households   : {df['acs_households'].sum():,.0f}, same as the ACS city total")
    print(f"city file    : 2020 Census block population equals its Population in {(pop == nsa['Population']).sum()} NSAs")

    # Whole city, from the city-level tables (nsa_id 0, as in the dashboard's summary views).
    one = np.ones((1, 1))
    city = compute(one, one, None, "city")
    city_row = city.assign(nsa_id=0, acs_year=YEAR, acs_households=city_est[0, 1])[df.columns]

    tmp = OUT_PATH.with_suffix(".parquet.tmp")
    pd.concat([city_row, df], ignore_index=True).to_parquet(tmp, index=False)
    tmp.replace(OUT_PATH)
    print(f"saved        : {OUT_PATH.relative_to(ROOT)}\n")

    city = city.iloc[0]
    big = df[(nsa["Population"].fillna(0) >= 500).to_numpy()]
    print(f"{len(big)} NSAs with 500+ residents\n{'measure':16}{'city':>10}{'lowest':>10}{'middle':>10}{'highest':>10}{'typical +/-':>12}{'mappable':>10}")
    for m in [*MEDIANS, *SHARES]:
        f = (lambda v: f"{v:,.0f}") if m in MEDIANS else (lambda v: f"{v:.1%}")
        v = big[m]
        print(f"{m:16}{f(city[m]):>10}{f(v.min()):>10}{f(v.median()):>10}{f(v.max()):>10}{f(big[m + '_moe'].median()):>12}{big[m + '_ok'].sum():>10}")


if __name__ == "__main__":
    main()
