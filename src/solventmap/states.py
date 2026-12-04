"""State cleanup records that name TCE or PCE, in one shape for the map.

Pilot states:
- California: State Water Board GeoTracker sites (data.ca.gov), cases whose potential contaminants of
  concern include TCE or PCE. Media of concern tell us about soil vapor, indoor air and drinking water.
- New Jersey: DEP groundwater Classification Exception Areas flagged for TCE or PCE (polygons: the mapped
  extent of contaminated groundwater), and Immediate Environmental Concern cases whose description names
  TCE or PCE (vapor intrusion or a contaminated private well).
- North Carolina: DEQ Dry-Cleaning Solvent Cleanup Act sites confirmed contaminated.
- New York: DEC Environmental Remediation Sites (data.ny.gov), sites that list TCE or PCE among contaminants.
- New Mexico: NMED Superfund Oversight and Voluntary Remediation sites whose contaminants name TCE or PCE.
- Florida: DEP Drycleaning Solvent Cleanup Program sites (all have confirmed contamination).

Michigan and Vermont name only a chemical group ("chlorinated solvents"), which includes TCE and PCE but also other
chemicals. Those sites go in a separate, lighter layer (chlorinated_sites.geojson) and are never counted as TCE/PCE.

See docs/state-data-survey.md for why these states and not others.

Only site-level facts are kept. Caseworker, project manager names, emails and phone numbers are dropped.
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlencode

import pandas as pd

from . import chemicals

CA_PACKAGE = "https://data.ca.gov/api/3/action/package_show?id=ground-water-water-quality-regulatory-information"
NJ_CEA_URL = "https://mapsdep.nj.gov/arcgis/rest/services/Features/Environmental_mon_gw/MapServer/11"
NJ_IEC_URL = "https://mapsdep.nj.gov/arcgis/rest/services/Features/Environmental_NJEMS/MapServer/20"
NY_URL = "https://data.ny.gov/resource/c6ci-rzpg.csv"
NY_CONTAMINANTS = ("trichloroethene (TCE)", "tetrachloroethene (PCE)", "tetrachloroethene", "trichloroethene",
                   "perchloroethene")
NM_SCP_URL = "https://mercator.env.nm.gov/server/rest/services/gwqb/scp/FeatureServer/0"
NM_VRP_URL = "https://mercator.env.nm.gov/server/rest/services/gwqb/voluntary_remediation_program/FeatureServer/0"
FL_DSCP_URL = "https://ca.dep.state.fl.us/arcgis/rest/services/OpenData/DWM_STCM/MapServer/4"
MI_URL = "https://gisagoegle.state.mi.us/arcgis/rest/services/EGLE/RRDOpenData/MapServer/0"
VT_URL = "https://anrmaps.vermont.gov/arcgis/rest/services/Open_Data/OPENDATA_ANR_ENVIRON_SP_NOCACHE_v2/MapServer/163"
NC_DSCA_URL = ("https://services2.arcgis.com/kCu40SDxsCGcuUWO/arcgis/rest/services/"
               "DryCleaning_Remediation_Program/FeatureServer/0")

LINKS = {
    "CA": "https://geotracker.waterboards.ca.gov/profile_report?global_id={id}",
    "NJ": "https://www.nj.gov/dep/srp/kcsnj/",
    "NC": "https://www.deq.nc.gov/about/divisions/waste-management/superfund-section/dry-cleaning-solvent-cleanup-act-program",
    "NY": "https://appfactory.dec.ny.gov/DERExternalSearch/",
    "NM": "https://www.env.nm.gov/gwqb/",
    "FL": "https://floridadep.gov/waste/waste-cleanup/content/drycleaning-solvent-cleanup-program",
    "MI": "https://www.michigan.gov/egle/maps-data/ride-mapper",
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
    dest = raw / "ny" / "remediation_tce_pce.csv"
    if force or not dest.exists():
        print("New York remediation sites ...", flush=True)
        where = "contaminants in (" + ",".join(f'"{c}"' for c in NY_CONTAMINANTS) + ")"
        query = urlencode({"$select": "program_number,program_type,program_facility_name,siteclass,locality,county,"
                                      "latitude,longitude,contaminants", "$where": where, "$limit": 100000})
        download(f"{NY_URL}?{query}", dest)
    layers += [
        (NM_SCP_URL, raw / "nm" / "scp.geojson", {
            "out_fields": "NAME,CITY,COUNTY,CONTAMINANTS_OF_CONCERN,MEDIA_IMPACTED,REGULATORY_STATUS"}),
        (NM_VRP_URL, raw / "nm" / "vrp.geojson", {
            "out_fields": "VRP_ID_NUM,SITE_NAME,CITY_TOWN_COUNTY,CONTAMINATION_TYPE,STATUS"}),
        (FL_DSCP_URL, raw / "fl" / "dscp.geojson", {"out_fields": "ERIC_ID,NAME,CITY,COUNTY,STATUS,DOCUMENTS"}),
        (MI_URL, raw / "mi" / "part201_chlorinated.geojson", {
            "where": "Contaminants LIKE '%Chlorinated%'",
            "out_fields": "SiteID,SiteName,City,BusinessType,RiskCondition,Contaminants,Latitude,Longitude"}),
        (VT_URL, raw / "vt" / "hazsites_chlorinated.geojson", {
            "where": "Contaminants LIKE '%Chlorinated%'",
            "out_fields": "SiteNumber,SiteName,Town,SiteStatus,Priority,ClosureDate,Source_Of_Contamination,"
                          "Contaminants,DocLink,LatY,LongX"}),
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


# ---- New York ----

NY_PROGRAMS = {"HW": "State Superfund Program", "BCP": "Brownfield Cleanup Program", "VCP": "Voluntary Cleanup Program",
               "ERP": "Environmental Restoration Program", "RCRA": "Hazardous Waste Management Program"}
# From the dataset's own data dictionary (data.ny.gov c6ci-rzpg, column siteclass).
NY_CLASSES = {
    "02": ("Significant threat to health or the environment", True),
    "03": ("Not a significant threat at present", True),
    "04": ("Closed; needs continued site management", False),
    "05": ("No further action required", False),
    "A": ("Active", True),
    "C": ("Completed", False),
    "P": ("Possible contamination; under early investigation", True),
    "PR": ("Under hazardous waste (RCRA) requirements", True),
    "N": ("No further action", False),
}


def read_ny(path: Path | str) -> list[dict]:
    """One record per site: the source has a row per contaminant, unit and control."""
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    out = []
    for site, g in df.groupby("program_number", sort=True):
        lat = pd.to_numeric(g["latitude"], errors="coerce").dropna()
        lon = pd.to_numeric(g["longitude"], errors="coerce").dropna()
        if lat.empty or lon.empty:
            continue
        chems = sorted({c for text in g["contaminants"] for c in chems_in_text(text)})
        if not chems:
            continue
        r = g.iloc[0]
        status, is_open = NY_CLASSES.get(r.siteclass, (r.siteclass or "Unknown", True))
        program = NY_PROGRAMS.get(r.program_type, r.program_type)
        out.append({
            "id": site, "state": "NY", "kind": "cleanup", "lat": float(lat.iloc[0]), "lon": float(lon.iloc[0]),
            "name": _title(r.program_facility_name),
            "city": re.sub(r"\s*\((V|C|T|CITY|TOWN|VILLAGE)\)$", "", _title(r.locality), flags=re.I),  # "Endicott (V)"
            "chems": chems, "status": status, "open": is_open,
            "indoor_air": False, "vapor": False, "drinking_water": False,
            "detail": f"{program}, site {site}", "url": LINKS["NY"],
        })
    return out


# ---- New Mexico ----

_CCOC = ("Conditional certificate of completion", False)
NM_VRP_STATUS = {"activ": ("Active", True), "appli": ("Application received", True), "condi": _CCOC, "ccoc": _CCOC,
                 "close": ("Closed", False), "termi": ("Terminated", False)}


def read_nm(scp_path: Path | str, vrp_path: Path | str) -> list[dict]:
    """Sites whose contaminant text names TCE or PCE. 'Chlorinated solvents' alone is not enough."""
    out = []
    for f in json.loads(Path(scp_path).read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        chems = chems_in_text(p.get("CONTAMINANTS_OF_CONCERN"))
        if not chems or not g:
            continue
        media = (p.get("MEDIA_IMPACTED") or "").lower()
        out.append({
            "id": f"NMSCP-{len(out)}", "state": "NM", "kind": "cleanup",
            "lon": g["coordinates"][0], "lat": g["coordinates"][1],
            "name": _title(p.get("NAME")), "city": _title(p.get("CITY")),
            "chems": chems, "status": "Active (state Superfund oversight)", "open": True,
            "indoor_air": "indoor" in media, "vapor": "vapor" in media or "indoor" in media, "drinking_water": False,
            "detail": "Superfund Oversight Program", "url": LINKS["NM"],
        })
    for f in json.loads(Path(vrp_path).read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        chems = chems_in_text(p.get("CONTAMINATION_TYPE"))
        if not chems or not g:
            continue
        raw_status = (p.get("STATUS") or "").strip()
        status, is_open = NM_VRP_STATUS.get(raw_status.lower()[:5], (raw_status or "Unknown", True))
        text = (p.get("CONTAMINATION_TYPE") or "").lower()
        out.append({
            "id": f"NMVRP-{p.get('VRP_ID_NUM')}", "state": "NM", "kind": "cleanup",
            "lon": g["coordinates"][0], "lat": g["coordinates"][1],
            "name": _title(p.get("SITE_NAME")), "city": _title((p.get("CITY_TOWN_COUNTY") or "").split(",")[0]),
            "chems": chems, "status": status, "open": is_open,
            "indoor_air": "indoor" in text, "vapor": "vapor" in text, "drinking_water": False,
            "detail": "Voluntary Remediation Program", "url": LINKS["NM"],
        })
    return out


# ---- Florida ----

FL_STATUS = {"OPEN": ("Open", True), "CLOSED": ("Closed", False), "ONHOLD": ("On hold", True)}


def read_fl(path: Path | str) -> list[dict]:
    out = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p, g = f["properties"], f["geometry"]
        if not g:
            continue
        status, is_open = FL_STATUS.get(p.get("STATUS") or "", (p.get("STATUS") or "Unknown", True))
        docs = p.get("DOCUMENTS") or ""
        out.append({
            "id": p.get("ERIC_ID"), "state": "FL", "kind": "dry_cleaner",
            "lon": g["coordinates"][0], "lat": g["coordinates"][1],
            "name": _title(p.get("NAME")), "city": _title(p.get("CITY")),
            "chems": [chemicals.PCE], "chems_note": "dry-cleaning solvent, usually PCE",
            "status": status, "open": is_open,
            "indoor_air": False, "vapor": False, "drinking_water": False,
            "detail": "Dry cleaner contamination",
            "url": docs if docs.startswith("https://prodenv.dep.state.fl.us/") else LINKS["FL"],
        })
    return out


# ---- Chemical group only: Michigan and Vermont ----

def _is_chlorinated(text: str | None) -> bool:
    return "chlorinated" in (text or "").lower()


MI_CLOSED = {"Risk Controlled", "Residential Closure (under Section 20101(1)(tt))"}


def read_mi(path: Path | str) -> list[dict]:
    """Michigan Part 201 sites whose contaminant groups include chlorinated volatile organic compounds."""
    out = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        if not _is_chlorinated(p.get("Contaminants")) or p.get("Latitude") is None or p.get("Longitude") is None:
            continue
        risk = p.get("RiskCondition") or "Unknown"
        out.append({
            "id": p.get("SiteID"), "state": "MI", "kind": "chlorinated",
            "lat": float(p["Latitude"]), "lon": float(p["Longitude"]),
            "name": _title(p.get("SiteName")), "city": _title(p.get("City")),
            "status": risk, "open": risk not in MI_CLOSED,
            "detail": p.get("BusinessType") or "", "url": LINKS["MI"],
        })
    return out


def read_vt(path: Path | str) -> list[dict]:
    """Vermont hazardous sites whose contaminants include chlorinated solvents."""
    out = []
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        if not _is_chlorinated(p.get("Contaminants")) or p.get("LatY") is None or p.get("LongX") is None:
            continue
        closed = _year(p.get("ClosureDate"))
        doc = p.get("DocLink") or ""
        out.append({
            "id": f"VT-{p.get('SiteNumber')}", "state": "VT", "kind": "chlorinated",
            "lat": float(p["LatY"]), "lon": float(p["LongX"]),
            "name": _title((p.get("SiteName") or "").lstrip("* ")), "city": _title(p.get("Town")),
            "status": f"Closed in {closed}" if closed else "Open", "open": not closed,
            "detail": "" if p.get("Source_Of_Contamination") in (None, "", "Other") else p["Source_Of_Contamination"],
            "url": doc if doc.startswith("https://anrweb.vt.gov/") else "https://anrweb.vt.gov/DEC/ERT/HazSites.aspx",
        })
    return out


def build(raw: Path, out: Path) -> dict:
    """Write state_sites.geojson (points) and nj_plumes.geojson (polygons)."""
    from . import geo

    ca = read_ca(raw / "ca" / "geotracker_sites.csv")
    nj = read_nj_iec(raw / "nj" / "iec.geojson")
    nc = read_nc(raw / "nc" / "dsca.geojson")
    ny = read_ny(raw / "ny" / "remediation_tce_pce.csv")
    nm = read_nm(raw / "nm" / "scp.geojson", raw / "nm" / "vrp.geojson")
    fl = read_fl(raw / "fl" / "dscp.geojson")
    by_state = {"CA": ca, "FL": fl, "NC": nc, "NJ": nj, "NM": nm, "NY": ny}
    n_points = geo.write(pd.DataFrame([r for rows in by_state.values() for r in rows]), out / "state_sites.geojson")
    plumes = read_nj_cea(raw / "nj" / "cea_tce_pce.geojson")
    (out / "nj_plumes.geojson").write_text(json.dumps(plumes, separators=(",", ":")), encoding="utf-8")
    groups = {"MI": read_mi(raw / "mi" / "part201_chlorinated.geojson"),
              "VT": read_vt(raw / "vt" / "hazsites_chlorinated.geojson")}
    n_groups = geo.write(pd.DataFrame([r for rows in groups.values() for r in rows]), out / "chlorinated_sites.geojson")
    return {"state_sites": n_points, "state_sites_by_state": {k: len(v) for k, v in by_state.items()},
            "chlorinated_sites": n_groups, "chlorinated_sites_by_state": {k: len(v) for k, v in groups.items()},
            "nj_plumes": len(plumes["features"])}
