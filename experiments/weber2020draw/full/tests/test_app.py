"""End-to-end API test: processes 1-3 against the Flask app (small images, few iterations)."""
import base64
import io
import time

import numpy as np
from PIL import Image

from server import app as appmod
from server.generator import GeneratorProvider


def data_url(arr):
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def wait(client, sid, timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        s = client.get(f"/api/sessions/{sid}").get_json()
        if not s["job"]["running"]:
            return s
        time.sleep(0.1)
    raise TimeoutError


def test_generator_reduces_masked_loss():
    p = GeneratorProvider(preview_every=10)
    rng = np.random.default_rng(0)
    target = np.clip(np.linspace(0, 1, 64)[None, :, None] * np.ones((64, 64, 3)) + 0.02 * rng.standard_normal((64, 64, 3)), 0, 1).astype(np.float32)
    w = np.ones((64, 64), np.float32)
    w[20:40, 20:40] = 0
    losses = []
    g = p.train(None, target, w, 60, lambda i, n, l, pv: losses.append(l))
    assert losses[-1] < losses[0]
    out = p.translate(g)
    assert out.shape == (64, 64, 3) and 0 <= out.min() and out.max() <= 1


def test_processes_end_to_end(monkeypatch):
    monkeypatch.setattr(appmod, "INITIAL_ITERATIONS", 20)
    client = appmod.app.test_client()
    img = (np.random.default_rng(1).random((64, 96, 3)) * 255).astype(np.uint8)
    mask = np.zeros((64, 96), np.uint8)
    mask[10:30, 10:40] = 255

    assert client.post("/api/sessions", json={"image": data_url(img), "mask": data_url(np.zeros((64, 96), np.uint8))}).status_code == 400

    # process 1
    r = client.post("/api/sessions", json={"image": data_url(img), "mask": data_url(mask)})
    assert r.status_code == 200, r.get_json()
    sid = r.get_json()["id"]
    s = wait(client, sid)
    assert s["job"]["error"] is None and len(s["rounds"]) == 1 and s["generator_version"] == 1

    # process 2
    r = client.post(f"/api/sessions/{sid}/paint", json={"painted_image": s["rounds"][0]["image"], "iterations": 10})
    assert r.status_code == 200
    assert client.post(f"/api/sessions/{sid}/paint", json={"painted_image": s["rounds"][0]["image"]}).status_code in (200, 409)
    s = wait(client, sid)
    assert s["generator_version"] >= 2 and s["rounds"][-1]["kind"] == "paint"

    # process 3
    mask2 = mask.copy(); mask2[40:50, 50:80] = 255
    r = client.post(f"/api/sessions/{sid}/mask", json={"mask": data_url(mask2), "iterations": 10})
    assert r.status_code == 200
    s = wait(client, sid)
    assert s["mask_version"] == 2 and s["rounds"][-1]["kind"] == "mask"
