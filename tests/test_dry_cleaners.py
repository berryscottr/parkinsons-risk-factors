import json

from solventmap import dry_cleaners as d
from solventmap import states


def _gj(tmp_path, name, rows, lon=-88.0, lat=41.0):
    p = tmp_path / name
    pt = {"type": "Point", "coordinates": [lon, lat]}
    feats = [{"type": "Feature", "geometry": pt, "properties": r} for r in rows]
    p.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
    return p


def test_dry_cleaner_names():
    yes = ["Royal Cleaners", "One Hour Martinizing", "Former Drycleaner Property", "Dot Dry Cleaner",
           "Bell Laundry & Cleaners"]
    no = ["ABC Carpet Cleaners", "Acme Sewer Cleaners", "Industrial Cleaners Inc", "Joe's Car Wash", "Main St Bakery",
          None, float("nan")]
    assert all(d.is_dry_cleaner(n) for n in yes)
    assert not any(d.is_dry_cleaner(n) for n in no)


def test_title_keeps_apostrophes():
    assert states._title("MASTER'S MARK CLEANERS") == "Master's Mark Cleaners"


def test_read_il_uses_site_type_then_name(tmp_path):
    p = _gj(tmp_path, "il.geojson", [
        {"IEPAID": "1", "SiteName": "Cermak Plaza Associates", "SiteType": "Dry Cleaner", "Active": 0,
         "SiteCity": "Berwyn", "Latitude": 41.8, "Longitude": -87.8, "PM": "A Person"},
        {"IEPAID": "2", "SiteName": "River Oaks Cleaners", "SiteType": None, "Active": 1, "SiteCity": "X",
         "Latitude": 41.0, "Longitude": -87.0},
        {"IEPAID": "3", "SiteName": "Rail Yard", "SiteType": "Railroad", "Active": 1, "SiteCity": "X",
         "Latitude": 41.0, "Longitude": -87.0},
    ])
    a, b = d.read_il(p)
    assert a["kind"] == "dry_cleaner" and not a["open"] and a["lat"] == 41.8
    assert b["open"] and b["name"] == "River Oaks Cleaners"
    assert "A Person" not in json.dumps([a, b])


def test_read_ct_skips_tank_cases_and_keeps_open(tmp_path):
    p = tmp_path / "ct.csv"
    p.write_text(
        "site_id_site_id,react_site_link,case_name,case_program,case_status,official_town,site_id_latitude,"
        "site_id_longitude\n"
        "S1,https://deep-react.service.ct.gov/s/site/a,Best Cleaners Release-Based,Release-Based,Closed,Berlin,"
        "41.6,-72.7\n"
        "S1,https://deep-react.service.ct.gov/s/site/a,Best Cleaners Brownfield - ABC,Brownfield - ABC,Open,Berlin,"
        "41.6,-72.7\n"
        "S2,https://deep-react.service.ct.gov/s/site/b,SHERWOOD CLEANERS LUST,LUST,Open,Plainville,41.6,-72.8\n"
        "S3,http://evil.example,Gates Cleaners (Former) SER,Release-Based,Open,Torrington,41.8,-73.1\n",
        encoding="utf-8")
    a, b = d.read_ct(p)
    assert a["id"] == "CT-S1" and a["open"] and a["name"] == "Best Cleaners"
    assert b["name"] == "Gates Cleaners (Former)" and b["url"] == ""


def test_read_nv_confirmed_and_likely(tmp_path):
    p = _gj(tmp_path, "nv.geojson", [
        {"EventID": 1, "FacilityName": "Mercury Cleaners", "City": "Reno", "CONTAMINANT": "Solvents",
         "ContaminantDesc": "tetrachlorethene (PCE) and trichloroethylene (TCE) in groundwater",
         "ClosureStatus": "OPEN",
         "Lat_Decdeg": 39.5, "Long_Decdeg": -119.8},
        {"EventID": 2, "FacilityName": "Cantrell Cleaners", "City": "X", "CONTAMINANT": "Solvents",
         "ContaminantDesc": "", "ClosureStatus": "CLOSED", "Lat_Decdeg": 36.1, "Long_Decdeg": -115.1},
        {"EventID": 3, "FacilityName": "Big Apple Dry Cleaners", "City": "X", "CONTAMINANT": "Gasoline",
         "Lat_Decdeg": 36.1, "Long_Decdeg": -115.1},
    ])
    a, b = d.read_nv(p)
    assert a["kind"] == "cleanup" and a["chems"] == ["PCE", "TCE"] and a["open"]
    assert b["kind"] == "dry_cleaner" and not b["open"]


