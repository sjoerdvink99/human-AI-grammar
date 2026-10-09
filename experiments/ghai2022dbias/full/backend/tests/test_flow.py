"""Walks through processes 1-7 of the design against the API."""
import io

import pandas as pd
from fastapi.testclient import TestClient

from app.main import app

c = TestClient(app)


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def test_full_flow():
    assert len(ok(c.get("/api/datasets"))) == 2
    ds = ok(c.post("/api/dataset/sample", json={"name": "hiring.csv"}))
    sid = ds["session_id"]
    nominal = [col["name"] for col in ds["columns"] if col["suggested_nominal"]]
    assert set(nominal) == {"gender", "education", "hired"}

    # process 1: specify settings, discover, fit
    gen = ok(c.post(f"/api/{sid}/causal/generate", json={"label": "hired", "nominal": nominal, "p_value": 0.01}))
    edges = gen["model"]["edges"]
    assert edges, "discovery found no edges"
    assert all(e["target"] == "hired" for e in edges if "hired" in (e["source"], e["target"]))
    assert any(e["source"] == "gender" for e in edges)

    # process 2: modify -> bic change -> undo (loop) -> fix orientations -> accept
    e0 = next(e for e in edges if e["directed"])
    r = ok(c.post(f"/api/{sid}/causal/edit", json={"op": "delete", "source": e0["source"], "target": e0["target"]}))
    assert r["bic_change"] > 0  # removing a real edge worsens fit
    assert r["version"] == 2
    r = ok(c.post(f"/api/{sid}/causal/undo"))
    assert r["version"] == 1
    for e in r["model"]["edges"]:
        if not e["directed"]:
            ok(c.post(f"/api/{sid}/causal/edit", json={"op": "orient", "source": e["source"], "target": e["target"]}))
    bad = c.post(f"/api/{sid}/causal/edit", json={"op": "add", "source": "hired", "target": "gender"})
    assert bad.status_code == 400  # cycle
    ref = ok(c.post(f"/api/{sid}/causal/accept"))["refined_causal_model"]

    # process 3: node and edge views
    d = ok(c.get(f"/api/{sid}/distribution", params={"node": "test_score"}))
    assert len(d["original"]) == 20
    e1 = ref["edges"][0]
    d = ok(c.get(f"/api/{sid}/distribution", params={"source": e1["source"], "target": e1["target"]}))
    assert d["type"] == "relationship"

    # process 4: paths
    p = ok(c.post(f"/api/{sid}/paths", json={"source": "gender", "outcome": "hired"}))["paths"]
    assert p and all(x["nodes"][0] == "gender" and x["nodes"][-1] == "hired" for x in p)

    # process 5: audit
    es = {"mode": "attribute", "sensitive": "gender", "privileged": ["male"], "classifier": "logistic_regression", "favorable": "yes"}
    om = ok(c.post(f"/api/{sid}/evaluate", json=es))["original_metrics"]
    assert om["dataset"]["statistical_parity_difference"] < -0.05  # women disadvantaged

    # process 6: delete every edge out of gender -> simulate -> evaluate
    for e in ref["edges"]:
        if e["source"] == "gender":
            r = ok(c.post(f"/api/{sid}/debias/edit", json={"op": "delete", "source": "gender", "target": e["target"]}))
    assert r["rows_changed"] > 0
    res = ok(c.post(f"/api/{sid}/debias/evaluate"))
    dm = res["debiased_metrics"]
    assert abs(dm["dataset"]["statistical_parity_difference"]) < abs(om["dataset"]["statistical_parity_difference"])
    assert dm["distortion"]["mean"] > 0
    assert len(res["rounds"]) == 1
    # loop: another modification, weaken an edge
    some = next(e for e in r["debiased_causal_model"]["edges"])
    ok(c.post(f"/api/{sid}/debias/edit", json={"op": "set_weight", "source": some["source"], "target": some["target"], "weight": some["weight"] * 0.5}))
    assert len(ok(c.post(f"/api/{sid}/debias/evaluate"))["rounds"]) == 2

    # process 7: export
    r = c.get(f"/api/{sid}/export")
    assert r.status_code == 200
    out = pd.read_csv(io.StringIO(r.text))
    assert list(out.columns) == ds_columns(ds) and len(out) == ds["n_rows"]
    assert set(out["gender"]) <= {"male", "female"}


def ds_columns(ds):
    return [col["name"] for col in ds["columns"]]


def test_unchanged_structure_reproduces_data():
    from app.graph import CausalModel, Edge
    from app.sem import fit_sem
    from app.session import EncodedData
    from app.sample_data import loans
    from app.simulate import simulate

    df = loans(500)
    data = EncodedData.build(df, ["group", "region", "approved"])
    m = fit_sem(CausalModel(list(df.columns), [Edge("group", "region"), Edge("region", "credit_score"), Edge("credit_score", "approved")]), data.enc)
    out, affected = simulate(m, m.copy(), data.enc, data.nominal)
    assert affected == []
    pd.testing.assert_frame_equal(out, data.enc)


def test_subgroup_mode_and_loans():
    ds = ok(c.post("/api/dataset/sample", json={"name": "loans.csv"}))
    sid = ds["session_id"]
    ok(c.post(f"/api/{sid}/causal/generate", json={"label": "approved", "nominal": ["group", "region"], "p_value": 0.05}))
    es = {
        "mode": "subgroups",
        "group_a": [{"attr": "group", "op": "==", "value": "A"}, {"attr": "income_k", "op": ">=", "value": 40}],
        "group_b": [{"attr": "group", "op": "==", "value": "B"}],
        "classifier": "random_forest",
        "favorable": 1,
    }
    om = ok(c.post(f"/api/{sid}/evaluate", json=es))["original_metrics"]
    assert om["groups"]["size_a"] > 0 and "accuracy" in om["model"]
