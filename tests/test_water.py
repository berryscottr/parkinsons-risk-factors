import json
import zipfile

from solventmap import water

VIOL_HEAD = ("SUBMISSIONYEARQUARTER,PWSID,VIOLATION_ID,VIOLATION_CODE,CONTAMINANT_CODE,VIOL_MEASURE,UNIT_OF_MEASURE,"
             "NON_COMPL_PER_BEGIN_DATE,NON_COMPL_PER_END_DATE,VIOLATION_STATUS,ENFORCEMENT_ID\n")


def _viol(pwsid, vid, code, cont, measure="6", unit="UG/L", begin="01/01/2015", status="Resolved", enf="E1"):
    return f"2026Q3,{pwsid},{vid},{code},{cont},{measure},{unit},{begin},12/31/2015,{status},{enf}\n"


def _sdwa_zip(tmp_path):
    viol = VIOL_HEAD + "".join([
        _viol("PA0000001", "100", "02", "2984"),
        _viol("PA0000001", "100", "02", "2984", enf="E2"),        # same violation, second enforcement row
        _viol("PA0000001", "101", "01", "2987", measure="0.009", unit="MG/L", begin="03/01/2019",
              status="Unaddressed"),
        _viol("PA0000001", "102", "03", "2984"),                  # missed test: not health-based, dropped
        _viol("NJ0000002", "100", "02", "2984", begin="06/01/2010"),  # same VIOLATION_ID, different system
        _viol("NJ0000003", "200", "02", "1040"),                  # nitrate: not TCE/PCE
    ])
    systems = ("PWSID,PWS_NAME,PWS_ACTIVITY_CODE,PWS_TYPE_CODE,POPULATION_SERVED_COUNT,PRIMARY_SOURCE_CODE,"
               "ADMIN_NAME,PHONE_NUMBER\n"
               "PA0000001,SMALLTOWN MUNI AUTH,A,CWS,974,GW,DOE JANE,555-0100\n"
               "NJ0000002,ACME PLANT,I,NTNCWS,50,SW,ROE RICHARD,555-0101\n")
    geo = ("PWSID,AREA_TYPE_CODE,STATE_SERVED,ANSI_ENTITY_CODE,CITY_SERVED\n"
           "PA0000001,CN,,017,\n"          # blank state: taken from the PWSID
           "PA0000001,CT,PA,,SMALLTOWN\n"  # city row ignored
           "NJ0000002,CN,NJ,021,\n")
    ref = ("ANSI_STATE_CODE,ANSI_ENTITY_CODE,ANSI_NAME,STATE_CODE\n"
           "42,017,Bucks,PA\n34,021,Mercer,NJ\n30,031,Gallatin,MT\n")
    p = tmp_path / "sdwa.zip"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("SDWA_VIOLATIONS_ENFORCEMENT.csv", viol)
        z.writestr("SDWA_PUB_WATER_SYSTEMS.csv", systems)
        z.writestr("SDWA_GEOGRAPHIC_AREAS.csv", geo)
        z.writestr("SDWA_REF_ANSI_AREAS.csv", ref)
    return p


def test_build_by_county(tmp_path):
    out = tmp_path / "water.json"
    stats = water.build(_sdwa_zip(tmp_path), out)
    assert stats == {"water_systems": 2, "water_systems_without_county": 0, "water_counties": 2}
    d = json.loads(out.read_text())
    bucks = d["42017"]
    assert bucks["name"] == "Bucks"
    (s,) = bucks["systems"]
    assert s["name"] == "Smalltown Muni Auth" and s["type"] == "community" and s["source"] == "groundwater"
    assert s["chems"] == ["PCE", "TCE"] and s["violations"] == 2
    assert (s["first_year"], s["last_year"]) == (2015, 2019)
    assert s["open"] is True and s["active"] is True and s["pop"] == 974
    assert s["max_ug_l"] == 9.0  # 0.009 mg/L converted
    assert d["34021"]["systems"][0]["violations"] == 1  # shared VIOLATION_ID kept per system
    assert d["30031"] == {"name": "Gallatin", "systems": []}  # named even with no violations


def test_no_contact_details_published(tmp_path):
    out = tmp_path / "water.json"
    water.build(_sdwa_zip(tmp_path), out)
    text = out.read_text()
    assert "DOE" not in text.upper() and "555-" not in text


def test_community_systems_listed_first():
    recs = [
        {"id": "a", "type": "workplace or school", "active": True, "last_year": 2024, "pop": 50},
        {"id": "b", "type": "community", "active": False, "last_year": 2020, "pop": 900},
        {"id": "c", "type": "community", "active": True, "last_year": 2010, "pop": 100},
        {"id": "d", "type": "community", "active": True, "last_year": 2018, "pop": 100},
    ]
    assert [r["id"] for r in sorted(recs, key=water.sort_key)] == ["d", "c", "b", "a"]
