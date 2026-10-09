"""End-to-end walk through all five processes on a small dataset."""
import os

os.environ["SX_NO_AUTOSTART"] = "1"
os.environ["PERSIST_ANNOTATIONS"] = "0"

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend import propagate
from backend.mitigate import corrupt_images, select_target_slices
from backend.pipeline import App
from backend.server import create_app


@pytest.fixture(scope="module")
def client():
    st = App(n_train=600, n_test=150, k=8, fv_steps=20)
    st.run_job(st.bootstrap, background=False)
    assert st.error is None, st.error
    return TestClient(create_app(st, bootstrap=False)), st


def test_process_1_and_2(client):
    c, st = client
    o = c.get("/api/overview").json()
    a = st.analyses[1]
    n = len(st.labels)
    assert a.attribution_masks.shape == (n, 64, 64)
    assert a.weighted_features.shape[0] == n
    assert len(o["points"]["x"]) == n
    assert len(o["mosaic"]) == len(o["slice_table"]) == 8
    assert {"accuracy", "size", "mean_confidence"} <= set(o["slice_table"][0])
    r = c.get(o["mosaic"][0]["summary"])
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"


def test_process_3(client):
    c, st = client
    items = c.get("/api/slices/0").json()["items"]
    assert items and all(st.analyses[1].slice_memberships[i["index"]] == 0 for i in items)
    assert c.get(f"/api/images/{items[0]['index']}.png?heatmap=1").status_code == 200


def test_process_4_propagation_and_override(client):
    c, st = client
    r = c.post("/api/annotations", json={"version": 1, "slice": 0, "label": "spurious", "note": "tag"}).json()
    assert r["spuriousness"][0] == 1.0
    r = c.post("/api/annotations", json={"version": 1, "slice": 1, "label": "core"}).json()
    assert r["spuriousness"][1] == 0.0
    assert all(0 <= p <= 1 for p in r["spuriousness"])
    # human modify: override an estimate
    r = c.post("/api/annotations", json={"version": 1, "slice": 2, "label": "core"}).json()
    assert r["spuriousness"][2] == 0.0 and r["annotations"]["2"]["label"] == "core"
    assert c.post("/api/annotations", json={"version": 1, "slice": 2, "label": "weird"}).status_code == 400
    r = c.post("/api/annotations", json={"version": 1, "slice": 2, "label": None}).json()
    assert "2" not in r["annotations"]


def test_process_5(client):
    c, st = client
    p = c.post("/api/mitigate/preview", json={"version": 1, "threshold": 0.9}).json()
    assert 0 in p["target_slices"] and 1 not in p["target_slices"]
    assert c.get(f"/api/images/{p['sample'][0]}.png?preview_mask=0.7&version=1").status_code == 200
    st.run_job(st.mitigate, 1, 0.9, background=False)
    assert st.error is None, st.error
    assert 2 in st.analyses
    vs = c.get("/api/versions").json()
    assert [v["version"] for v in vs] == [1, 2]
    assert vs[1]["trained_on"]["target_slices"] == p["target_slices"]


def test_corruption_only_touches_targets():
    imgs = np.full((3, 64, 64, 3), 100, np.uint8)
    masks = np.zeros((3, 64, 64), np.float32)
    masks[:, :10, :10] = 1
    out, hit = corrupt_images(imgs, masks, np.array([0, 1, 0]), [1])
    assert hit.tolist() == [False, True, False]
    assert (out[0] == imgs[0]).all() and (out[1, 20:, 20:] == 100).all()


def test_target_selection_respects_core_override():
    assert select_target_slices(np.array([0.9, 0.9, 0.1]), {1: "core", 2: "spurious"}, 0.5) == [0, 2]


def test_propagation_spreads_to_neighbours():
    cent = np.array([[1, 0], [0.99, 0.1], [0, 1], [0.1, 0.99]], float)
    cent /= np.linalg.norm(cent, axis=1, keepdims=True)
    s = propagate.propagate_spuriousness(cent, {0: "spurious", 2: "core"}, k=1)
    assert s[1] > 0.5 > s[3]
