import json

import pandas as pd

from solventmap import geo


def test_drops_missing_and_bad_coordinates(tmp_path):
    df = pd.DataFrame([
        {"id": "a", "lat": 40.0, "lon": -75.0, "chems": ["TCE"]},
        {"id": "b", "lat": None, "lon": -75.0, "chems": ["PCE"]},
        {"id": "c", "lat": 400.0, "lon": -75.0, "chems": ["PCE"]},
        {"id": "d", "lat": float("nan"), "lon": float("nan"), "chems": []},
    ])
    n = geo.write(df, tmp_path / "x.geojson")
    gj = json.loads((tmp_path / "x.geojson").read_text())
    assert n == 1
    f = gj["features"][0]
    assert f["geometry"]["coordinates"] == [-75.0, 40.0]
    assert f["properties"] == {"id": "a", "chems": ["TCE"]}
