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


def test_read_ny_one_record_per_site(tmp_path):
    p = tmp_path / "ny.csv"
    head = ("program_number,program_type,program_facility_name,siteclass,locality,county,latitude,longitude,"
            "contaminants\n")
    p.write_text(head + "\n".join([
        "130006,HW,SHORE REALTY CORP,04,Glenwood Landing,Nassau,40.8227,-73.6465,tetrachloroethene (PCE)",
        "130006,HW,SHORE REALTY CORP,04,Glenwood Landing,Nassau,40.8227,-73.6465,trichloroethene (TCE)",
        "130006,HW,SHORE REALTY CORP,04,Glenwood Landing,Nassau,40.8227,-73.6465,tetrachloroethene (PCE)",
        "C1,BCP,Main St,A,Endicott (V),Broome,42.9,-78.8,trichloroethene (TCE)",
        "C2,BCP,No Coordinates,A,Yonkers,Westchester,,,trichloroethene (TCE)",
    ]) + "\n", encoding="utf-8")
    a, b = states.read_ny(p)
    assert a["id"] == "130006" and a["chems"] == ["PCE", "TCE"] and a["name"] == "Shore Realty Corp"
    assert a["status"] == "Closed; needs continued site management" and not a["open"]
    assert a["detail"] == "State Superfund Program, site 130006"
    assert b["id"] == "C1" and b["open"] and b["status"] == "Active" and b["city"] == "Endicott"


def test_read_nm_needs_tce_or_pce_named(tmp_path):
    scp = _gj(tmp_path, "scp.geojson", [
        _pt({"NAME": "Main St Cleaners", "CITY": "Roswell", "CONTAMINANTS_OF_CONCERN": "PCE/TCE",
             "MEDIA_IMPACTED": "groundwater, soil vapor"}),
        _pt({"NAME": "Old Plant", "CITY": "Hobbs", "CONTAMINANTS_OF_CONCERN": "chlorinated solvents"}),
    ])
    vrp = _gj(tmp_path, "vrp.geojson", [
        _pt({"VRP_ID_NUM": 7, "SITE_NAME": "Mall", "CITY_TOWN_COUNTY": "Albuquerque, Bernalillo",
             "CONTAMINATION_TYPE": "PCE and daughter products", "STATUS": "Closed"}),
        _pt({"VRP_ID_NUM": 8, "SITE_NAME": "Range", "CONTAMINATION_TYPE": "Lead - firing range.", "STATUS": "Active"}),
    ])
    a, b = states.read_nm(scp, vrp)
    assert a["chems"] == ["PCE", "TCE"] and a["open"] and a["vapor"]
    assert b["id"] == "NMVRP-7" and b["city"] == "Albuquerque" and b["status"] == "Closed" and not b["open"]


def test_read_fl_dry_cleaners_drop_staff(tmp_path):
    p = _gj(tmp_path, "fl.geojson", [
        _pt({"ERIC_ID": "ERIC_1", "NAME": "DRY CLEAN USA", "CITY": "Coral Springs", "STATUS": "ONHOLD",
             "MANAGER": "A Person",
             "DOCUMENTS": "https://prodenv.dep.state.fl.us/DepNexus/public/electronic-documents/ERIC_1/gis-facility!search"}),
        _pt({"ERIC_ID": "ERIC_2", "NAME": "Spot", "CITY": "Tampa", "STATUS": "CLOSED",
             "DOCUMENTS": "javascript:alert(1)"}),
    ])
    a, b = states.read_fl(p)
    assert a["status"] == "On hold" and a["open"] and a["url"].endswith("ERIC_1/gis-facility!search")
    assert b["status"] == "Closed" and not b["open"] and b["url"] == states.LINKS["FL"]  # only DEP links pass through
    assert "A Person" not in json.dumps([a, b])


def test_read_mi_chlorinated_group_only(tmp_path):
    p = _gj(tmp_path, "mi.geojson", [
        _pt({"SiteID": "01", "SiteName": "FORMER PARTS CO", "City": "Harrisville", "Latitude": 44.6, "Longitude": -83.3,
             "Contaminants": "Chlorinated Volatile and Semi Volatile Organic Compounds, Lead",
             "RiskCondition": "Risks Present and Require Action in Short-term", "ProjectManaager": "A Person"}),
        _pt({"SiteID": "02", "SiteName": "Closed", "City": "X", "Latitude": 44.0, "Longitude": -83.0,
             "Contaminants": "Chlorinated Volatile and Semi Volatile Organic Compounds",
             "RiskCondition": "Risk Controlled"}),
        _pt({"SiteID": "03", "SiteName": "Gas", "City": "X", "Latitude": 44.0, "Longitude": -83.0,
             "Contaminants": "Petroleum Volatile and Semi Volatile Organic Compounds"}),
    ])
    a, b = states.read_mi(p)
    assert a["kind"] == "chlorinated" and a["open"] and "chems" not in a  # never counted as TCE/PCE
    assert not b["open"]
    assert "A Person" not in json.dumps([a, b])


def test_read_vt_status_and_links(tmp_path):
    p = _gj(tmp_path, "vt.geojson", [
        _pt({"SiteNumber": 770002, "SiteName": "* Bennington Landfill", "Town": "Bennington", "LatY": 42.9,
             "LongX": -73.2,
             "Contaminants": "Chlorinated Solvents, PCB", "Source_Of_Contamination": "Dry Cleaner", "Staff": "A Person",
             "DocLink": "https://anrweb.vt.gov/DEC/ERT/HazSites.aspx?site=770002"}),
        _pt({"SiteNumber": 5, "SiteName": "Old Mill", "Town": "Barre", "LatY": 44.2, "LongX": -72.5,
             "Contaminants": "Chlorinated Solvents", "ClosureDate": 1224460800000, "DocLink": "http://evil.example"}),
    ])
    a, b = states.read_vt(p)
    assert a["name"] == "Bennington Landfill" and a["open"] and a["detail"] == "Dry Cleaner"
    assert a["url"].endswith("site=770002")
    assert b["status"] == "Closed in 2008" and not b["open"] and b["url"].startswith("https://anrweb.vt.gov/")
    assert "A Person" not in json.dumps([a, b])
