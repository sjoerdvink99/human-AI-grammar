"""Walks every process once against the API with the model call stubbed."""
import pytest
from fastapi.testclient import TestClient

from app import main, pipeline

FAKE = {
    "concepts": [
        {"name": "Space", "description": "space flight", "seed_words": ["space", "nasa", "orbit", "launch"]},
        {"name": "Medicine", "description": "health", "seed_words": ["doctor", "patients", "disease", "medical"]},
        {"name": "Hockey", "description": "sport", "seed_words": ["hockey", "game", "team", "players"]},
        {"name": "Cars", "description": "autos", "seed_words": ["car", "engine", "cars", "drive"]},
        {"name": "Religion", "description": "faith", "seed_words": ["god", "jesus", "church", "bible"]},
        {"name": "Guns", "description": "firearms", "seed_words": ["gun", "guns", "weapons", "firearms"]},
        {"name": "Graphics", "description": "images", "seed_words": ["graphics", "image", "images", "software"]},
        {"name": "Bogus", "description": "invalid", "seed_words": ["zzzqqq", "notaword"]},
    ]
}


@pytest.fixture(scope="module")
def client():
    pipeline.call_model = lambda prompt, timeout=300: FAKE
    return TestClient(main.app)


def test_full_walkthrough(client):
    r = client.post("/api/p1/load", json={"source": "20news", "max_docs": 1200})
    assert r.status_code == 200, r.text
    kw = client.post("/api/p1/keywords").json()["corpus_keywords"]
    assert len(kw) == 200
    seeds = client.post("/api/p1/seed-concepts", json={"n_concepts": 8}).json()["seed_concepts"]
    assert "Bogus" not in [s["name"] for s in seeds]  # validation drops invalid seed words
    cv = client.post("/api/p1/expand", json={"per_concept": 10}).json()["concept_vectors"]
    assert all(len(c["words"]) > 4 for c in cv)
    # human modify: drop a word, add one
    cv[0]["words"] = cv[0]["words"][:-1] + [{"word": "shuttle"}]
    ws = client.post("/api/p1/build", json={"concepts": cv}).json()
    assert ws["topic_hierarchy"]["doc_count"] > 0
    assert len(ws["word_positions"]) > 40

    # P2
    leaf = next(t for t in ws["topic_hierarchy"]["children"] if t["guided"])
    docs = client.get(f"/api/p2/topics/{leaf['id']}/documents").json()["topic_documents"]
    assert docs
    d = client.get(f"/api/p2/documents/{docs[0]['id']}", params={"topic_id": leaf["id"]}).json()
    assert d["document_keywords"]

    # P3
    concept = ws["concept_hierarchy"]["children"][0]
    target = concept if concept["words"] else concept["children"][0]
    words = [w["word"] for w in target["words"][:2]]
    ws2 = client.post("/api/p3/edit", json={"words": words, "action": "new_concept", "name": "Split"}).json()
    names = [n["name"] for n in ws2["concept_hierarchy"]["children"]]
    assert "Split" in names
    assert ws2["concepts_changed_since_training"]
    assert client.post("/api/concepts/undo").status_code == 200

    # P4
    rec = client.post("/api/p4/recommend").json()
    assert rec["quality_scores"]
    if rec["recommendation"]:
        out = client.post("/api/p4/decide", json={"recommendation_id": rec["recommendation"]["id"], "action": "accept"}).json()
        assert "workspace" in out

    # P5
    for m in ["pca", "mds", "concept_lda"]:
        ws3 = client.post("/api/p5/project", json={"method": m}).json()
        assert ws3["projection_method"] == m

    # P6
    ws4 = client.post("/api/p6/retrain", json={"update": "strengthen"}).json()
    assert ws4["topic_version"] == 2 and ws4["previous_topic_counts"]
    assert not ws4["concepts_changed_since_training"]
