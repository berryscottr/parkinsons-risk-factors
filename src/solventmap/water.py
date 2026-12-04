"""Public water systems that broke the federal TCE or PCE limit, by county served.

Source: EPA ECHO SDWA download (SDWIS), https://echo.epa.gov/files/echodownloads/SDWA_latest_downloads.zip
Only health-based violations count here: a test result over the maximum contaminant level (5 ug/L for each),
violation codes 01 (single sample) and 02 (running average). Missed tests and paperwork are left out.
Contact names, emails and phone numbers in the source are never read into the output.
"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import pandas as pd

from . import chemicals

URL = "https://echo.epa.gov/files/echodownloads/SDWA_latest_downloads.zip"
CONTAMINANTS = {"2984": chemicals.TCE, "2987": chemicals.PCE}
MCL_VIOLATIONS = {"01", "02"}
SYSTEM_TYPES = {"CWS": "community", "NTNCWS": "workplace or school", "TNCWS": "other public"}
SOURCES = {"GW": "groundwater", "GWP": "groundwater", "SW": "surface water", "SWP": "surface water",
           "GU": "groundwater", "GUP": "groundwater"}

VIOL_COLS = ["PWSID", "VIOLATION_ID", "VIOLATION_CODE", "CONTAMINANT_CODE", "VIOL_MEASURE", "UNIT_OF_MEASURE",
             "NON_COMPL_PER_BEGIN_DATE", "NON_COMPL_PER_END_DATE", "VIOLATION_STATUS"]
SYSTEM_COLS = ["PWSID", "PWS_NAME", "PWS_ACTIVITY_CODE", "PWS_TYPE_CODE", "POPULATION_SERVED_COUNT",
               "PRIMARY_SOURCE_CODE"]


def _open(z: zipfile.ZipFile, name: str):
    return z.open(name)


def read_violations(z: zipfile.ZipFile, chunksize: int = 1_000_000) -> pd.DataFrame:
    """TCE/PCE limit violations, one row per violation (the source repeats rows per enforcement action)."""
    parts = []
    for ch in pd.read_csv(_open(z, "SDWA_VIOLATIONS_ENFORCEMENT.csv"), usecols=VIOL_COLS, dtype=str,
                          chunksize=chunksize):
        parts.append(ch[ch["CONTAMINANT_CODE"].isin(CONTAMINANTS) & ch["VIOLATION_CODE"].isin(MCL_VIOLATIONS)])
    v = pd.concat(parts, ignore_index=True).drop_duplicates(["PWSID", "VIOLATION_ID"])  # IDs repeat across systems
    v["chem"] = v["CONTAMINANT_CODE"].map(CONTAMINANTS)
    v["year"] = pd.to_datetime(v["NON_COMPL_PER_BEGIN_DATE"], format="%m/%d/%Y", errors="coerce").dt.year
    m = pd.to_numeric(v["VIOL_MEASURE"], errors="coerce")
    unit = v["UNIT_OF_MEASURE"].fillna("").str.upper()
    v["ug_l"] = m.where(unit != "MG/L", m * 1000)
    v["open"] = ~v["VIOLATION_STATUS"].isin(["Resolved", "Archived"])
    return v


def read_systems(z: zipfile.ZipFile, pwsids: set[str]) -> pd.DataFrame:
    s = pd.read_csv(_open(z, "SDWA_PUB_WATER_SYSTEMS.csv"), usecols=SYSTEM_COLS, dtype=str)
    return s[s["PWSID"].isin(pwsids)].drop_duplicates("PWSID")


def read_counties(z: zipfile.ZipFile, pwsids: set[str]) -> pd.DataFrame:
    """PWSID -> 5-digit county FIPS for every county a system says it serves."""
    g = pd.read_csv(_open(z, "SDWA_GEOGRAPHIC_AREAS.csv"),
                    usecols=["PWSID", "AREA_TYPE_CODE", "STATE_SERVED", "ANSI_ENTITY_CODE"], dtype=str)
    g = g[(g["AREA_TYPE_CODE"] == "CN") & g["PWSID"].isin(pwsids) & g["ANSI_ENTITY_CODE"].notna()].copy()
    ref = pd.read_csv(_open(z, "SDWA_REF_ANSI_AREAS.csv"), dtype=str)
    state_fips = dict(zip(ref["STATE_CODE"], ref["ANSI_STATE_CODE"], strict=True))
    # STATE_SERVED is sometimes blank; the PWSID starts with the state code.
    st = g["STATE_SERVED"].fillna(g["PWSID"].str[:2])
    g["county"] = st.map(state_fips) + g["ANSI_ENTITY_CODE"].str.zfill(3)
    return g.dropna(subset=["county"])[["PWSID", "county"]].drop_duplicates()


def county_names(z: zipfile.ZipFile) -> dict[str, str]:
    ref = pd.read_csv(_open(z, "SDWA_REF_ANSI_AREAS.csv"), dtype=str)
    return {s + e.zfill(3): n for s, e, n in zip(ref["ANSI_STATE_CODE"], ref["ANSI_ENTITY_CODE"], ref["ANSI_NAME"],
                                                strict=True)}


def summarize(viol: pd.DataFrame, systems: pd.DataFrame) -> list[dict]:
    """One record per water system with at least one TCE/PCE limit violation."""
    sys_by_id = systems.set_index("PWSID")
    out = []
    for pwsid, g in viol.groupby("PWSID"):
        s = sys_by_id.loc[pwsid] if pwsid in sys_by_id.index else None
        pop = pd.to_numeric(s["POPULATION_SERVED_COUNT"], errors="coerce") if s is not None else None
        years = g["year"].dropna()
        out.append({
            "id": pwsid,
            "name": str(s["PWS_NAME"]).strip().title() if s is not None else pwsid,
            "type": SYSTEM_TYPES.get(s["PWS_TYPE_CODE"], "public") if s is not None else "public",
            "source": SOURCES.get(s["PRIMARY_SOURCE_CODE"], "") if s is not None else "",
            "active": bool(s is not None and s["PWS_ACTIVITY_CODE"] == "A"),
            "pop": int(pop) if pop is not None and not pd.isna(pop) else None,
            "chems": sorted(set(g["chem"])),
            "violations": int(len(g)),
            "first_year": int(years.min()) if len(years) else None,
            "last_year": int(years.max()) if len(years) else None,
            "open": bool(g["open"].any()),
            "max_ug_l": round(float(g["ug_l"].max()), 2) if g["ug_l"].notna().any() else None,
        })
    return out


def sort_key(r: dict) -> tuple:
    """Community systems (where homes get water) first, then still-operating ones, then most recent, then biggest."""
    return (r["type"] != "community", not r["active"], -(r["last_year"] or 0), -(r["pop"] or 0))


def build(zip_path: Path | str, out_path: Path) -> dict:
    with zipfile.ZipFile(zip_path) as z:
        viol = read_violations(z)
        ids = set(viol["PWSID"])
        systems = read_systems(z, ids)
        counties = read_counties(z, ids)
        names = county_names(z)
    recs = {r["id"]: r for r in summarize(viol, systems)}
    # Every county gets an entry so the page can name it even when no system there broke a limit.
    by_county: dict[str, dict] = {fips: {"name": name, "systems": []} for fips, name in names.items()}
    for pwsid, county in counties.itertuples(index=False):
        entry = by_county.setdefault(county, {"name": names.get(county, ""), "systems": []})
        entry["systems"].append(recs[pwsid])
    for entry in by_county.values():
        entry["systems"].sort(key=sort_key)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(by_county, separators=(",", ":")), encoding="utf-8")
    return {
        "water_systems": len(recs),
        "water_systems_without_county": len(set(recs) - set(counties["PWSID"])),
        "water_counties": sum(1 for e in by_county.values() if e["systems"]),
    }
