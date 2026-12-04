"""Superfund sites where cleanup decisions name TCE or PCE as a contaminant of concern.

Source: "Contaminant of Concern Data for Decision Documents by Media" (EPA SEMS),
listed on https://www.epa.gov/superfund/superfund-data-and-reports
Covers final and deleted NPL sites and Superfund Alternative Approach sites only.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pandas as pd

from . import chemicals

# EPA's NPL list with its milestone dates (proposed, final, construction complete, deleted).
NPL_STATUS_URL = ("https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/"
                  "Superfund_National_Priorities_List_(NPL)_Sites_with_Status_Information/FeatureServer/0")
NPL_FIELDS = "Site_EPA_ID,Status,Proposed_Date,Listing_Date,Construction_Completion_Date,Deletion_Date"

# Media where a solvent can reach people through water or indoor air.
VAPOR_MEDIA = {"Soil Gas", "Air", "Indoor Air", "Buildings/Structures", "Landfill Gas"}


def _find_header(raw: pd.DataFrame) -> int:
    for i in range(min(len(raw), 20)):
        if "Contaminant Name" in set(raw.iloc[i].astype(str)):
            return i
    raise ValueError("no 'Contaminant Name' header row found")


def read(path: Path | str) -> pd.DataFrame:
    """Read the contaminant-of-concern workbook and keep TCE/PCE rows."""
    raw = pd.read_excel(path, header=None, dtype=str)
    h = _find_header(raw)
    df = raw.iloc[h + 1 :].copy()
    df.columns = [str(c).strip() for c in raw.iloc[h]]
    df["chem"] = [chemicals.identify(n) for n in df["Contaminant Name"]]
    df = df[df["chem"].notna()].copy()
    df["lat"] = pd.to_numeric(df["Latitude"], errors="coerce")
    df["lon"] = pd.to_numeric(df["Longitude"], errors="coerce")
    df["fy"] = pd.to_numeric(df["Fiscal Year"], errors="coerce")
    return df.reset_index(drop=True)


def _mdy_year(s) -> int | None:
    m = re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", s or "")
    return int(m.group(3)) if m else None


def read_npl_dates(path: Path | str) -> dict[str, dict]:
    """EPA ID -> the year the site was proposed for the NPL (else listed), construction completed, and deleted."""
    out = {}
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        out[p["Site_EPA_ID"]] = {
            "start": _mdy_year(p.get("Proposed_Date")) or _mdy_year(p.get("Listing_Date")),
            "built": _mdy_year(p.get("Construction_Completion_Date")),
            "end": _mdy_year(p.get("Deletion_Date")),
        }
    return out


def sites(rows: pd.DataFrame, dates: dict[str, dict] | None = None) -> pd.DataFrame:
    """One row per site: which solvents, in which media, NPL status, and NPL milestone years."""
    dates = dates or {}
    out = []
    for epa_id, g in rows.groupby("EPA ID", sort=True):
        first = g.iloc[0]
        media = sorted(set(g["Media"].dropna()))
        out.append(
            {
                "epa_id": epa_id,
                "name": str(first["Site Name"]).strip().title(),
                "city": str(first["City"]).strip().title(),
                "state": first["State"],
                "zip": first["ZIP Code"],
                "lat": g["lat"].dropna().iloc[0] if g["lat"].notna().any() else None,
                "lon": g["lon"].dropna().iloc[0] if g["lon"].notna().any() else None,
                "npl_status": first["NPL Status"],
                "federal_facility": first["Federal Facility"] == "Y",
                "chems": sorted(set(g["chem"])),
                "media": media,
                "groundwater": "Groundwater" in media,
                "vapor": bool(VAPOR_MEDIA & set(media)),
                "latest_decision_fy": int(g["fy"].max()) if g["fy"].notna().any() else None,
                **dates.get(epa_id, {"start": None, "built": None, "end": None}),
            }
        )
    return pd.DataFrame(out)
