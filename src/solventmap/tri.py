"""EPA Toxics Release Inventory: facilities that report TCE or PCE releases.

Source: TRI Basic Data Files, one national CSV per year:
https://data.epa.gov/efservice/downloads/tri/mv_tri_basic_download/{year}_US/csv
"""

from __future__ import annotations

import re
from pathlib import Path

import pandas as pd

from . import chemicals

URL = "https://data.epa.gov/efservice/downloads/tri/mv_tri_basic_download/{year}_US/csv"

FUGITIVE = "5.1 - FUGITIVE AIR"
STACK = "5.2 - STACK AIR"
ONSITE = "ON-SITE RELEASE TOTAL"


def _clean_columns(df: pd.DataFrame) -> pd.DataFrame:
    # Headers look like "12. LATITUDE" or "51. 5.1 - FUGITIVE AIR": drop the leading column number.
    df.columns = [re.sub(r"^\d+\.\s+", "", c) for c in df.columns]
    return df


def read_year(path: Path | str) -> pd.DataFrame:
    """Read one TRI year file and keep only TCE/PCE rows, in pounds."""
    df = _clean_columns(pd.read_csv(path, dtype=str, low_memory=False))
    df["chem"] = [chemicals.identify(n, c) for n, c in zip(df["CHEMICAL"], df["CAS#"], strict=True)]
    df = df[df["chem"].notna()].copy()
    units = df["UNIT OF MEASURE"].str.strip().str.lower()
    if not units.eq("pounds").all():
        bad = sorted(set(units) - {"pounds"})
        raise ValueError(f"unexpected TRI units for TCE/PCE: {bad}")
    for col in (FUGITIVE, STACK, ONSITE):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)
    df["air_lbs"] = df[FUGITIVE] + df[STACK]
    df["year"] = pd.to_numeric(df["YEAR"]).astype(int)
    df["lat"] = pd.to_numeric(df["LATITUDE"], errors="coerce")
    df["lon"] = pd.to_numeric(df["LONGITUDE"], errors="coerce")
    keep = {
        "TRIFD": "tri_id",
        "FACILITY NAME": "name",
        "STREET ADDRESS": "address",
        "CITY": "city",
        "ST": "state",
        "ZIP": "zip",
        "INDUSTRY SECTOR": "sector",
        ONSITE: "onsite_lbs",
    }
    out = df.rename(columns=keep)
    return out[["year", "chem", "lat", "lon", "air_lbs", *keep.values()]].reset_index(drop=True)


def read_years(paths: list[Path]) -> pd.DataFrame:
    frames = [read_year(p) for p in paths]
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def facilities(rows: pd.DataFrame) -> pd.DataFrame:
    """One row per facility: latest location and name, air releases by chemical.

    Columns: per-chemical air pounds in the latest reported year, the total since
    the first year loaded, and which years the facility reported.
    """
    rows = rows.sort_values("year")
    latest_year = int(rows["year"].max())
    out = []
    for tri_id, g in rows.groupby("tri_id", sort=False):
        last = g.iloc[-1]
        rec = {
            "tri_id": tri_id,
            "name": last["name"].strip().title() if isinstance(last["name"], str) else "",
            "address": last["address"],
            "city": last["city"].strip().title() if isinstance(last["city"], str) else "",
            "state": last["state"],
            "zip": last["zip"],
            "sector": last["sector"],
            "lat": g["lat"].dropna().iloc[-1] if g["lat"].notna().any() else None,
            "lon": g["lon"].dropna().iloc[-1] if g["lon"].notna().any() else None,
            "first_year": int(g["year"].min()),
            "last_year": int(g["year"].max()),
            "active": int(g["year"].max()) == latest_year,
        }
        for chem in (chemicals.TCE, chemicals.PCE):
            c = g[g["chem"] == chem]
            rec[f"{chem.lower()}_air_lbs_total"] = round(float(c["air_lbs"].sum()), 1)
            rec[f"{chem.lower()}_air_lbs_last"] = (
                round(float(c.loc[c["year"] == c["year"].max(), "air_lbs"].sum()), 1) if len(c) else 0.0
            )
        rec["chems"] = sorted(set(g["chem"]))
        # Year by year: which years it reported, and its TCE + PCE air pounds in each.
        by_year = g.groupby("year")["air_lbs"].sum()
        rec["years"] = [int(y) for y in by_year.index]
        rec["air"] = [round(float(v), 1) for v in by_year.values]
        out.append(rec)
    return pd.DataFrame(out)
