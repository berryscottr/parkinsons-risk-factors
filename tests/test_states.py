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
           "POTENTIAL_CONTAMINANTS_OF_CONCERN,POTENTIAL_MEDIA_OF_CONCERN,BEGIN_DATE,LEAK_REPORTED_DATE,STATUS_DATE,"
           "NO_FURTHER_ACTION_DATE\n")


def test_read_ca(tmp_path):
    p = tmp_path / "ca.csv"
    p.write_text(CA_HEAD + "\n".join([
        'T1,ACME CLEANERS,SAN JOSE,37.3,-121.9,Cleanup Program Site,Open - Remediation,XYZ,'
        '"Tetrachloroethylene (PCE)","Soil Vapor, Indoor Air, Aquifer used for drinking water supply",'
        '1996-02-01T00:00:00Z,1994-05-01T00:00:00Z,2020-01-01T00:00:00Z,',
        'T2,GAS STATION,FRESNO,36.7,-119.8,LUST Cleanup Site,Open - Site Assessment,XYZ,Gasoline,Soil,,,,',
        'T3,INFO ONLY,FRESNO,36.7,-119.8,Non-Case Information,Informational Item,XYZ,Trichloroethylene (TCE),Soil,,,,',
        'T4,NO COORDS,FRESNO,,,Cleanup Program Site,Completed - Case Closed,XYZ,Trichloroethylene (TCE),Soil,,,,',
        'T5,OLD SHOP,FRESNO,36.7,-119.8,Cleanup Program Site,Completed - Case Closed,XYZ,Trichloroethylene (TCE),Soil,'
        '1990-01-01T00:00:00Z,,2011-03-01T00:00:00Z,2009-06-01T00:00:00Z',
    ]) + "\n", encoding="utf-8")
    s, old = states.read_ca(p)
    assert (s["start"], s["end"]) == (1994, None)  # open: earliest of begin and leak-reported, no end
    assert (old["start"], old["end"]) == (1990, 2009)  # closed: the no-further-action year
    assert s["kind"] == "potential"  # GeoTracker lists *potential* contaminants of concern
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


def test_dated_drops_bad_or_open_end_years():
    assert states.dated(1995, 2003, False) == {"start": 1995, "end": 2003}
    assert states.dated(1995, 2003, True) == {"start": 1995, "end": None}
    assert states.dated(2005, 2003, False) == {"start": 2005, "end": None}
    assert states.dated(None, 2003, False) == {"start": None, "end": 2003}
    assert states._iso_year("") is None and states._iso_year("1888-01-01") is None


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
    assert a["kind"] == b["kind"] == "potential"  # "wastes known or thought to be disposed"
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


def test_ga_pdf_chems_exact_names():
    text = "Acetone Dichloroethylene, N.O.S.\nTetrachloroethene Trichloroethene\n1,1,1-Trichloroethane"
    assert states.ga_pdf_chems(text) == ["PCE", "TCE"]
    assert states.ga_pdf_chems("1,1,1-Trichloroethane 1,1,2,2-Tetrachloroethane Vinyl Chloride") == []


def test_read_ga_uses_pdf_and_drops_owner(tmp_path, monkeypatch):
    ga = tmp_path / "ga"
    (ga / "pdf").mkdir(parents=True)
    for n in (10970, 10971):
        (ga / "pdf" / f"{n}.pdf").write_bytes(b"%PDF-")
    _gj(ga, "hsi.geojson", [
        _pt({"HSI__": 10970, "Site_Name": "Paul Smith Dry Cleaner (Former)", "City": "Gainesville", "Class": "II",
             "Site_Summa": "https://api.knack.com/v1/x/10970.pdf"}),
        _pt({"HSI__": 10971, "Site_Name": "Wood Preserving", "City": "Savannah", "Class": "V",
             "Site_Summa": "https://api.knack.com/v1/x/10971.pdf"}),
        _pt({"HSI__": 10972, "Site_Name": "No PDF yet", "City": "Macon", "Class": "I"}),
    ])
    texts = {"10970": "LAST KNOWN PROPERTY OWNER: Some Owner LLC\nTetrachloroethene Trichloroethene",
             "10971": "Creosote Pentachlorophenol"}
    monkeypatch.setattr(states, "_pdf_text", lambda path: texts[path.stem])
    (s,) = states.read_ga(ga)
    assert s["id"] == "GA-10970" and s["chems"] == ["PCE", "TCE"] and s["open"]
    assert s["status"].startswith("Class II: Needs more study")
    assert s["url"] == "https://api.knack.com/v1/x/10970.pdf"
    assert "Owner" not in json.dumps(s)


