"""Modelled outdoor TCE/PCE from EPA AirToxScreen 2020, rolled up from census blocks to tracts.

Source: per-pollutant ambient concentration files by EPA region,
https://gaftp.epa.gov/rtrmodeling_public/AirToxScreen/2020/Pollutant%20Summaries/Region{n}/{POLLUTANT}_AMBCONC_R{n}.zip
Concentrations are annual averages in micrograms per cubic meter. They are model estimates, not measurements,
and EPA warns against reading them as exact values for small areas, so the site reports how a tract compares
with the rest of the country rather than the number alone.
"""

from __future__ import annotations

import json
import math
import zipfile
from pathlib import Path

import pandas as pd

from . import chemicals

URL = (
    "https://gaftp.epa.gov/rtrmodeling_public/AirToxScreen/2020/Pollutant%20Summaries/"
    "Region{region}/{name}_AMBCONC_R{region}.zip"
)
FILE_NAMES = {chemicals.TCE: "TRICHLOROETHYLENE", chemicals.PCE: "TETRACHLOROETHYLENE"}
REGIONS = range(1, 11)


def read_blocks(path: Path | str) -> pd.DataFrame:
    """One regional zip -> block rows: tract GEOID, population, total concentration."""
    with zipfile.ZipFile(path) as z:
        (name,) = [n for n in z.namelist() if n.lower().endswith(".csv")]
        with z.open(name) as f:
            df = pd.read_csv(f, usecols=["Block", "Population", "Total Conc"], dtype={"Block": str})
    df["Block"] = df["Block"].str.zfill(15)
    return pd.DataFrame(
        {
            "tract": df["Block"].str[:11],
            "pop": pd.to_numeric(df["Population"], errors="coerce").fillna(0),
            "conc": pd.to_numeric(df["Total Conc"], errors="coerce"),
        }
    ).dropna(subset=["conc"])


def tract_means(blocks: pd.DataFrame) -> pd.DataFrame:
    """Population-weighted mean per tract; tracts with no residents get the plain mean."""
    b = blocks.assign(w=blocks["conc"] * blocks["pop"])
    g = b.groupby("tract").agg(pop=("pop", "sum"), w=("w", "sum"), plain=("conc", "mean"))
    g["conc"] = (g["w"] / g["pop"]).where(g["pop"] > 0, g["plain"])
    return g[["pop", "conc"]].reset_index()


def pop_percentile(conc: pd.Series, pop: pd.Series) -> pd.Series:
    """Share of the population (0-100) living in tracts with a lower value than each tract."""
    order = conc.sort_values(kind="mergesort").index
    c, p = conc[order], pop[order]
    total = float(p.sum()) or 1.0
    below = p.cumsum() - p  # people in tracts strictly earlier in sort order
    # Ties share the value of the first tract in the tie, so equal concentrations get equal percentiles.
    below = below.groupby(c.values).transform("min")
    return (100 * below / total).reindex(conc.index)


def build_tracts(raw_dir: Path) -> pd.DataFrame:
    """All regions, both chemicals -> one row per tract with values and national percentiles."""
    out = None
    for chem, name in FILE_NAMES.items():
        blocks = pd.concat([read_blocks(raw_dir / f"{name}_AMBCONC_R{r}.zip") for r in REGIONS], ignore_index=True)
        t = tract_means(blocks).rename(columns={"conc": chem.lower()})
        t[f"{chem.lower()}_pct"] = pop_percentile(t[chem.lower()], t["pop"])
        out = t if out is None else out.merge(t.drop(columns="pop"), on="tract", how="outer")
    return out


def read_tract_points(gazetteer_zip: Path | str) -> pd.DataFrame:
    """Census 2020 Gazetteer tracts file -> GEOID with an interior point."""
    with zipfile.ZipFile(gazetteer_zip) as z:
        (name,) = [n for n in z.namelist() if n.endswith(".txt")]
        with z.open(name) as f:
            df = pd.read_csv(f, sep="\t", dtype={"GEOID": str})
    df.columns = [c.strip() for c in df.columns]
    return pd.DataFrame({"tract": df["GEOID"].str.zfill(11), "lat": df["INTPTLAT"], "lon": df["INTPTLONG"]})


def cell_key(lat: float, lon: float) -> str:
    """1-degree grid cell name, e.g. 37_-98 for (37.7, -97.3)."""
    return f"{math.floor(lat)}_{math.floor(lon)}"


def write_cells(tracts: pd.DataFrame, points: pd.DataFrame, out_dir: Path) -> dict:
    """Write one small JSON file per 1-degree cell so the page loads only the area it needs.

    Each row: [tract GEOID, lat, lon, tce, tce_pct, pce, pce_pct, population]. Returns join stats.
    Population weights the national concern ranking (scripts/calibrate.js).
    """
    df = tracts.merge(points, on="tract", how="inner")
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.json"):
        old.unlink()
    df["cell"] = [cell_key(a, b) for a, b in zip(df["lat"], df["lon"], strict=True)]

    def sig(x):
        return None if pd.isna(x) else float(f"{x:.3g}")

    def pct(x):
        return None if pd.isna(x) else round(float(x))

    for cell, g in df.groupby("cell"):
        rows = [
            [r.tract, round(r.lat, 5), round(r.lon, 5), sig(r.tce), pct(r.tce_pct), sig(r.pce), pct(r.pce_pct),
             0 if pd.isna(r.pop) else int(r.pop)]
            for r in g.itertuples()
        ]
        (out_dir / f"{cell}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")
    # The page reads this list first, so it never asks for a cell that doesn't exist.
    cells = sorted(df["cell"].unique())
    (out_dir / "index.json").write_text(json.dumps(cells, separators=(",", ":")), encoding="utf-8")
    return {
        "air_tracts": int(len(df)),
        "air_tracts_unmatched": int(len(tracts) - len(df)),
        "air_cells": int(df["cell"].nunique()),
    }
