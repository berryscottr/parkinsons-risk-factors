"""State site lists that don't record chemicals, but do name the business.

A dry cleaner on a state cleanup list points to PCE, the solvent most of them used, so these sites go on the map as
"likely" (never "confirmed"). Nevada also has a free-text description that sometimes names PCE or TCE; those records
are confirmed. Staff names, owners and contacts are never kept.
"""

from __future__ import annotations

import csv
import io
import json
import re
from pathlib import Path

import pandas as pd

from . import chemicals
from .states import _title, _year, chems_in_text, dated

IL_URL = "https://geoservices.epa.illinois.gov/arcgis/rest/services/Land/SrpSites/MapServer/0"
CT_URL = "https://data.ct.gov/resource/xcxg-6jqp.csv"
PA_URL = "https://maps.pasda.psu.edu/ArcGIS/rest/services/pasda/DEP/MapServer/18"
NV_URL = "https://arcgis.water.nv.gov/arcgis/rest/services/NDEP/BCA_Corrective_Action_Release_Events/FeatureServer/0"
KY_URL = ("https://services.arcgis.com/TosFUe3nXUAksqSj/arcgis/rest/services/"
          "Kentucky_Brownfield_Inventory/FeatureServer/0")
OK_URL = "https://gis.deq.ok.gov/server/rest/services/LandWeb/MapServer/11"
OH_URL = "https://geo.epa.ohio.gov/arcgis/rest/services/OEPA/OEPA_Achievements/MapServer"
SC_PDF = "https://www.des.sc.gov/sites/des/files/media/document/BLWM_DrycleaningSites_FacilityName2023.pdf"
CENSUS_BATCH = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"

LINKS = {
    "IL": "https://epa.illinois.gov/topics/cleanup-programs/srp.html",
    "PA": "https://www.pa.gov/agencies/dep/programs-and-services/land/land-recycling-program",
    "NV": "https://ndep.nv.gov/environmental-cleanup/site-cleanup-program",
    "KY": "https://eec.ky.gov/Environmental-Protection/brownfields/Pages/default.aspx",
    "OK": "https://oklahoma.gov/deq.html",
    "OH": ("https://epa.ohio.gov/divisions-and-offices/environmental-response-revitalization/derr-programs/"
           "voluntary-action-program"),
    "SC": "https://des.sc.gov/programs/bureau-land-waste-management/dry-cleaners/dry-cleaning-facility-restoration-trust-fund",
}

_DRY = re.compile(r"dry[\s-]*clean|\bcleaners\b|martiniz", re.I)
# Businesses called "cleaners" that aren't dry cleaners.
_NOT_DRY = re.compile(r"carpet|\brugs?\b|upholster|janitor|sewer|drain|window|car ?wash|\bauto|truck|\btank|industrial|"
                      r"\bpipe|duct|chimney|septic|pressure|vacuum|\bparts\b|\bpools?\b|gutter", re.I)


def is_dry_cleaner(name: str | None) -> bool:
    name = name if isinstance(name, str) else ""
    return bool(_DRY.search(name)) and not _NOT_DRY.search(name)


def _dry(state: str, site_id, lat, lon, name, city, status: str, is_open: bool, url: str, detail: str = "") -> dict:
    return {
        "id": f"{state}-{site_id}", "state": state, "kind": "dry_cleaner", "lat": float(lat), "lon": float(lon),
        "name": _title(name), "city": _title(city), "chems": [chemicals.PCE],
        "chems_note": "dry-cleaning solvent, usually PCE", "status": status, "open": is_open,
        "indoor_air": False, "vapor": False, "drinking_water": False, "detail": detail, "url": url,
    }


def _features(path: Path | str) -> list[dict]:
    return json.loads(Path(path).read_text(encoding="utf-8"))["features"]


def _xy(f: dict, lat_key: str, lon_key: str):
    p, g = f["properties"], f.get("geometry")
    if p.get(lat_key) not in (None, 0) and p.get(lon_key) not in (None, 0):
        return float(p[lat_key]), float(p[lon_key])
    if g and g.get("type") == "Point":
        return g["coordinates"][1], g["coordinates"][0]
    return None


# ---- Illinois: Site Remediation Program, which tags dry cleaners ----

