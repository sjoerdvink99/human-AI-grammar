"""Walk through every process of design.json via the HTTP API."""
from fastapi.testclient import TestClient

from backend.main import app

c = TestClient(app)
FS = {"target": "approved", "positive": "Yes", "sensitive": "gender", "privileged": "Male"}


def _p1():
    r1 = c.post("/api/dataset/sample", json={}).json()
    tid = r1["table_id"]
    r2 = {"columns": [x["name"] for x in r1["columns"]], "target": "approved", "sensitive": ["gender"]}
    r3 = c.post("/api/p1/extract", json={"table_id": tid, "spec": r2}).json()["r3"]
    res = c.post("/api/p1/train", json={"table_id": tid, "graph": r3}).json()
    return tid, r3, res["r4"], res["r5"]


def test_p1_extract_and_train():
    tid, r3, r4, r5 = _p1()
    assert r3["edges"] and r4["edges"]
    assert all(e["directed"] and "weight" in e for e in r4["edges"])
    # r2 constraints: sensitive has no parents, target has no children
    assert not any(e["target"] == "gender" for e in r4["edges"])
    assert not any(e["source"] == "approved" for e in r4["edges"])
    assert isinstance(r5, float)


def test_p1_rejects_bad_spec():
    tid, *_ = _p1()
    r = c.post("/api/p1/extract", json={"table_id": tid, "spec": {"columns": ["age"]}})
    assert r.status_code == 400


def test_p2_modify_evaluate_and_cycle():
    tid, _, r4, r5 = _p1()
    g = {**r4, "edges": r4["edges"][1:]}
    res = c.post("/api/p2/evaluate", json={"table_id": tid, "graph": g}).json()
    assert res["r5"] != r5
    cyc = {**r4, "edges": r4["edges"] + [{"source": "approved", "target": "gender", "directed": True}]}
    r = c.post("/api/p2/evaluate", json={"table_id": tid, "graph": cyc})
    assert r.status_code == 400 and "cycle" in r.json()["detail"]


def test_p3_p4():
    tid, _, r6, _ = _p1()
    e = r6["edges"][0]
    r8 = c.post("/api/p3/translate", json={"table_id": tid, "graph": r6, "selection": {"kind": "edge", **e}}).json()["r8"]
    assert r8["svg"].startswith("<svg")
    r8 = c.post("/api/p3/translate", json={"table_id": tid, "graph": r6, "selection": {"kind": "node", "node": "gender"}}).json()["r8"]
    assert "<rect" in r8["svg"]
    r10 = c.post("/api/p4/extract", json={"graph": r6, "selection": {"node": "gender"}, "target": "approved"}).json()["r10"]
    assert r10 and all(p["path"][0] == "gender" and p["path"][-1] == "approved" for p in r10)


def test_p5_p6_p7():
    tid, _, r6, _ = _p1()
    res = c.post("/api/p5/evaluate", json={"table_id": tid, "spec": FS}).json()
    assert res["r12"]["original"]["statistical_parity_diff"] < 0 and res["r13"].startswith("<svg")
    bad = c.post("/api/p5/evaluate", json={"table_id": tid, "spec": {**FS, "positive": "Maybe"}})
    assert bad.status_code == 400
    r14 = {**r6, "edges": [{**e, "scale": 0 if e["source"] == "gender" else 1} for e in r6["edges"]]}
    r15 = c.post("/api/p6/execute", json={"table_id": tid, "graph": r14}).json()
    res = c.post("/api/p6/evaluate", json={"table_id": tid, "debiased_id": r15["table_id"], "spec": FS, "classifier": "tree"}).json()
    r17 = res["r17"]
    assert abs(r17["debiased"]["label_parity_diff"]) < abs(r17["original"]["label_parity_diff"])
    for fmt in ("csv", "tsv", "json"):
        r20 = c.get(f"/api/p7/export/{r15['table_id']}?fmt={fmt}")
        assert r20.status_code == 200 and len(r20.content) > 100
