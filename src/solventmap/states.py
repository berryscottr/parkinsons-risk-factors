"""State cleanup records that name TCE or PCE, in one shape for the map.

Pilot states:
- California: State Water Board GeoTracker sites (data.ca.gov), cases whose potential contaminants of
  concern include TCE or PCE. Media of concern tell us about soil vapor, indoor air and drinking water.
- New Jersey: DEP groundwater Classification Exception Areas flagged for TCE or PCE (polygons: the mapped
  extent of contaminated groundwater), and Immediate Environmental Concern cases whose description names
  TCE or PCE (vapor intrusion or a contaminated private well).
- North Carolina: DEQ Dry-Cleaning Solvent Cleanup Act sites confirmed contaminated.

Only site-level facts are kept. Caseworker, project manager names, emails and phone numbers are dropped.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from . import chemicals

CA_PACKAGE = "https://data.ca.gov/api/3/action/package_show?id=ground-water-water-quality-regulatory-information"
NJ_CEA_URL = "https://mapsdep.nj.gov/arcgis/rest/services/Features/Environmental_mon_gw/MapServer/11"
NJ_IEC_URL = "https://mapsdep.nj.gov/arcgis/rest/services/Features/Environmental_NJEMS/MapServer/20"
NC_DSCA_URL = ("https://services2.arcgis.com/kCu40SDxsCGcuUWO/arcgis/rest/services/"
               "DryCleaning_Remediation_Program/FeatureServer/0")

LINKS = {
    "CA": "https://geotracker.waterboards.ca.gov/profile_report?global_id={id}",
    "NJ": "https://www.nj.gov/dep/srp/kcsnj/",
    "NC": "https://www.deq.nc.gov/about/divisions/waste-management/superfund-section/dry-cleaning-solvent-cleanup-act-program",
}

_TCE = re.compile(r"\bTCE\b|TRICHLOROETH(YLENE|ENE)", re.I)
_PCE = re.compile(r"\bPCE\b|\bPERC\b|TETRACHLOROETH(YLENE|ENE)|PERCHLOROETH", re.I)
# Look-alikes that contain the words above but are different chemicals.
_NOT = re.compile(r"TRICHLOROETHANE|TETRACHLOROETHANE|\bTCA\b", re.I)


def chems_in_text(text: str | None) -> list[str]:
    """TCE/PCE named in free text such as 'Tetrachloroethylene (PCE), 1,1,1-Trichloroethane (TCA)'."""
    found = set()
    for part in re.split(r"[,;+/]|\band\b", text or ""):
        if _NOT.search(part) and not re.search(r"\b(TCE|PCE)\b", part):
            continue
        if _TCE.search(part):
            found.add(chemicals.TCE)
        if _PCE.search(part):
            found.add(chemicals.PCE)
    return sorted(found)


def ca_csv_url() -> str:
    """The current GeoTracker sites CSV (its file name carries the export date)."""
    import requests

    r = requests.get(CA_PACKAGE, timeout=60)
    r.raise_for_status()
    for res in r.json()["result"]["resources"]:
        if "geotracker_sites" in res.get("url", "") and res["url"].endswith(".csv"):
            return res["url"]
    raise RuntimeError("GeoTracker sites CSV not found in the data.ca.gov package")


def fetch(raw: Path, force: bool, download) -> None:
    """Download the three states' files into raw/<state>/. `download(url, dest)` saves a URL to a file."""
    from . import arcgis

    dest = raw / "ca" / "geotracker_sites.csv"
    if force or not dest.exists():
        print("California GeoTracker sites ...", flush=True)
        download(ca_csv_url(), dest)
    layers = [
        (NJ_CEA_URL, raw / "nj" / "cea_tce_pce.geojson", {
            "where": "TCE='Yes' OR PCE='Yes'", "page": 500, "max_offset": 0.00005,
            "out_fields": "PREF_ID_NUM,CEA_NAME,PI_NAME,ADDRESS,MUNICIPALITY,COUNTY,ESTABLISHED_DATE,DURATION,"
                          "DEPTH,TCE,PCE,ACTIVE_REMEDIATION"}),
        (NJ_IEC_URL, raw / "nj" / "iec.geojson", {
            "out_fields": "PREF_ID_NUM,IEC_TYPE,IEC_DESCRIPTION,PI_NAME,MUNICIPALITY_DESC,COUNTY_DESC,"
                          "RECEPTOR_STATUS,IDENTIFICATION_DATE"}),
        (NC_DSCA_URL, raw / "nc" / "dsca.geojson", {
            "out_fields": "LocType,Site_ID,Site_Name,Shop_Ctr,Site_Addr,Site_Cnty,Status"}),
    ]
    for url, dest, kw in layers:
        if force or not dest.exists():
            print(f"{dest.parent.name.upper()} {dest.stem} ...", flush=True)
            arcgis.save_layer(url, dest, **kw)


def _title(s) -> str:
    s = "" if s is None or (isinstance(s, float) and pd.isna(s)) else str(s).strip()
    return s.title() if s.isupper() or s.islower() else s


def _year(ms) -> int | None:
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz=UTC).year
    except (TypeError, ValueError, OverflowError, OSError):
        return None


# ---- California ----

CA_SKIP_TYPES = {"Non-Case Information", "Project"}


