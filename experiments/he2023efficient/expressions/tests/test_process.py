"""Walk the design's single process once through the HTTP API, then check the loop."""
from fastapi.testclient import TestClient

from backend.app import app

client = TestClient(app)


def post(path, json=None):
    r = client.post(path, json=json)
    assert r.status_code == 200, r.text
    return r.json()


def test_full_process_and_loop():
    st = client.get("/api/state").json()
    assert st["stage"] == "specify_settings"
    base = st["classifier"]["versions"][0]["metrics"]

    # 1 human specify
    st = post("/api/settings", {"n_components": 3, "views_per_component": 4, "sample_size": 200})
    # 2 tool_1 translate
    st = post("/api/translate")
    assert len(st["attention_maps"]) == 200
    # 3 model_2 train
    st = post("/api/mixture/train")
    assert len(st["mixture"]["weights"]) == 3
    # 4 model_2 evaluate
    st = post("/api/mixture/evaluate")
    assert len(st["scores"]) == 200
    # 5 tool_2 select
    st = post("/api/select")
    views = st["candidate_views"]
    assert 1 <= len(views) <= 12 and st["attention_maps"] is None

    # 6 human select: negative point on the corner marker, positive on the shape centre
    ann = {v["id"]: {"negative": [{"x": 4, "y": 4}], "positive": [{"x": 16, "y": 16}]} for v in views}
    post("/api/annotations", ann)
    # 7 tool_2 extract
    st = post("/api/extract")
    assert all(any(any(row) for row in r["negative_region"]) for r in st["negative_regions"])
    # 8 tool_2 evaluate
    st = post("/api/loss")
    loss_before = st["loss"]
    assert loss_before["n_views"] == len(views)
    # 9 human specify
    post("/api/fine_tune_request", {"request": "standard"})
    # 10 model_1 train -> back to start state with a new classifier version
    st = post("/api/train")
    assert st["stage"] == "specify_settings"
    assert len(st["classifier"]["versions"]) == 2
    new = st["classifier"]["versions"][1]["metrics"]
    assert new["marker_attention"] < base["marker_attention"]

    # revert keeps earlier versions available
    st = post("/api/revert/1")
    assert st["classifier"]["active_version"] == 1
    print("baseline", base, "\nfine-tuned", new, "\nloss before", loss_before["total"])


def test_rejects_out_of_order_and_bad_input():
    post("/api/settings", {})
    assert client.post("/api/extract").status_code == 409
    assert client.post("/api/settings", json={"n_components": 99}).status_code == 422


def test_grow_region_does_not_flood_diffuse_maps():
    import numpy as np

    from backend.tools import grow_region

    uniform = np.full((8, 8), 1 / 64)
    assert grow_region(uniform, (0, 0), 0.4, 0).sum() == 1
    peaked = uniform.copy() * 0.2
    peaked[:2, :2] = 0.2
    peaked /= peaked.sum()
    assert grow_region(peaked, (1, 1), 0.4, 0).sum() == 4
