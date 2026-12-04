"""solventmap: download raw data and build the map layers.

    solventmap fetch --data C:\\solvent-data --years 1987-2024
    solventmap build --data C:\\solvent-data --out site\\data
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import date
from pathlib import Path

import requests

from . import air, dry_cleaners, geo, states, superfund, tri, water

SUPERFUND_COC_URL = "https://semspub.epa.gov/src/document/HQ/406315"
GAZETTEER_TRACTS_URL = "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2020_Gazetteer/2020_Gaz_tracts_national.zip"


def _years(spec: str) -> list[int]:
    a, _, b = spec.partition("-")
    return list(range(int(a), int(b or a) + 1))


def _post(url: str, data: dict, files: dict) -> str:
    r = requests.post(url, data=data, files=files, timeout=600)
    r.raise_for_status()
    return r.text


def _download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with requests.get(url, stream=True, timeout=900) as r:
        r.raise_for_status()
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    tmp.replace(dest)


def fetch(data: Path, years: list[int], force: bool) -> None:
    for y in years:
        dest = data / "raw" / "tri" / f"{y}_us.csv"
        if force or not dest.exists():
            print(f"TRI {y} ...", flush=True)
            _download(tri.URL.format(year=y), dest)
    dest = data / "raw" / "superfund" / "coc.xlsx"
    if force or not dest.exists():
        print("Superfund contaminants of concern ...", flush=True)
        _download(SUPERFUND_COC_URL, dest)
    for chem, name in air.FILE_NAMES.items():
        for r in air.REGIONS:
            dest = data / "raw" / "airtoxscreen" / f"{name}_AMBCONC_R{r}.zip"
            if force or not dest.exists():
                print(f"AirToxScreen {chem} region {r} ...", flush=True)
                _download(air.URL.format(region=r, name=name), dest)
    dest = data / "raw" / "census" / "2020_Gaz_tracts_national.zip"
    if force or not dest.exists():
        print("Census tract points ...", flush=True)
        _download(GAZETTEER_TRACTS_URL, dest)
    dest = data / "raw" / "sdwa" / "SDWA_latest_downloads.zip"
    if force or not dest.exists():
        print("Drinking water violations (about 560 MB) ...", flush=True)
        _download(water.URL, dest)
    dest = data / "raw" / "superfund" / "npl_status.geojson"
    if force or not dest.exists():
        print("Superfund NPL dates ...", flush=True)
        from . import arcgis
        arcgis.save_layer(superfund.NPL_STATUS_URL, dest, out_fields=superfund.NPL_FIELDS)
    states.fetch(data / "raw" / "states", force, _download)
    dry_cleaners.fetch(data / "raw" / "states", force, _download, _post)


def build(data: Path, out: Path) -> dict:
    tri_files = sorted((data / "raw" / "tri").glob("*_us.csv"))
    if not tri_files:
        sys.exit(f"no TRI files in {data / 'raw' / 'tri'}; run `solventmap fetch` first")
    rows = tri.read_years(tri_files)
    fac = tri.facilities(rows)
    n_fac = geo.write(fac, out / "tri_facilities.geojson")

    sf = superfund.sites(superfund.read(data / "raw" / "superfund" / "coc.xlsx"),
                         superfund.read_npl_dates(data / "raw" / "superfund" / "npl_status.geojson"))
    n_sf = geo.write(sf, out / "superfund_sites.geojson")

    tracts = air.build_tracts(data / "raw" / "airtoxscreen")
    points = air.read_tract_points(data / "raw" / "census" / "2020_Gaz_tracts_national.zip")
    air_stats = air.write_cells(tracts, points, out / "air")
    water_stats = water.build(data / "raw" / "sdwa" / "SDWA_latest_downloads.zip", out / "water_by_county.json")
    state_stats = states.build(data / "raw" / "states", out)

    meta = {
        "built": date.today().isoformat(),
        "tri_years": [int(rows["year"].min()), int(rows["year"].max())],
        "tri_facilities": n_fac,
        "superfund_sites": n_sf,
        "air_year": 2020,
        **air_stats,
        **water_stats,
        **state_stats,
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    # The national concern ranking scores every tract with the page's own JavaScript, so it runs under Node.
    script = Path(__file__).resolve().parents[2] / "scripts" / "calibrate.js"
    done = subprocess.run(["node", str(script), str(out)], capture_output=True, text=True, check=True)
    summary = json.loads(done.stdout)
    meta["concern"] = summary["shares"]
    meta["lisa"] = summary["lisa"]  # tracts in LISA clusters and outliers (scripts/lisa.js)
    (out / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="solventmap")
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="download raw source files")
    f.add_argument("--data", type=Path, required=True)
    f.add_argument("--years", default="1987-2024")
    f.add_argument("--force", action="store_true")
    b = sub.add_parser("build", help="build GeoJSON map layers")
    b.add_argument("--data", type=Path, required=True)
    b.add_argument("--out", type=Path, default=Path("site/data"))
    a = p.parse_args(argv)
    if a.cmd == "fetch":
        fetch(a.data, _years(a.years), a.force)
    else:
        print(json.dumps(build(a.data, a.out), indent=2))


if __name__ == "__main__":
    main()