def read_il(path: Path | str) -> list[dict]:
    out = []
    for f in _features(path):
        p = f["properties"]
        xy = _xy(f, "Latitude", "Longitude")
        named = is_dry_cleaner(p.get("SiteName"))
        if not xy or not (p.get("SiteType") == "Dry Cleaner" or (named and not p.get("SiteType"))):
            continue
        active = p.get("Active") == 1
        out.append(_dry("IL", p.get("IEPAID"), *xy, p.get("SiteName"), p.get("SiteCity"),
                        "Active in the program" if active else "No longer active in the program", active, LINKS["IL"]))
    return out


# ---- Connecticut: list of contaminated or potentially contaminated sites ----

# Fuel-tank (LUST) and PCB cases at a dry cleaner aren't about solvent; Property Transfer Forms I and II mean no
# release was found or it was already cleaned up.
CT_SKIP = re.compile(r"^LUST|^PCB|Form I$|Form II$")


def _ct_name(name: str, program: str) -> str:
    name = (name or "").strip()
    for suffix in (program, "SER", "LUST"):
        if suffix and name.endswith(" " + suffix):
            name = name[: -len(suffix) - 1].strip()
    return name


def read_ct(path: Path | str) -> list[dict]:
    df = pd.read_csv(path, dtype=str)
    sites: dict[str, dict] = {}
    for r in df.itertuples(index=False):
        program = r.case_program if isinstance(r.case_program, str) else ""
        if CT_SKIP.search(program) or not is_dry_cleaner(r.case_name):
            continue
        try:
            lat, lon = float(r.site_id_latitude), float(r.site_id_longitude)
        except (TypeError, ValueError):
            continue
        if pd.isna(lat) or pd.isna(lon):
            continue
        is_open = str(r.case_status) in ("Open", "Pending")
        link = r.react_site_link if str(r.react_site_link).startswith("https://deep-react.service.ct.gov/") else ""
        prev = sites.get(r.site_id_site_id)
        if prev and (prev["open"] or not is_open):
            continue
        sites[r.site_id_site_id] = _dry("CT", r.site_id_site_id, lat, lon, _ct_name(r.case_name, program),
                                        r.official_town, "Open" if is_open else "Closed", is_open, link, program)
    return list(sites.values())


# ---- Pennsylvania: Land Recycling Program cleanup locations ----

def read_pa(path: Path | str) -> list[dict]:
    sites: dict = {}
    for f in _features(path):
        p = f["properties"]
        xy = _xy(f, "LATITUDE", "LONGITUDE")
        if not xy or not is_dry_cleaner(p.get("SITE_NAME")) or p.get("SITE_ID") in sites:
            continue
        active = (p.get("SITE_STATU") or "").upper() == "ACTIVE"
        sites[p.get("SITE_ID")] = _dry("PA", p.get("SITE_ID"), *xy, p.get("SITE_NAME"), "",
                                       "Active" if active else "Inactive", active, LINKS["PA"])
    return list(sites.values())


# ---- Nevada: corrective action release events ----

def read_nv(path: Path | str) -> list[dict]:
    """Records whose description names PCE/TCE (confirmed), and dry cleaners with solvent releases (likely)."""
    out, seen = [], set()
    for f in _features(path):
        p = f["properties"]
        xy = _xy(f, "Lat_Decdeg", "Long_Decdeg")
        event = p.get("EventID") or p.get("AltSiteID")
        if not xy or event in seen:
            continue
        chems = chems_in_text(p.get("ContaminantDesc"))
        dry = is_dry_cleaner(p.get("FacilityName")) and p.get("CONTAMINANT") == "Solvents"
        if not chems and not dry:
            continue
        seen.add(event)
        is_open = (p.get("ClosureStatus") or "").upper() != "CLOSED"
        status = "Open" if is_open else "Closed"
        years = dated(_year(p.get("ReportDate")), _year(p.get("ClosureDate")), is_open)
        if chems:
            out.append({
                "id": f"NV-{event}", "state": "NV", "kind": "cleanup", "lat": xy[0], "lon": xy[1],
                "name": _title(p.get("FacilityName")), "city": _title(p.get("City")), "chems": chems,
                "status": status, "open": is_open, "indoor_air": False, "vapor": False, "drinking_water": False,
                "detail": "", "url": LINKS["NV"], **years,
            })
        else:
            out.append(_dry("NV", event, *xy, p.get("FacilityName"), p.get("City"), status, is_open, LINKS["NV"])
                       | years)
    return out


