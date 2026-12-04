import json

from solventmap import states


def test_chems_in_text_handles_real_geotracker_strings():
    f = states.chems_in_text
    assert f("Tetrachloroethylene (PCE), Trichloroethylene (TCE)") == ["PCE", "TCE"]
    assert f("1,1,1-Trichloroethane (TCA), Diesel") == []
    assert f("* Chlorinated Solvents - PCE") == ["PCE"]
    assert f("* TETRACHLOROETHYLENE") == ["PCE"]
    assert f("IEC VI+PCE+TCE+ENTRON INDUSTRIES") == ["PCE", "TCE"]
    assert f("1,1,2,2-Tetrachloroethane") == []
    assert f(None) == []


CA_HEAD = ("GLOBAL_ID,BUSINESS_NAME,CITY,LATITUDE,LONGITUDE,CASE_TYPE,STATUS,CASEWORKER,"
           "POTENTIAL_CONTAMINANTS_OF_CONCERN,POTENTIAL_MEDIA_OF_CONCERN\n")


def test_read_ca(tmp_path):
    p = tmp_path / "ca.csv"
    p.write_text(CA_HEAD + "\n".join([
        'T1,ACME CLEANERS,SAN JOSE,37.3,-121.9,Cleanup Program Site,Open - Remediation,XYZ,'
        '"Tetrachloroethylene (PCE)","Soil Vapor, Indoor Air, Aquifer used for drinking water supply"',
        'T2,GAS STATION,FRESNO,36.7,-119.8,LUST Cleanup Site,Open - Site Assessment,XYZ,Gasoline,Soil',
        'T3,INFO ONLY,FRESNO,36.7,-119.8,Non-Case Information,Informational Item,XYZ,Trichloroethylene (TCE),Soil',
        'T4,NO COORDS,FRESNO,,,Cleanup Program Site,Completed - Case Closed,XYZ,Trichloroethylene (TCE),Soil',
    ]) + "\n", encoding="utf-8")
    (s,) = states.read_ca(p)
    assert s["id"] == "T1" and s["name"] == "Acme Cleaners" and s["city"] == "San Jose"
    assert s["chems"] == ["PCE"] and s["open"] and s["vapor"] and s["indoor_air"] and s["drinking_water"]
    assert "XYZ" not in json.dumps(s)  # caseworker initials never kept
    assert s["url"].endswith("global_id=T1")


def _gj(tmp_path, name, feats):
    p = tmp_path / name
    p.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")
    return p


def _pt(props, lon=-74.5, lat=40.5):
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]}, "properties": props}


def test_read_nj_iec_keeps_only_named_solvents(tmp_path):
    p = _gj(tmp_path, "iec.geojson", [
        _pt({"PREF_ID_NUM": "1", "IEC_TYPE": "Vapor Intrusion", "IEC_DESCRIPTION": "IEC VI+PCE+TCE+SHOP",
             "PI_NAME": "SHOP INC", "MUNICIPALITY_DESC": "Summit City", "RECEPTOR_STATUS": "In Progress",
             "IDENTIFICATION_DATE": 1537502400000}),
        _pt({"PREF_ID_NUM": "2", "IEC_TYPE": "Vapor Intrusion", "IEC_DESCRIPTION": "IEC - VAPOR INTRUSION",
             "PI_NAME": "X", "RECEPTOR_STATUS": "In Progress"}),
        _pt({"PREF_ID_NUM": "3", "IEC_TYPE": "Potable Well Contamination", "IEC_DESCRIPTION": "IEC + POTABLE + PCE",
             "PI_NAME": "Y", "RECEPTOR_STATUS": "Receptor Addressed"}),
    ])
    a, b = states.read_nj_iec(p)
    assert a["chems"] == ["PCE", "TCE"] and a["vapor"] and a["open"]
    assert a["detail"] == "Vapor Intrusion, identified 2018"
    assert b["drinking_water"] and not b["vapor"] and not b["open"]


def test_read_nj_cea_polygons(tmp_path):
    poly = {"type": "Polygon", "coordinates": [[[-74, 40], [-74, 40.01], [-73.99, 40.01], [-74, 40]]]}
    p = _gj(tmp_path, "cea.geojson", [
        {"type": "Feature", "geometry": poly, "properties": {"PREF_ID_NUM": "G1", "CEA_NAME": "FORMER PLANT",
         "MUNICIPALITY": "Mahwah Twp", "TCE": "Yes", "PCE": " ", "ESTABLISHED_DATE": 1224460800000, "DEPTH": 40,
         "ACTIVE_REMEDIATION": "No"}},
        {"type": "Feature", "geometry": poly, "properties": {"PREF_ID_NUM": "G2", "TCE": " ", "PCE": " "}},
    ])
    fc = states.read_nj_cea(p)
    (f,) = fc["features"]
    assert f["properties"] == {"id": "G1", "name": "Former Plant", "city": "Mahwah Twp", "chems": ["TCE"],
                               "since": 2008, "depth_ft": 40, "active_remediation": False}


def test_read_nc_contaminated_only_and_no_staff_contacts(tmp_path):
    p = _gj(tmp_path, "dsca.geojson", [
        _pt({"LocType": "Contaminated", "Site_ID": "DC1", "Site_Name": "Harden Cleaners",
             "Site_Addr": "220 W Harden St, Graham 27253-2828", "Status": "NFA", "Proj_Mngr": "A Person"}),
        _pt({"LocType": "Not A Site", "Site_ID": "DC2", "Site_Name": "Clean Shop", "Status": ""}),
        _pt({"LocType": "Contaminated", "Site_ID": "DC3", "Site_Name": "Main St Cleaners",
             "Site_Addr": "1 Main St, Durham 27701", "Status": "Assessment"}),
    ])
    a, b = states.read_nc(p)
    assert a["city"] == "Graham" and a["status"] == "No further action needed" and not a["open"]
    assert b["status"] == "Being assessed" and b["open"] and b["chems"] == ["PCE"]
    assert "A Person" not in json.dumps([a, b])
