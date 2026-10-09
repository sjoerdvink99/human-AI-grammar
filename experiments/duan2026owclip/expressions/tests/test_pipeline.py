"""End-to-end test of all seven processes with a fake model provider (no network)."""
import json
import re

import pytest

from backend import llm, pipeline, store, trainer


@pytest.fixture(autouse=True)
def tmp_store(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA", tmp_path)
    monkeypatch.setattr(store, "SOURCES_DIR", tmp_path / "sources")
    monkeypatch.setattr(store, "CROPS_DIR", tmp_path / "crops")
    monkeypatch.setattr(store, "SHEETS_DIR", tmp_path / "sheets")
    monkeypatch.setattr(store, "AUG_DIR", tmp_path / "augmented")
    monkeypatch.setattr(store, "STATE_FILE", tmp_path / "project.json")
    store.ensure_dirs()


def fake_provider(role, prompt, images):
    n = int(m.group(1)) if (m := re.search(r"grid of (\d+)", prompt)) else 0
    if role == "model_1":
        return json.dumps({"objects": [{"box": [0.05 + 0.25 * i, 0.1, 0.2 + 0.25 * i, 0.4], "name": "x"} for i in range(4)]})
    if "closed-vocabulary" in prompt:
        return json.dumps({"tiles": [{"tile": i, "label": "unknown" if i % 2 else "zebra"} for i in range(1, n + 1)]})
    if "attribute space" in prompt and n:
        return json.dumps({"tiles": [{"tile": i, "attributes": {a: ((i * 7 + j) % 5) / 4 for j, a in enumerate(pipeline.ATTRIBUTES)}}
                                     for i in range(1, n + 1)]})
    if "matcher" in prompt:
        return "```json\n" + json.dumps({"tiles": [{"tile": i, "score": (i % 10) / 9} for i in range(1, n + 1)]}) + "\n```"
    if role == "model_3":
        return "1. Oval body\n- Triangular tail fin\n* Scales\nOval body\n"
    if "phrases" in prompt:
        k = len(re.findall(r"^\d+\. ", prompt, re.M))
        return json.dumps({"phrases": [{"index": i, "attributes": [0.5] * pipeline.DIM} for i in range(1, k + 1)]})
    raise AssertionError(prompt[:80])


def test_all_processes():
    llm.set_provider(fake_provider)
    from backend import demo
    with store.Txn() as s:
        s["source_images"] = demo.generate(n_scenes=8)
    # process 1
    pipeline.run_process_1()
    st = store.load()
    assert len(st["object_crops"]) == 32
    labels = {v["label"] for v in st["recognition_labels"].values()}
    assert labels <= set(st["known_vocabulary"]) | {"unknown"}   # 'zebra' not in vocabulary -> unknown
    assert len(st["unknown_images"]) == 32
    assert len(st["unknown_embeddings"]) == 32
    # process 2
    cl = pipeline.p2_cluster(3)
    assert set(cl["memberships"].values()) <= {0, 1, 2}
    sel = pipeline.p2_select_in_lasso([[-2, -2], [2, -2], [2, 2], [-2, 2]])
    assert len(sel) == 32
    pipeline.assign_class_name("fish", sel[:8], "cluster")
    # process 3
    sample = pipeline.p3_sample(5, seed=1)
    rel = pipeline.p3_match(sample[0], 4)
    assert rel[0]["similarity"] > 0.999  # the seed (or an identical vector) ranks first
    pipeline.assign_class_name("fish", [r["id"] for r in rel], "seed")
    # process 4
    cls = pipeline.run_process_4("fish")
    assert cls["feature_phrases"] == ["Oval body", "Triangular tail fin", "Scales"]
    with store.Txn() as s:
        s["classes"]["fish"]["selected_phrases"] = cls["feature_phrases"][:2]
    # process 5
    scores = pipeline.p5_score("fish")
    assert all(0 <= v <= 1 for v in scores.values())
    cls = pipeline.p5_filter("fish", {"simple": [0.7, 1.0], "hard": [0.4, 0.7]})
    assert cls["simple_candidates"] and not set(cls["simple_candidates"]) & set(cls["hard_candidates"])
    with store.Txn() as s:
        s["classes"]["fish"]["curated_hard"] = cls["hard_candidates"][:2]
    # process 6
    c = trainer.run_process_6("fish")
    assert len(c["training_crops"]) == 5 * len(c["curated_simple"])
    assert c["training_log"][-1]["loss"] < c["training_log"][0]["loss"]
    # process 7
    metrics = trainer.evaluate_prompts("fish")
    assert {m["variant"] for m in metrics} >= {"initial text prompt", "tuned text + visual"}
    assert all(0 <= m["value"] <= 1 for m in metrics if m["value"] == m["value"])


def test_decompose_and_polygon():
    assert pipeline.p4_decompose("Here are phrases:\n1) red cap\n2. red cap\n- white spots.") == ["red cap", "white spots"]
    sq = [[0, 0], [1, 0], [1, 1], [0, 1]]
    assert pipeline.point_in_polygon(0.5, 0.5, sq) and not pipeline.point_in_polygon(1.5, 0.5, sq)


def test_extract_json():
    assert llm.extract_json('blah {"a": 1} trailing') == {"a": 1}
