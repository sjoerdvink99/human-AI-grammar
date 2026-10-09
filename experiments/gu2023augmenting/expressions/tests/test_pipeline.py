import os
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("MODEL_PROVIDER", "mock")
    from server import store

    monkeypatch.setattr(store, "DATA_DIR", tmp_path / "cases")
    from make_sample import make_sample

    (ROOT / "samples").mkdir(exist_ok=True)
    sample = ROOT / "samples" / "sample_scan.png"
    if not sample.exists():
        make_sample().save(sample)
    from fastapi.testclient import TestClient
    from server.app import app

    return TestClient(app)


def _wait(client, cid):
    for _ in range(300):
        s = client.get(f"/api/cases/{cid}").json()
        if s["status"] in ("done", "error"):
            return s
        time.sleep(0.2)
    raise AssertionError("timeout")


def test_full_flow(client):
    cid = client.post("/api/cases/sample").json()["id"]
    s = _wait(client, cid)
    assert s["status"] == "done", s.get("error")
    v1 = s["recommendations"]["1"]
    # process 1 outputs
    assert s["criteria"]["rows"] and v1["local"] and v1["hpf"] and v1["cell"]
    assert {r["level"] for r in v1["ranks"]} == {"local", "hpf", "cell"}
    assert len(s["verbal_explanations"]) == len(v1["ranks"])
    # every HPF inside a recommended region is itself a recommendation (drill-down works)
    hpf_ids = {h["id"] for h in v1["hpf"]}
    for L in v1["local"]:
        assert set(L["tiles"]) <= hpf_ids
    # process 3: judgment
    cell = v1["cell"][0]["id"]
    j = client.post(f"/api/cases/{cid}/judgments", json={"cell_id": cell, "judgment": "mitotic"}).json()
    assert j[cell]["judgment"] == "mitotic"
    assert client.post(f"/api/cases/{cid}/judgments", json={"cell_id": cell, "judgment": "maybe"}).status_code == 400
    # process 4: every evidence request composes a card
    for req in ("confidence", "context", "comparison", "field"):
        card = client.get(f"/api/cases/{cid}/evidence", params={"cell_id": cell, "request": req}).json()
        assert card["request"] == req and (card["images"] or card["facts"])
    # process 5: settings -> v2, v1 kept
    r = client.post(f"/api/cases/{cid}/settings", json={"mitosis_threshold": 0.9, "weight_proliferation": 0})
    assert r.json()["active_version"] == "2"
    s2 = client.get(f"/api/cases/{cid}").json()
    assert all(c["score"] >= 0.9 for c in s2["recommendations"]["2"]["cell"])
    assert s2["recommendations"]["1"] == v1
    assert client.post(f"/api/cases/{cid}/settings", json={"mitosis_threshold": 3}).status_code == 400
    # reset to defaults reuses v1
    assert client.post(f"/api/cases/{cid}/settings", json={}).json()["active_version"] == "1"


def test_model_output_validation(monkeypatch, tmp_path):
    from server import pipeline
    from server.model_client import ModelError

    calls = []

    def fake(role, prompt, images):
        calls.append(role)
        if len(calls) == 1:
            raise ModelError("boom")
        return {"tiles": [{"tile_id": "a", "cell_count": -3}, {"tile_id": "b", "cell_count": "12"},
                          {"tile_id": "zzz", "cell_count": 5}]}

    monkeypatch.setattr(pipeline, "call_model", fake)
    tiles = [{"tile_id": t, "path": str(tmp_path / f"{t}.png"), "w": 10, "h": 10} for t in "ab"]
    warnings = []
    out = pipeline.extract_cell_counts(tiles, warnings, lambda d: None)
    assert out == [{"tile_id": "a", "cell_count": None}, {"tile_id": "b", "cell_count": 12}]
    assert len(warnings) == 1 and "tile a" in warnings[0]
    assert calls == ["model_1", "model_1"]


def test_extract_json():
    from server.model_client import _extract_json

    assert _extract_json('Here:\n```json\n{"a": 1}\n```') == {"a": 1}
    assert _extract_json('{"tiles": []}') == {"tiles": []}