# ---- Kentucky and Oklahoma brownfields ----

def read_ky(path: Path | str) -> list[dict]:
    """Former dry cleaners whose known contamination is dry-cleaning solvent."""
    out = []
    for f in _features(path):
        p = f["properties"]
        xy = _xy(f, "Latitude", "Longitude")
        was_dry = is_dry_cleaner(p.get("Property_Name")) or "dry clean" in (p.get("Past_Uses") or "").lower()
        solvent = re.search(r"dry.?clean|solvent", p.get("Known_Contamination") or "", re.I)
        if xy and was_dry and solvent:
            out.append(_dry("KY", p.get("Number") or p.get("OBJECTID"), *xy, p.get("Property_Name"), p.get("City"),
                            p.get("Remediation_Status") or "Unknown", True, LINKS["KY"]))
    return out


def read_ok(path: Path | str) -> list[dict]:
    out = []
    for f in _features(path):
        p = f["properties"]
        xy = _xy(f, "Latitude", "Longitude")
        if not xy or "dry cleaner" not in (p.get("Type_of_Site") or "").lower():
            continue
        link = p.get("WebLink") or ""
        status = p.get("Status") or "Unknown"
        out.append(_dry("OK", p.get("OBJECTID"), *xy, p.get("Site_Name"), "", status, "certificate issued" not in
                        status.lower(), link if link.startswith("https://applications.deq.ok.gov/") else LINKS["OK"]))
    return out


# ---- Ohio: Voluntary Action Program "no further action" sites, 2019 on ----

def _oh_name(name: str | None) -> str:
    return re.sub(r",\s*[^,]*$", "", name or "") if (name or "").count(",") else (name or "")


def read_oh(vap_path: Path | str) -> list[dict]:
    """Dry cleaners whose cleanup Ohio closed with a "no further action" letter. (Brownfield grant projects are left
    out: most are Phase I assessments, which don't show contamination.)"""
    out, seen = [], set()
    for f in _features(vap_path):
        p, g = f["properties"], f.get("geometry") or {}
        pts = g.get("coordinates") if g.get("type") in ("Point", "MultiPoint") else None
        if pts:
            lon, lat = pts[0] if g.get("type") == "MultiPoint" else pts
        else:
            lon, lat = p.get("Longitude"), p.get("Latitude")
        if lat is None or not is_dry_cleaner(p.get("Project_Name")) or p.get("Project_ID") in seen:
            continue
        seen.add(p.get("Project_ID"))
        out.append(_dry("OH", p.get("Project_ID"), lat, lon, _oh_name(p.get("Project_Name")), p.get("City"),
                        "Closed: no further action needed, per the program", False, LINKS["OH"],
                        "Voluntary Action Program"))
    return out


# ---- South Carolina: Drycleaning Facility Restoration Trust Fund (PDF, addresses only) ----

SC_RANKED = {"I", "II", "III"}  # ranked for cleanup after assessment; A = initial assessment, N = nothing planned
_SC_ROW = re.compile(r"^TIER\s+(\S+)\s+(\d{5})\s+(.+?)\s+(\d+[A-Z-]*\s[^;]*?)\s*;.*;\s*([^;]+?)\s*$|"
                     r"^TIER\s+(\S+)\s+(\d{5})\s+(.+?)\s+(\d+[A-Z-]*\s[^;]*?)\s*;\s*([^;]+?)\s*$")


def parse_sc(text: str) -> list[dict]:
    """Rows of the DFRTF priority list: tier, file number, name, street, city."""
    rows = []
    for line in text.splitlines():
        m = _SC_ROW.match(line.strip())
        if m:  # the city is after the last ";" (a few rows have two)
            tier, file_no, name, street, city = [g for g in m.groups() if g is not None]
            rows.append({"tier": tier, "file": file_no, "name": name, "street": street, "city": city})
    return rows


