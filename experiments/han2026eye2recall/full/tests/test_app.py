import os
import random

os.environ["LLM_PROVIDER"] = "mock"
os.environ["TTS_PROVIDER"] = "browser"

from fastapi.testclient import TestClient  # noqa: E402

from server import gaze  # noqa: E402
from server.app import app  # noqa: E402


def distort(u, v):
    return 0.62 * u + 0.07 * v + 0.12 * u * u - 0.03, -0.05 * u + 0.48 * v + 0.09 * v * v + 0.04 * u * v + 0.02


def calib_samples(n=300):
    out = []
    for _ in range(n):
        tx, ty = random.random(), random.random()
        ex, ey = distort(tx - 0.5, ty - 0.5)
        out.append({"eye_x": ex, "eye_y": ey, "target_x": tx, "target_y": ty})
    return out


def test_mapping_recovers_distortion():
    m = gaze.train_mapping(calib_samples())
    assert m.rmse < 0.01
    x, y = m.apply([distort(0.2, -0.3)[0]], [distort(0.2, -0.3)[1]])
    assert abs(x[0] - 0.7) < 0.01 and abs(y[0] - 0.2) < 0.01


def test_rois_find_fixation_clusters():
    s = [{"x": 0.2 + random.gauss(0, 0.02), "y": 0.3 + random.gauss(0, 0.02)} for _ in range(300)]
    s += [{"x": 0.75 + random.gauss(0, 0.02), "y": 0.7 + random.gauss(0, 0.02)} for _ in range(120)]
    rois = gaze.extract_rois(s)
    assert len(rois) >= 2
    r = rois[0]
    assert r.x < 0.2 < r.x + r.w and r.y < 0.3 < r.y + r.h
    assert rois[0].weight > rois[1].weight


def test_full_loop_through_all_processes():
    c = TestClient(app)
    s = c.post("/api/session").json()
    sid = s["id"]
    for i in range(len(s["photos"])):
        assert c.post(f"/api/session/{sid}/calibration", json={"samples": calib_samples()}).status_code == 200
        assert c.post(f"/api/session/{sid}/select").json()["index"] == i
        gs = [{"t": k, "x": random.random(), "y": random.random()} for k in range(200)]
        att = c.post(f"/api/session/{sid}/attention", json={"samples": gs}).json()
        assert att["heatmap"].endswith(".png")
        assert c.get(att["heatmap"]).status_code == 200
        assert c.post(f"/api/session/{sid}/summary").json()["text"]
        assert c.post(f"/api/session/{sid}/question").json()["text"].endswith("?")
        r = c.post(f"/api/session/{sid}/answer", data={"transcript": "My father worked there."}).json()
        assert r["turns_left"] == 1
        assert c.post(f"/api/session/{sid}/followup").json()["text"].endswith("?")
        r = c.post(f"/api/session/{sid}/answer", data={"transcript": "We went every Sunday."}).json()
        assert r["turns_left"] == 0 and len(r["dialogue"]) == 4
        assert c.post(f"/api/session/{sid}/answer", data={"transcript": "x"}).status_code == 409
        assert c.post(f"/api/session/{sid}/closing").json()["text"]
        adv = c.post(f"/api/session/{sid}/advance").json()
    assert adv["finished"] is True