def test_parse_and_read_sc():
    text = ("TIER III 51360 60 MINUTE CLEANERS 635 W CAROLINA AVE;  HARTSVILLE\n"
            "TIER N 57270 245 CLEANERS 9139 TWO NOTCH RD;  COLUMBIA\n"
            "TIER II 57185 BRADY'S CLEANERS 1115-A CENTRAL AVE ;  SUMMERVILLE\n"
            "TIER III 50001 ED ROBINSON CLEANERS 1500 ASSEMBLY ST; 200' W OF ASSEMBLY;  COLUMBIA\n")
    rows = d.parse_sc(text)
    assert [(r["name"], r["street"], r["city"]) for r in rows] == [
        ("60 MINUTE CLEANERS", "635 W CAROLINA AVE", "HARTSVILLE"), ("245 CLEANERS", "9139 TWO NOTCH RD", "COLUMBIA"),
        ("BRADY'S CLEANERS", "1115-A CENTRAL AVE", "SUMMERVILLE"),
        ("ED ROBINSON CLEANERS", "1500 ASSEMBLY ST", "COLUMBIA")]
    out = d.read_sc(rows + rows, {"51360": (34.4, -80.1), "57270": (34.0, -81.0)})
    assert [r["id"] for r in out] == ["SC-51360"]  # tier N isn't ranked; no duplicate; no coords, no dot


def test_census_geocode_reads_matches():
    sent = {}

    def post(url, data, files):
        sent["body"] = files["addressFile"][1]
        return ('"1","635 W CAROLINA AVE, HARTSVILLE, SC, ","Match","Exact",'
                '"635 W CAROLINA AVE, HARTSVILLE, SC, 29550",'
                '"-80.07,34.37","1","L"\n"2","NOWHERE, X, SC, ","No_Match"\n')

    out = d.census_geocode([{"id": "1", "street": "635 W CAROLINA AVE", "city": "HARTSVILLE", "state": "SC"},
                            {"id": "2", "street": "NOWHERE", "city": "X", "state": "SC"}], post)
    assert out == {"1": (34.37, -80.07)}
    assert "635 W CAROLINA AVE" in sent["body"]


def test_read_oh_vap_drops_staff_names(tmp_path):
    p = tmp_path / "oh.geojson"
    p.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "MultiPoint", "coordinates": [[-83.09, 40.11]]},
         "properties": {"Project_ID": 9, "Project_Name": "Dublin Cleaners, Columbus", "City": "Columbus",
                        "CP_Name": "Person, A"}},
        {"type": "Feature", "geometry": {"type": "MultiPoint", "coordinates": [[-81.7, 41.4]]},
         "properties": {"Project_ID": 10, "Project_Name": "GMC Powertrain, Parma", "City": "Parma"}},
    ]}), encoding="utf-8")
    (a,) = d.read_oh(p)
    assert a["name"] == "Dublin Cleaners" and a["lat"] == 40.11 and not a["open"]
    assert "Person" not in json.dumps(a)


def test_read_nv_keeps_report_and_closure_years(tmp_path):
    from datetime import UTC, datetime
    ms = lambda y: int(datetime(y, 6, 1, tzinfo=UTC).timestamp() * 1000)  # noqa: E731
    p = _gj(tmp_path, "nv.geojson", [
        {"EventID": 1, "FacilityName": "Plant", "City": "Reno", "CONTAMINANT": "Solvents",
         "ContaminantDesc": "PCE in groundwater", "ClosureStatus": "CLOSED", "ReportDate": ms(1995),
         "ClosureDate": ms(2004), "Lat_Decdeg": 39.5, "Long_Decdeg": -119.8},
        {"EventID": 2, "FacilityName": "Sun Cleaners", "City": "X", "CONTAMINANT": "Solvents",
         "ClosureStatus": "OPEN", "ReportDate": ms(2012), "ClosureDate": None,
         "Lat_Decdeg": 36.1, "Long_Decdeg": -115.1},
    ])
    a, b = d.read_nv(p)
    assert (a["start"], a["end"]) == (1995, 2004)
    assert (b["kind"], b["start"], b["end"]) == ("dry_cleaner", 2012, None)
