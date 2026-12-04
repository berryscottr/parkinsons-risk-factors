import json

import pandas as pd

from solventmap import superfund

COLS = ["Site Name", "EPA ID", "City", "County", "State", "ZIP Code", "Latitude", "Longitude", "Region",
        "NPL Status", "Superfund Alternative Agreement", "Federal Facility", "Operable Unit Number",
        "Sequence ID", "Decision Document Type", "Actual Completion Date", "Fiscal Year", "Media",
        "Contaminant Name"]


def _row(site, epa_id, media, chem, fy="2001", lat="41.6", lon="-070.89"):
    return [site, epa_id, "FAIRHAVEN", "BRISTOL", "MA", "02719", lat, lon, "01", "Currently on the Final NPL",
            "N", "N", "01", "1", "Record of Decision", "2001-03-10", fy, media, chem]


def _workbook(tmp_path, rows):
    # The real file has a title line above the header row.
    title = [["Contaminant of concern data from Superfund decision documents"] + [None] * (len(COLS) - 1)]
    df = pd.DataFrame(title + [COLS] + rows)
    p = tmp_path / "coc.xlsx"
    df.to_excel(p, header=False, index=False)
    return p


def test_read_and_rollup(tmp_path):
    p = _workbook(tmp_path, [
        _row("ACME PLANT", "MAD1", "Groundwater", "TRICHLOROETHENE", fy="1995"),
        _row("ACME PLANT", "MAD1", "Soil Gas", "TETRACHLOROETHENE", fy="2012"),
        _row("ACME PLANT", "MAD1", "Soil", "LEAD"),
        _row("OTHER SITE", "MAD2", "Soil", "1,1,1-TRICHLOROETHANE"),
        _row("THIRD SITE", "MAD3", "Groundwater", "TETRACHLOROETHENE", lat="", lon=""),
    ])
    rows = superfund.read(p)
    assert set(rows["EPA ID"]) == {"MAD1", "MAD3"}
    s = superfund.sites(rows).set_index("epa_id")
    a = s.loc["MAD1"]
    assert a["chems"] == ["PCE", "TCE"]
    assert a["groundwater"] and a["vapor"]
    assert a["latest_decision_fy"] == 2012
    assert abs(a["lon"] + 70.89) < 1e-9  # "-070.89" parses
    assert pd.isna(s.loc["MAD3"]["lat"])  # kept, dropped later by geo.write


def test_npl_dates_join_by_epa_id(tmp_path):
    p = tmp_path / "npl.geojson"
    p.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": None, "properties": {
            "Site_EPA_ID": "MAD1", "Status": "Deleted NPL Site", "Proposed_Date": "06/24/1988",
            "Listing_Date": "03/31/1989", "Construction_Completion_Date": "03/02/1993", "Deletion_Date": "07/26/1996"}},
        {"type": "Feature", "geometry": None, "properties": {
            "Site_EPA_ID": "MAD3", "Proposed_Date": None, "Listing_Date": "08/30/1990",
            "Construction_Completion_Date": None, "Deletion_Date": None}},
    ]}), encoding="utf-8")
    dates = superfund.read_npl_dates(p)
    assert dates["MAD1"] == {"start": 1988, "built": 1993, "end": 1996}
    assert dates["MAD3"] == {"start": 1990, "built": None, "end": None}
    xl = _workbook(tmp_path, [_row("ACME PLANT", "MAD1", "Groundwater", "TRICHLOROETHENE"),
                              _row("SAA SITE", "MAD9", "Groundwater", "TRICHLOROETHENE")])
    s = superfund.sites(superfund.read(xl), dates).set_index("epa_id")
    assert s.loc["MAD1", "end"] == 1996
    assert pd.isna(s.loc["MAD9", "start"])  # not on the NPL list: no dates
