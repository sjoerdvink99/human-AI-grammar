"""End-to-end tests of every process with a fake model provider (no CLI calls)."""
from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path

os.environ["CI_EMBEDDER"] = "tfidf"
os.environ["CI_SESSION_FILE"] = str(Path("/tmp/ci_test_session.json"))
Path("/tmp/ci_test_session.json").unlink(missing_ok=True)

from fastapi.testclient import TestClient  # noqa: E402

from concept_induction import llm  # noqa: E402
from concept_induction import prompts as P  # noqa: E402

KEYWORDS = ["price", "crash", "sleep", "notification"]


def fake(system: str, prompt: str, schema: dict, model: str) -> dict:
    if schema is P.EXTRACT_SCHEMA or schema is P.BULLET_SCHEMA:
        docs = json.loads(prompt.split("(JSON):\n", 1)[1].split("\n\nReturn", 1)[0])
        if schema is P.EXTRACT_SCHEMA:
            return {"results": [{"id": d["id"], "quotes": [d["text"].split(".")[0], "NOT IN TEXT"]} for d in docs]}
        out = []
        for d in docs:
            q = " ".join(d["quotes"]).lower()
            kw = next((k for k in KEYWORDS if k in q), "other")
            out.append({"id": d["id"], "bullets": [f"user mentions {kw} topic"]})
        return {"results": out}
    if schema is P.SYNTH_SCHEMA:
        ids = re.findall(r"\[(b\d+)\] user mentions (\w+)", prompt)
        kw = ids[0][1] if ids else "misc"
        return {"concepts": [{"name": f"{kw.title()} issues", "criteria": f"Does the text mention {kw}?",
                              "example_ids": [ids[0][0]] if ids else []}]}
    if schema is P.SCORE_SCHEMA:
        kw = re.search(r"mention (\w+)\?", prompt)
        kw = kw.group(1) if kw else "zzz"
        docs = json.loads(prompt.split("(JSON):\n", 1)[1].split("\n\nReturn", 1)[0])
        return {"results": [{"id": d["id"], "rationale": "fake", "quote": "",
                             "score": 1 if kw in d["text"].lower() else 0} for d in docs]}
    if schema is P.MERGE_SCHEMA:
        return {"name": "Merged", "criteria": "Does the text mention price or crash?"}
    if schema is P.SPLIT_SCHEMA:
        return {"subconcepts": [{"name": "A", "criteria": "Does the text mention a?"},
                                {"name": "B", "criteria": "Does the text mention b?"}]}
    raise AssertionError("unknown schema")


llm.set_provider(fake)
import server  # noqa: E402

c = TestClient(server.app)


def wait() -> dict:
    for _ in range(200):
        j = c.get("/api/job").json()
        if j["status"] != "running":
            assert j["status"] == "done", j
            return j
        time.sleep(0.05)
    raise AssertionError("job timeout")


def test_all_processes() -> None:
    # P1
    st = c.post("/api/dataset/sample").json()
    assert st["n_docs"] == 40 and st["settings"]["text_col"] == "text"
    s = {**st["settings"], "min_cluster_size": 2, "seed": ""}
    c.put("/api/settings", json=s)
    st = c.post("/api/prepare").json()
    assert st["n_induction_examples"] == 40
    # P2
    c.post("/api/induce"); wait()
    st = c.get("/api/state").json()
    assert st["rounds"] == 1 and st["concepts"]
    names = {x["name"] for x in st["concepts"]}
    assert any("Crash" in n or "Price" in n or "Sleep" in n for n in names)
    # verbatim validation rejected "NOT IN TEXT"
    assert all("NOT IN TEXT" not in q for qs in server.session.state.quotes.values() for q in qs)
    # P2 loop: next round only covers uncovered docs
    assert st["n_induction_examples"] < 40
    # P3
    prev = st["prevalence"]
    assert "s_all" in prev["slice_sizes"] and prev["slice_sizes"]["s_all"] == 40
    # P4
    st = c.post("/api/slices", json={"name": "Android", "filters": [{"field": "platform", "op": "equals", "value": "android"}]}).json()
    sid = st["slices"][-1]["id"]
    assert st["prevalence"]["slice_sizes"][sid] == sum(1 for d in st["docs"] if d["meta"]["platform"] == "android")
    st = c.post("/api/slices", json={"name": "Low", "filters": [{"field": "rating", "op": "lt", "value": "3"}]}).json()
    assert st["prevalence"]["slice_sizes"][st["slices"][-1]["id"]] > 0
    # P6
    cid = st["concepts"][0]["id"]
    d = c.get(f"/api/concepts/{cid}").json()
    assert d["provenance"]["subconcepts"] and len(d["matching_examples"]) == 40
    # P7
    sd = c.get(f"/api/slices/{sid}").json()
    assert sd["size"] == len(sd["examples"])
    # P8
    c.post("/api/concepts", json={"name": "Sleep", "criteria": "Does the text mention sleep?"}); wait()
    st = c.get("/api/state").json()
    new = [x for x in st["concepts"] if x["name"] == "Sleep"][0]
    assert sum(st["matches"][new["id"]].values()) >= 2
    # P9
    c.put(f"/api/concepts/{new['id']}", json={"name": "Battery", "criteria": "Does the text mention battery?"}); wait()
    st = c.get("/api/state").json()
    assert sum(st["matches"][new["id"]].values()) == 1
    d = c.get(f"/api/concepts/{new['id']}").json()
    assert d["provenance"]["history"][0]["name"] == "Sleep"
    # P10/P11
    ids = [x["id"] for x in st["concepts"][:2]]
    c.post("/api/refine/merge", json={"concept_ids": ids}); j = wait()
    assert j["result"]["name"] == "Merged"
    c.post("/api/refine/split", json={"concept_id": ids[0]}); j = wait()
    assert len(j["result"]) == 2
    # P12
    st = c.put("/api/threshold", json={"threshold": 0.0}).json()
    assert all(v == 1 for row in st["matches"].values() for v in row.values())
    # P2 again (loop) with remaining examples
    c.put("/api/threshold", json={"threshold": 0.75})
    st = c.get("/api/state").json()
    if st["n_induction_examples"]:
        c.post("/api/induce"); wait()
        assert c.get("/api/state").json()["rounds"] == 2
