from solventmap import arcgis


class FakeResponse:
    def __init__(self, data):
        self.data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self.data


def test_pages_until_short_batch_and_sorts_by_layer_id(monkeypatch):
    calls = []

    def fake_get(url, params, timeout):
        calls.append((url, dict(params)))
        if not url.endswith("/query"):
            return FakeResponse({"fields": [{"name": "SITE_OID", "type": "esriFieldTypeOID"}]})
        n = 2 if params["resultOffset"] == 0 else 1
        return FakeResponse({"features": [{"type": "Feature", "properties": {}, "geometry": None}] * n})

    monkeypatch.setattr(arcgis.requests, "get", fake_get)
    fc = arcgis.fetch_layer("https://example.test/MapServer/1", page=2)
    assert len(fc["features"]) == 3
    queries = [p for u, p in calls if u.endswith("/query")]
    assert [q["resultOffset"] for q in queries] == [0, 2]
    assert all(q["orderByFields"] == "SITE_OID" for q in queries)


def test_no_id_field_means_no_sort(monkeypatch):
    def fake_get(url, params, timeout):
        if not url.endswith("/query"):
            return FakeResponse({"fields": [{"name": "Name", "type": "esriFieldTypeString"}]})
        assert "orderByFields" not in params
        return FakeResponse({"features": []})

    monkeypatch.setattr(arcgis.requests, "get", fake_get)
    assert arcgis.fetch_layer("https://example.test/MapServer/2")["features"] == []