def test_read_az_confirmed_and_likely_dry_cleaners(tmp_path):
    p = _gj(tmp_path, "az.geojson", [
        _pt({"SITE_NAME": "Colonia Verde", "SITE_TYPE": "Dry Cleaner", "SITE_CODE": "1", "SITE_STATUS": "Closed",
             "CITY": "Tucson", "COCS": "Tetrachloroethene (PCE)", "MEDIA": "Soil"}),
        _pt({"SITE_NAME": "Gainey Cleaners", "SITE_TYPE": "Dry Cleaner", "SITE_CODE": "2", "SITE_STATUS": "Active",
             "CITY": "Scottsdale", "COCS": "Solvents", "MEDIA": "Air, Soil"}),
        _pt({"SITE_NAME": "Rocket Plant", "SITE_TYPE": "Industrial Soil", "SITE_CODE": "3", "SITE_STATUS": "Active",
             "CITY": "Mesa", "COCS": "Sodium azide, perchlorate"}),
    ])
    a, b = states.read_az(p)
    assert a["kind"] == "cleanup" and a["chems"] == ["PCE"] and not a["open"]
    assert b["kind"] == "dry_cleaner" and b["open"] and b["indoor_air"]


def test_read_mo_names_and_status(tmp_path):
    p = _gj(tmp_path, "mo.geojson", [
        _pt({"SMARSID": "10976", "SITENAME": "Community Laundromat", "CITY": "Ava",
             "SITESTAT": "Long-Term Stewardship",
             "CONTAMINS": "Ground Water: Tetrachloroethylene , Trichloroethylene, VOCs; "
                          "Indoor Air: Tetrachloroethylene",
             "URL": "https://dnr.mo.gov/waste-recycling/x",
             "DNRPROGRAM": "DNR/Hazardous Waste Program/Superfund Section"}),
        _pt({"SMARSID": "2", "SITENAME": "Paint Shop", "CITY": "Ava", "SITESTAT": "Active",
             "CONTAMINS": "Soil: 1,1,1-Trichloroethane, Lead", "URL": None}),
        _pt({"SMARSID": "3", "SITENAME": "Plant", "CITY": "Ava", "SITESTAT": "Active",
             "CONTAMINS": "Ground Water: Trichloroethylene", "URL": "http://evil.example"}),
    ])
    a, b = states.read_mo(p)
    assert a["kind"] == "cleanup" and a["found_in"] == "groundwater, indoor air"
    assert a["chems"] == ["PCE", "TCE"] and not a["open"] and a["indoor_air"] and a["detail"] == "Superfund Section"
    assert b["open"] and b["url"] == states.LINKS["MO"]


def test_read_tn_health_reviews(tmp_path):
    p = _gj(tmp_path, "tn.geojson", [
        _pt({"OBJECTID": 11, "Name": "Tiger Cleaners", "City": "Memphis", "Media_1": "Indoor Air",
             "Chemicals": "PCE, TCE, DCE", "Document_1new": "https://tn.gov/content/dam/tn/health/documents/x.pdf"}),
        _pt({"OBJECTID": 12, "Name": "Smelter", "City": "X", "Media_1": "Soil", "Chemicals": "Lead"}),
    ])
    (a,) = states.read_tn(p)
    assert a["kind"] == "health" and a["chems"] == ["PCE", "TCE"] and a["indoor_air"]
    assert a["url"] == states.LINKS["TN"]  # the layer's own report links are dead