def read_ca(path: Path | str) -> list[dict]:
    df = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8", encoding_errors="replace")
    out = []
    for r in df.itertuples(index=False):
        chems = chems_in_text(r.POTENTIAL_CONTAMINANTS_OF_CONCERN)
        if not chems or r.CASE_TYPE in CA_SKIP_TYPES:
            continue
        lat, lon = pd.to_numeric(r.LATITUDE, errors="coerce"), pd.to_numeric(r.LONGITUDE, errors="coerce")
        if pd.isna(lat) or pd.isna(lon):
            continue
        media = r.POTENTIAL_MEDIA_OF_CONCERN or ""
        out.append({
            "id": r.GLOBAL_ID, "state": "CA", "kind": "cleanup", "lat": float(lat), "lon": float(lon),
            "name": _title(r.BUSINESS_NAME), "city": _title(r.CITY),
            "chems": chems, "status": r.STATUS, "open": r.STATUS.startswith("Open"),
            "indoor_air": "Indoor Air" in media,
            "vapor": "Soil Vapor" in media or "Indoor Air" in media,
            "drinking_water": "drinking water" in media.lower(),
            "detail": r.CASE_TYPE, "url": LINKS["CA"].format(id=r.GLOBAL_ID),
        })
    return out


# ---- New Jersey ----

def read_nj_iec(path: Path | str) -> list[dict]:
    """Urgent cases (vapor in a building, or a contaminated drinking water well) that name TCE or PCE."""
    out = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        chems = chems_in_text(p.get("IEC_DESCRIPTION"))
        if not chems or not g:
            continue
        vapor = p.get("IEC_TYPE") == "Vapor Intrusion"
        status = p.get("RECEPTOR_STATUS") or ""
        year = _year(p.get("IDENTIFICATION_DATE"))
        out.append({
            "id": f"NJIEC-{p.get('PREF_ID_NUM')}-{len(out)}", "state": "NJ", "kind": "urgent",
            "lon": g["coordinates"][0], "lat": g["coordinates"][1],
            "name": _title(p.get("PI_NAME")), "city": _title(p.get("MUNICIPALITY_DESC")),
            "chems": chems, "status": status, "open": status != "Receptor Addressed",
            "indoor_air": vapor, "vapor": vapor, "drinking_water": p.get("IEC_TYPE") == "Potable Well Contamination",
            "detail": f"{p.get('IEC_TYPE')}, identified {year}" if year else p.get("IEC_TYPE"),
            "url": LINKS["NJ"],
        })
    return out


def read_nj_cea(path: Path | str) -> dict:
    """Groundwater contamination areas as polygons, with plain properties."""
    feats = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        chems = sorted({c for c, k in ((chemicals.TCE, "TCE"), (chemicals.PCE, "PCE")) if p.get(k) == "Yes"})
        if not chems or not f["geometry"]:
            continue
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "id": p.get("PREF_ID_NUM"), "name": _title(p.get("CEA_NAME") or p.get("PI_NAME")),
            "city": _title(p.get("MUNICIPALITY")), "chems": chems, "since": _year(p.get("ESTABLISHED_DATE")),
            "depth_ft": p.get("DEPTH"), "active_remediation": p.get("ACTIVE_REMEDIATION") == "Yes",
        }})
    return {"type": "FeatureCollection", "features": feats}


# ---- North Carolina ----

NC_STATUS = {
    "NFA": "No further action needed", "Assessment": "Being assessed", "Monitoring": "Being monitored",
    "Interim Action": "Interim cleanup", "Remediation": "Being cleaned up", "Closure": "Closing out",
}


def read_nc(path: Path | str) -> list[dict]:
    out = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        if p.get("LocType") != "Contaminated" or not g:
            continue
        addr = p.get("Site_Addr") or ""
        city = re.sub(r"\s+\d{5}(-\d{4})?$", "", addr.split(",")[-1]).strip() if "," in addr else ""
        status = p.get("Status") or ""
        out.append({
            "id": p.get("Site_ID"), "state": "NC", "kind": "dry_cleaner",
            "lon": g["coordinates"][0], "lat": g["coordinates"][1],
            "name": _title(p.get("Site_Name")), "city": city,
            "chems": [chemicals.PCE], "chems_note": "dry-cleaning solvent, usually PCE",
            "status": NC_STATUS.get(status, status or "Unknown"), "open": status != "NFA",
            "indoor_air": False, "vapor": False, "drinking_water": False,
            "detail": "Dry cleaner contamination", "url": LINKS["NC"],
        })
    return out


def build(raw: Path, out: Path) -> dict:
    """Write state_sites.geojson (points) and nj_plumes.geojson (polygons)."""
    from . import geo

    ca = read_ca(raw / "ca" / "geotracker_sites.csv")
    nj = read_nj_iec(raw / "nj" / "iec.geojson")
    nc = read_nc(raw / "nc" / "dsca.geojson")
    n_points = geo.write(pd.DataFrame(ca + nj + nc), out / "state_sites.geojson")
    plumes = read_nj_cea(raw / "nj" / "cea_tce_pce.geojson")
    (out / "nj_plumes.geojson").write_text(json.dumps(plumes, separators=(",", ":")), encoding="utf-8")
    return {"state_sites": n_points, "state_sites_by_state": {"CA": len(ca), "NJ": len(nj), "NC": len(nc)},
            "nj_plumes": len(plumes["features"])}
