"""Walk through Processes 1, 2 and 3 with the mock model provider."""
import json
import os
import re
import tempfile

os.environ["MODEL_PROVIDER"] = "mock"
os.environ["SYSX_DATA"] = tempfile.mkdtemp()

from fastapi.testclient import TestClient  # noqa: E402

from backend import model_provider, tools  # noqa: E402
from backend.app import app  # noqa: E402
from backend.model_assign import parse_reply  # noqa: E402

calls = []


def fake_model(prompt, paths):
    """Answers 'circle' for everything, citing the centre cells; records the prompt."""
    calls.append(prompt)
    ids = re.findall(r"id (img\d+):", prompt)
    return json.dumps([{"id": i, "label": "circle", "confidence": 0.8, "cells": [[2, 2], [2, 3], [9, 9]]} for i in ids])


model_provider.set_mock(fake_model)
client = TestClient(app)


def ok(resp):
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_full_flow():
    # Process 1
    s = ok(client.post("/api/dataset/sample"))
    assert len(s["images"]) == 48 and s["profile"]["matched"] == 48
    cols = {c["column"]: c for c in s["profile"]["columns"]}
    assert cols["shape"]["unique"] == 3
    s = ok(client.post("/api/setup", json={"target": "shape", "config": {"task": "Classify the shape."}}))
    sp = s["splits"]
    assert set(sp["train"]).isdisjoint(sp["val"]) and len(sp["train"]) + len(sp["val"]) + len(sp["test"]) == 48
    assert s["models"][0]["classes"] == ["circle", "square", "triangle"]
    assert len(s["rounds"]) == 1

    # Process 2: model assign -> r11, overlays r12
    s = ok(client.post("/api/round/assign"))
    r = s["rounds"][-1]
    assert len(r["predictions"]) == len(sp["val"])
    assert all(p["cells"] == [[2, 2], [2, 3]] for p in r["predictions"])  # out-of-grid cell dropped
    assert "Classify the shape." in calls[-1] and "circle:" in calls[-1]
    assert "img_" not in calls[-1]  # filenames are anonymised
    # rank a cell (true square, predicted circle)
    s = ok(client.post("/api/round/rank", json={"true_class": "square", "pred_class": "circle"}))
    ranked = s["rounds"][-1]["ranked"]
    assert ranked and all(x["true"] == "square" for x in ranked)
    # r17 annotations + retrain + evaluate
    f = ranked[0]["filename"]
    ok(client.post("/api/round/annotations", json={"annotations": {f: [{"x": 0.3, "y": 0.3, "w": 0.4, "h": 0.4}]}}))
    s = ok(client.post("/api/round/refine"))
    r = s["rounds"][-1]
    assert r["model_after"] == 2 and r["metrics"]["overall"][0]["metric"] == "accuracy"
    assert s["models"][1]["grids"]["square"] != s["models"][0]["grids"]["square"]
    # decision requires review
    assert client.post("/api/round/decision", json={"decision": "accept"}).status_code == 409
    ok(client.post("/api/round/review", json={"reviewer": "rev", "text": "Looks better."}))
    s = ok(client.post("/api/round/decision", json={"decision": "revert"}))
    assert s["active_model"] == 1 and len(s["rounds"]) == 2

    # Process 3: approve explanations from r12
    s = ok(client.post("/api/round/assign"))
    files = [p["filename"] for p in s["rounds"][-1]["predictions"]][:2]
    s = ok(client.post("/api/round/approve", json={"approved": files}))
    assert s["active_model"] == 3 and len(s["rounds"]) == 3
    assert s["rounds"][1]["approved"] == files
    # overlays served
    assert client.get(f"/api/overlays/r2a/{files[0]}").status_code == 200


def test_parse_reply_validation():
    out = parse_reply('noise [{"id":"img0","label":"Circle","confidence":3,"cells":[[0,0],[7,1]]},'
                      '{"id":"img1","label":"hexagon"}] trailing', ["img0", "img1"], ["circle", "square"], 6)
    assert out == {"img0": {"label": "circle", "confidence": 1.0, "cells": [[0, 0]]}}


def test_boxes_to_mask():
    m = tools.boxes_to_mask([{"x": 0, "y": 0, "w": 0.5, "h": 0.5}], 4)
    assert m[0, 0] == 1 and m[1, 1] == 1 and m[2, 2] == 0