def census_geocode(rows: list[dict], post) -> dict[str, tuple[float, float]]:
    """Batch-geocode {id, street, city, state} rows with the Census Geocoder. `post(url, data, files)` returns text."""
    buf = io.StringIO()
    w = csv.writer(buf)
    for r in rows:
        w.writerow([r["id"], r["street"], r["city"], r["state"], ""])
    text = post(CENSUS_BATCH, {"benchmark": "Public_AR_Current"},
                {"addressFile": ("addresses.csv", buf.getvalue(), "text/csv")})
    out = {}
    for rec in csv.reader(io.StringIO(text)):
        if len(rec) >= 6 and rec[2] == "Match":
            lon, lat = rec[5].split(",")
            out[rec[0]] = (float(lat), float(lon))
    return out


def read_sc(rows: list[dict], coords: dict[str, tuple[float, float]]) -> list[dict]:
    out, seen = [], set()
    for r in rows:
        if r["tier"] not in SC_RANKED or r["file"] not in coords or r["file"] in seen:
            continue
        seen.add(r["file"])
        lat, lon = coords[r["file"]]
        out.append(_dry("SC", r["file"], lat, lon, r["name"], r["city"], f"Cleanup priority: tier {r['tier']}", True,
                        LINKS["SC"]))
    return out


# ---- Fetch and build ----

def fetch(raw: Path, force: bool, download, post) -> None:
    from . import arcgis
    from .states import _pdf_text

    layers = [
        (IL_URL, raw / "il" / "srp.geojson", "IEPAID,SiteName,SiteCity,SiteType,Active,Latitude,Longitude"),
        (PA_URL, raw / "pa" / "land_recycling.geojson", "SITE_ID,SITE_NAME,SITE_STATU"),
        (NV_URL, raw / "nv" / "corrective_action.geojson",
         "EventID,AltSiteID,FacilityName,City,CONTAMINANT,ContaminantDesc,ClosureStatus,ReportDate,ClosureDate,"
         "Lat_Decdeg,Long_Decdeg"),
        (KY_URL, raw / "ky" / "brownfields.geojson",
         "OBJECTID,Number,Property_Name,City,Past_Uses,Known_Contamination,Remediation_Status,Latitude,Longitude"),
        (OK_URL, raw / "ok" / "brownfields.geojson",
         "OBJECTID,Site_Name,Type_of_Site,Status,WebLink,Latitude,Longitude"),
    ]
    for url, dest, fields in layers:
        if force or not dest.exists():
            print(f"{dest.parent.name.upper()} {dest.stem} ...", flush=True)
            arcgis.save_layer(url, dest, out_fields=fields)
    dest = raw / "oh" / "vap_nfa.geojson"
    if force or not dest.exists():
        print("OH vap_nfa ...", flush=True)
        arcgis.save_layer(f"{OH_URL}/2", dest, out_fields="Project_ID,Project_Name,City,Status,Latitude,Longitude")
    dest = raw / "ct" / "sites.csv"
    if force or not dest.exists():
        print("CT sites ...", flush=True)
        download(f"{CT_URL}?$limit=200000", dest)
    pdf, geo = raw / "sc" / "dfrtf_sites.pdf", raw / "sc" / "geocoded.json"
    if force or not pdf.exists():
        download(SC_PDF, pdf)
    if force or not geo.exists():
        rows = parse_sc(_pdf_text(pdf))
        coords = census_geocode([{"id": r["file"], "street": r["street"], "city": r["city"], "state": "SC"}
                                 for r in rows if r["tier"] in SC_RANKED], post)
        geo.write_text(json.dumps(coords), encoding="utf-8")


def build(raw: Path) -> dict[str, list[dict]]:
    from .states import _pdf_text

    coords = {k: tuple(v) for k, v in json.loads((raw / "sc" / "geocoded.json").read_text(encoding="utf-8")).items()}
    return {
        "CT": read_ct(raw / "ct" / "sites.csv"),
        "IL": read_il(raw / "il" / "srp.geojson"),
        "KY": read_ky(raw / "ky" / "brownfields.geojson"),
        "NV": read_nv(raw / "nv" / "corrective_action.geojson"),
        "OH": read_oh(raw / "oh" / "vap_nfa.geojson"),
        "OK": read_ok(raw / "ok" / "brownfields.geojson"),
        "PA": read_pa(raw / "pa" / "land_recycling.geojson"),
        "SC": read_sc(parse_sc(_pdf_text(raw / "sc" / "dfrtf_sites.pdf")), coords),
    }
