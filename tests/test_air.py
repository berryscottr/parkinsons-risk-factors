import json
import zipfile

import pandas as pd

from solventmap import air


def _zip(tmp_path, name, rows):
    csv = "State,EPA Region,County,FIPS,Block,Population,Pollutant Name,Total Conc,PT-StationaryPoint Conc\n"
    csv += "".join(f"KS,EPA Region 7,X,20173,{b},{p},TRICHLOROETHYLENE,{c},0\n" for b, p, c in rows)
    path = tmp_path / name
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(name.replace(".zip", ".csv"), csv)
    return path


def test_blocks_roll_up_to_population_weighted_tracts(tmp_path):
    p = _zip(tmp_path, "T_R7.zip", [
        ("201730001001000", 30, 1.0),
        ("201730001001001", 10, 3.0),   # same tract: (30*1 + 10*3) / 40 = 1.5
        ("201730002001000", 0, 2.0),    # empty tract: plain mean
        ("201730002001001", 0, 4.0),
    ])
    t = air.tract_means(air.read_blocks(p)).set_index("tract")
    assert t.loc["20173000100", "conc"] == 1.5 and t.loc["20173000100", "pop"] == 40
    assert t.loc["20173000200", "conc"] == 3.0


def test_population_percentile():
    conc = pd.Series([0.1, 0.5, 0.5, 2.0])
    pop = pd.Series([100, 50, 50, 800])
    pct = air.pop_percentile(conc, pop)
    assert list(pct.round(1)) == [0.0, 10.0, 10.0, 20.0]  # ties share a percentile


def test_cell_key_handles_negative_longitudes():
    assert air.cell_key(37.7, -97.3) == "37_-98"
    assert air.cell_key(-14.2, -170.7) == "-15_-171"


def test_write_cells(tmp_path):
    tracts = pd.DataFrame({"tract": ["20173000100", "99999999999"], "pop": [40, 1],
                           "tce": [0.0123456, 1.0], "tce_pct": [42.4, 1.0], "pce": [None, 2.0], "pce_pct": [None, 2.0]})
    points = pd.DataFrame({"tract": ["20173000100"], "lat": [37.7], "lon": [-97.3]})
    stats = air.write_cells(tracts, points, tmp_path / "air")
    assert stats == {"air_tracts": 1, "air_tracts_unmatched": 1, "air_cells": 1}
    rows = json.loads((tmp_path / "air" / "37_-98.json").read_text())
    assert rows == [["20173000100", 37.7, -97.3, 0.0123, 42, None, None, 40]]  # last: population
    assert json.loads((tmp_path / "air" / "index.json").read_text()) == ["37_-98"]
