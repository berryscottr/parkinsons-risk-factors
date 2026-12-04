import pandas as pd
import pytest

from solventmap import tri

HEADER = ["1. YEAR", "2. TRIFD", "4. FACILITY NAME", "5. STREET ADDRESS", "6. CITY", "8. ST", "9. ZIP",
          "12. LATITUDE", "13. LONGITUDE", "23. INDUSTRY SECTOR", "37. CHEMICAL", "40. CAS#",
          "50. UNIT OF MEASURE", "51. 5.1 - FUGITIVE AIR", "52. 5.2 - STACK AIR", "65. ON-SITE RELEASE TOTAL"]


def _row(year, fid, chem, cas, fug, stack, unit="Pounds", lat="40.1", lon="-75.2"):
    return [year, fid, "ACME DEGREASING", "1 MAIN ST", "TOWN", "PA", "19000", lat, lon, "Fabricated Metals",
            chem, cas, unit, fug, stack, str(float(fug or 0) + float(stack or 0))]


def _write(tmp_path, rows, name="2020_us.csv"):
    p = tmp_path / name
    pd.DataFrame(rows, columns=HEADER).to_csv(p, index=False)
    return p


def test_read_year_keeps_only_tce_pce(tmp_path):
    p = _write(tmp_path, [
        _row("2020", "F1", "Trichloroethylene", "79-01-6", "10", "5"),
        _row("2020", "F1", "Toluene", "108-88-3", "100", "100"),
        _row("2020", "F2", "Tetrachloroethylene", "127-18-4", "", "2.5"),
        _row("2020", "F3", "1,2-Dichloroethylene", "540-59-0", "7", "7"),
    ])
    df = tri.read_year(p)
    assert sorted(df["chem"]) == ["PCE", "TCE"]
    assert df.set_index("tri_id").loc["F1", "air_lbs"] == 15
    assert df.set_index("tri_id").loc["F2", "air_lbs"] == 2.5  # blank counts as zero


def test_read_year_rejects_non_pound_units(tmp_path):
    p = _write(tmp_path, [_row("2020", "F1", "Trichloroethylene", "79-01-6", "1", "1", unit="Grams")])
    with pytest.raises(ValueError):
        tri.read_year(p)


def test_facilities_rollup(tmp_path):
    a = _write(tmp_path, [_row("2019", "F1", "Trichloroethylene", "79-01-6", "10", "0"),
                          _row("2019", "F2", "Tetrachloroethylene", "127-18-4", "3", "0")], "2019_us.csv")
    b = _write(tmp_path, [_row("2020", "F1", "Trichloroethylene", "79-01-6", "4", "1"),
                          _row("2020", "F1", "Tetrachloroethylene", "127-18-4", "1", "0")], "2020_us.csv")
    fac = tri.facilities(tri.read_years([a, b])).set_index("tri_id")
    f1 = fac.loc["F1"]
    assert f1["tce_air_lbs_total"] == 15 and f1["tce_air_lbs_last"] == 5
    assert f1["pce_air_lbs_total"] == 1
    assert f1["chems"] == ["PCE", "TCE"] and f1["active"]
    assert f1["city"] == "Town"  # TRI cities arrive upper-case
    f2 = fac.loc["F2"]
    assert not f2["active"] and f2["last_year"] == 2019 and f2["tce_air_lbs_total"] == 0
    # Year by year, TCE and PCE air pounds together.
    assert f1["years"] == [2019, 2020] and f1["air"] == [10.0, 6.0]
    assert f2["years"] == [2019] and f2["air"] == [3.0]
