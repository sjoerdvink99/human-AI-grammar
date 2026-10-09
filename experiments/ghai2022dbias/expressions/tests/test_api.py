"""Walk through all seven processes of the design against the HTTP API."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from fastapi.testclient import TestClient  # noqa: E402

from app import app  # noqa: E402

client = TestClient(app)
EVAL = {"label": "hired", "positive": "Yes", "sensitive": "gender", "privileged": "Male"}


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def test_all_processes():
    ds = ok(client.post("/api/dataset/sample"))
    assert ds["rows"] == 1200

    # process 1: specify -> tool_1 extract -> tool_2 train
    settings = {"variables": ds["columns"], "types": ds["types"], "alpha": 0.05, "max_cond": 3, "roots": ["gender"]}
    res = ok(client.post("/api/causal/discover", json=settings))
    model = res["causal_model"]
    keys = {(e["source"], e["target"]) for e in model["edges"]}
    assert ("gender", "hired") in keys and ("gender", "experience") in keys
    assert not any(e["target"] == "gender" for e in model["edges"])

    # process 2: modify -> tool_3 evaluate (BIC change); deleting a real edge must worsen BIC
    plain = [{"source": s, "target": t} for s, t in keys]
    fewer = [e for e in plain if (e["source"], e["target"]) != ("age", "experience")]
    scored = ok(client.post("/api/model/score", json={"nodes": model["nodes"], "previous_edges": plain, "edges": fewer}))
    assert scored["bic_change"] > 0
    cyclic = plain + [{"source": "hired", "target": "gender"}]
    assert client.post("/api/model/score", json={"nodes": model["nodes"], "previous_edges": plain, "edges": cyclic}).status_code == 400
    refined = model

    # process 3: focus -> distribution view
    assert ok(client.post("/api/distribution", json={"kind": "node", "node": "age"}))["chart"] == "histogram"
    assert ok(client.post("/api/distribution", json={"kind": "edge", "source": "gender", "target": "experience"}))["chart"] == "grouped_histogram"
    assert ok(client.post("/api/distribution", json={"kind": "edge", "source": "experience", "target": "hired"}))["chart"] == "stacked"

    # process 4: endpoints -> causal paths
    paths = ok(client.post("/api/paths", json={"edges": plain, "source": "gender", "target": "hired"}))["paths"]
    assert ["gender", "hired"] in paths and ["gender", "experience", "hired"] in paths

    # process 5: evaluation settings -> metrics
    orig = ok(client.post("/api/evaluate", json={"settings": EVAL, "target": "original"}))["metrics"]
    assert orig["statistical_parity_difference"] < -0.05

    # process 6: debias -> execute -> choose -> evaluate
    debiased = {"nodes": refined["nodes"], "edges": [
        {"source": e["source"], "target": e["target"], "multiplier": 0 if e["source"] == "gender" else 1}
        for e in refined["edges"]]}
    out = ok(client.post("/api/debias", json={"refined": refined, "debiased": debiased}))
    assert out["changed_cells"]["gender"] == 0 and out["changed_cells"]["experience"] > 0
    deb = ok(client.post("/api/evaluate", json={"settings": EVAL, "target": "debiased", "evaluate_choice": "debiased_label"}))["metrics"]
    assert abs(deb["statistical_parity_difference"]) < abs(orig["statistical_parity_difference"])
    assert deb["data_distortion"] > 0
    ok(client.post("/api/evaluate", json={"settings": EVAL, "target": "debiased", "evaluate_choice": "original_label"}))

    # process 7: download choice -> export
    csv = client.get("/api/download?format=csv")
    assert csv.status_code == 200 and csv.text.startswith("gender,")
    assert client.get("/api/download?format=json").json()[0]["gender"] in ("Male", "Female")


def test_upload_validation():
    assert client.post("/api/dataset", json={"text": "a,b\n1,2\n"}).status_code == 400
