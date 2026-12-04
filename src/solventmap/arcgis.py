"""Download every feature from an ArcGIS REST layer as GeoJSON (lat/lon), page by page."""

from __future__ import annotations

import json
from pathlib import Path

import requests


def object_id_field(url: str) -> str | None:
    """The layer's object ID field, from its own description; None if it doesn't say."""
    info = requests.get(url, params={"f": "json"}, timeout=60).json()
    if info.get("objectIdField"):
        return info["objectIdField"]
    oid = [f["name"] for f in info.get("fields") or [] if f.get("type") == "esriFieldTypeOID"]
    return oid[0] if oid else None


def fetch_layer(url: str, where: str = "1=1", out_fields: str = "*", page: int = 1000,
                max_offset: float | None = None) -> dict:
    """All features matching `where`. `max_offset` (degrees) lets the server simplify polygons."""
    feats: list[dict] = []
    offset = 0
    order_by = object_id_field(url)
    while True:
        params = {
            "where": where, "outFields": out_fields, "outSR": 4326, "f": "geojson",
            "resultOffset": offset, "resultRecordCount": page,
        }
        if order_by:  # stable paging needs a sort; layers name their ID field differently
            params["orderByFields"] = order_by
        if max_offset:
            params["maxAllowableOffset"] = max_offset
        r = requests.get(f"{url}/query", params=params, timeout=120)
        r.raise_for_status()
        batch = r.json()
        if "error" in batch:
            raise RuntimeError(f"{url}: {batch['error']}")
        got = batch.get("features", [])
        feats.extend(got)
        if len(got) < page:
            break
        offset += page
    return {"type": "FeatureCollection", "features": feats}


def save_layer(url: str, dest: Path, **kw) -> int:
    gj = fetch_layer(url, **kw)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(gj), encoding="utf-8")
    return len(gj["features"])
