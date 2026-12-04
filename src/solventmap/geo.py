"""Write map layers as GeoJSON."""

from __future__ import annotations

import json
import math
from pathlib import Path

import pandas as pd


def _clean(v):
    if isinstance(v, float) and math.isnan(v):
        return None
    if hasattr(v, "item"):  # numpy scalar
        return v.item()
    return v


def to_geojson(df: pd.DataFrame, lat: str = "lat", lon: str = "lon") -> dict:
    """Points with valid US-range coordinates become features; the rest are dropped."""
    feats = []
    for rec in df.to_dict("records"):
        y, x = rec.pop(lat), rec.pop(lon)
        if y is None or x is None or pd.isna(y) or pd.isna(x):
            continue
        if not (-90 <= y <= 90 and -180 <= x <= 180):
            continue
        feats.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(float(x), 5), round(float(y), 5)]},
                "properties": {k: _clean(v) for k, v in rec.items()},
            }
        )
    return {"type": "FeatureCollection", "features": feats}


def write(df: pd.DataFrame, path: Path | str) -> int:
    gj = to_geojson(df)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(gj, separators=(",", ":")), encoding="utf-8")
    return len(gj["features"])