def test_read_wi_dry_cleaners_open_until_end_date(tmp_path):
    from datetime import UTC, datetime
    p = _gj(tmp_path, "wi.geojson", [
        _pt({"DETAIL_SEQ_NO": 221852, "ACTIVITY_DETAIL_NAME": "ROBINSON DRY CLEANERS",
             "ACTIVITY_DETAIL_NO": "0254221852",
             "LOC_CITY": "Janesville", "END_DATE": 1499662800000}),
        _pt({"DETAIL_SEQ_NO": 5, "ACTIVITY_DETAIL_NAME": "LAUNDRY LAND", "ACTIVITY_DETAIL_NO": "5",
             "LOC_CITY": "Madison", "END_DATE": None}),
    ])
    a, b = states.read_wi(p, today=datetime(2026, 12, 4, tzinfo=UTC))
    assert a["kind"] == "dry_cleaner" and a["status"] == "Closed in 2017" and not a["open"]
    assert a["url"].endswith("dsn=221852") and a["name"] == "Robinson Dry Cleaners"
    assert b["open"] and b["status"] == "Open"


def test_read_in_chlorinated_polygons_one_per_site(tmp_path):
    square = {"type": "Polygon", "coordinates": [[[-86.0, 40.0], [-85.0, 40.0], [-85.0, 41.0], [-86.0, 41.0]]]}
    feat = {"type": "Feature", "geometry": square, "properties": {
        "master_ai_id": 7, "facility_name": "OLD PLATING", "city": "Elkhart", "closure_type": "Pending NFA",
        "contaminants_of_concern": "Chlorinated Compounds; VOCs - Volatile Organic Compounds",
        "regulatory_program": "State Cleanup", "program_documents_url": "https://ecm.idem.in.gov/cs/doc"}}
    other = {**feat, "properties": {**feat["properties"], "master_ai_id": 8, "contaminants_of_concern": "Petroleum"}}
    p = _gj(tmp_path, "in.geojson", [feat, feat, other])
    (a,) = states.read_in(p)
    assert a["kind"] == "chlorinated" and "chems" not in a and a["open"]
    assert (a["lon"], a["lat"]) == (-85.5, 40.5)


def _ms(year):
    from datetime import UTC, datetime
    return int(datetime(year, 6, 1, tzinfo=UTC).timestamp() * 1000)


def test_state_readers_keep_open_and_close_years(tmp_path):
    az = states.read_az(_gj(tmp_path, "az.geojson", [_pt({
        "SITE_NAME": "Old Plant", "SITE_TYPE": "Industrial", "SITE_CODE": "1", "SITE_STATUS": "Closed", "CITY": "Mesa",
        "COCS": "TCE", "MEDIA": "Groundwater", "DATE_SITE_ACCEPTED": _ms(1998), "DATE_CLOSED": _ms(2006)})]))
    assert (az[0]["start"], az[0]["end"]) == (1998, 2006)
    wi = states.read_wi(_gj(tmp_path, "wi.geojson", [_pt({
        "DETAIL_SEQ_NO": 1, "ACTIVITY_DETAIL_NAME": "Main St Cleaners", "ACTIVITY_DETAIL_NO": "02-1",
        "LOC_CITY": "Madison", "START_DATE": _ms(2001), "END_DATE": None})]))
    assert (wi[0]["start"], wi[0]["end"], wi[0]["open"]) == (2001, None, True)
    vt = states.read_vt(_gj(tmp_path, "vt.geojson", [{"type": "Feature", "geometry": None, "properties": {
        "SiteNumber": "7", "SiteName": "Shop", "Town": "Barre", "ClosureDate": _ms(2010),
        "Contaminants": "Chlorinated Solvents", "LatY": 44.2, "LongX": -72.5}}]))
    assert (vt[0]["start"], vt[0]["end"]) == (None, 2010)
