"""HTTP API. Endpoints are grouped by the design's processes (p1 … p6)."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import session as sess
from .corpus import build_corpus, documents_from_texts, load_20newsgroups
from .hierarchy import (
    apply_edit,
    apply_recommendation,
    build_concept_hierarchy,
    owner_map,
    weighted_keywords,
)
from .llm import ModelError
from .pipeline import expand_concepts, extract_corpus_keywords, extract_seed_concepts, revector, score_descriptors
from .projection import METHODS, project_words
from .quality import evaluate, recommend, select_recommendation
from .topic_model import public, topic_hierarchy, topic_indices, train_guided_nmf

app = FastAPI(title="System X — concept-guided topic modeling")


def S() -> sess.Session:
    return sess.SESSION


def need(cond, msg: str = "Run the earlier steps first") -> None:
    if not cond:
        raise HTTPException(409, msg)


# ---- shared helpers -------------------------------------------------------------------
def _project(method: str) -> list[dict]:
    """tool_3 translate over concept words + context keywords."""
    s = S()
    owners = owner_map(s.concept_hierarchy)
    words = list(owners) + [w for w in s.context_words if w not in owners]
    labels = [owners[w]["id"] if w in owners else None for w in words]
    return project_words(s.corpus, words, labels, method)


def _train() -> None:
    """tool_4 modify (weighted_keywords) + model_2 train."""
    s = S()
    s.weighted_keywords = weighted_keywords(s.concept_hierarchy)
    s.weighted_keywords_version += 1
    s.topic_model = train_guided_nmf(s.corpus, s.weighted_keywords, alpha=s.guidance)
    s.topic_hierarchy = topic_hierarchy(s.corpus, s.topic_model, s.concept_hierarchy)
    s.topic_versions.append({
        "version": len(s.topic_versions) + 1,
        "guidance": s.guidance,
        "counts": {t["id"]: t["doc_count"] for t in _walk(s.topic_hierarchy)},
    })


def _walk(n: dict):
    yield n
    for c in n["children"]:
        yield from _walk(c)


def workspace() -> dict:
    s = S()
    prev = s.topic_versions[-2] if len(s.topic_versions) > 1 else None
    return {
        "concept_hierarchy": s.concept_hierarchy,
        "concept_history_depth": len(s.concept_history),
        "word_positions": s.word_positions,
        "word_positions_version": s.word_positions_version,
        "projection_method": s.projection_method,
        "context_words": s.context_words,
        "descriptor_scores": s.descriptor_scores,
        "weighted_keywords_version": s.weighted_keywords_version,
        "topic_hierarchy": public(s.topic_hierarchy) if s.topic_hierarchy else None,
        "topic_version": len(s.topic_versions),
        "previous_topic_counts": prev["counts"] if prev else None,
        "guidance": s.guidance,
        "concepts_changed_since_training": bool(s.concept_hierarchy) and weighted_keywords(s.concept_hierarchy) != s.weighted_keywords,
    }


# ---- process 1 ------------------------------------------------------------------------
class LoadReq(BaseModel):
    source: Literal["20news", "upload"] = "20news"
    texts: list[str] | None = None
    max_docs: int = Field(2000, ge=50, le=10000)


@app.post("/api/p1/load")
def p1_load(req: LoadReq):
    s = sess.reset()
    if req.source == "upload":
        docs = documents_from_texts(req.texts or [])
        if len(docs) < 30:
            raise HTTPException(400, "Need at least 30 documents of 5+ words")
        docs = docs[: req.max_docs]
    else:
        docs = load_20newsgroups(req.max_docs)
    s.corpus = build_corpus(docs)
    labels = sorted({d["label"] for d in docs if d["label"]})
    return {"n_documents": len(docs), "vocab_size": len(s.corpus.vocab), "embedding_source": s.corpus.embedding_source, "labels": labels}


@app.post("/api/p1/keywords")
def p1_keywords(n: int = 200):
    s = S()
    need(s.corpus)
    s.corpus_keywords = extract_corpus_keywords(s.corpus, n)  # tool_1 extract
    return {"corpus_keywords": s.corpus_keywords}


class SeedReq(BaseModel):
    n_concepts: int = Field(8, ge=2, le=15)


@app.post("/api/p1/seed-concepts")
def p1_seed(req: SeedReq):
    s = S()
    need(s.corpus_keywords)
    try:
        s.seed_concepts = extract_seed_concepts(s.corpus, s.corpus_keywords, req.n_concepts)  # model_1 extract
    except ModelError as e:
        raise HTTPException(502, str(e))
    return {"seed_concepts": s.seed_concepts}


class ExpandReq(BaseModel):
    per_concept: int = Field(10, ge=0, le=40)


@app.post("/api/p1/expand")
def p1_expand(req: ExpandReq):
    s = S()
    need(s.seed_concepts)
    s.concept_vectors = expand_concepts(s.corpus, s.seed_concepts, req.per_concept)  # tool_2 expand
    s.concept_vectors_version = 1
    return {"concept_vectors": s.concept_vectors}


class ConceptsReq(BaseModel):
    concepts: list[dict]


@app.post("/api/p1/revector")
def p1_revector(req: ConceptsReq):
    """Live similarity feedback while the human edits concept_vectors (no state change)."""
    s = S()
    need(s.corpus)
    return {"concept_vectors": revector(s.corpus, req.concepts)}


@app.get("/api/p1/vocab")
def p1_vocab(q: str = "", limit: int = 20):
    s = S()
    need(s.corpus)
    q = q.strip().lower()
    hits = [w for w in s.corpus.vocab if w.startswith(q)] if q else []
    hits.sort(key=lambda w: -s.corpus.df[s.corpus.word_index[w]])
    return {"words": hits[:limit]}


@app.post("/api/p1/build")
def p1_build(req: ConceptsReq):
    s = S()
    need(s.corpus)
    with s.lock:
        concepts = [c for c in revector(s.corpus, req.concepts) if c["words"]]
        if len(concepts) < 2:
            raise HTTPException(400, "Keep at least two concepts with words")
        s.concept_vectors, s.concept_vectors_version = concepts, 2  # human modify committed
        s.descriptor_scores = score_descriptors(s.corpus, concepts)  # tool_1 evaluate
        s.concept_hierarchy = build_concept_hierarchy(s.corpus, concepts, s.descriptor_scores)  # tool_4 assign
        s.concept_history = []
        in_concepts = set(owner_map(s.concept_hierarchy))
        s.context_words = [k["word"] for k in s.corpus_keywords if k["word"] not in in_concepts][:80]
        s.word_positions = _project(s.projection_method)  # tool_3 translate
        s.word_positions_version = 1
        s.topic_versions = []
        _train()  # tool_4 modify + model_2 train
        return workspace()  # tool_4 translate happens in the frontend views


@app.get("/api/workspace")
def get_workspace():
    need(S().concept_hierarchy, "No workspace yet")
    return workspace()


# ---- process 2 ------------------------------------------------------------------------
def _snippet(text: str, n: int = 220) -> str:
    return re.sub(r"\s+", " ", text)[:n]


@app.get("/api/p2/topics/{topic_id}/documents")
def p2_topic_documents(topic_id: str, limit: int = 40):
    """tool_4 select: documents assigned to the topic (or its sub-topics), ranked by weight."""
    s = S()
    need(s.topic_model)
    try:
        ks = topic_indices(s.topic_hierarchy, topic_id)
    except KeyError:
        raise HTTPException(404, "unknown topic")
    theta = s.topic_model.theta
    mask = np.isin(theta.argmax(1), ks)
    weight = theta[:, ks].sum(1)
    idx = np.where(mask)[0]
    idx = idx[np.argsort(-weight[idx])][:limit]
    docs = s.corpus.documents
    return {
        "topic_id": topic_id,
        "total": int(mask.sum()),
        "topic_documents": [{"id": int(i), "weight": round(float(weight[i]), 3), "snippet": _snippet(docs[i]["text"]), "label": docs[i]["label"]} for i in idx],
    }


@app.get("/api/p2/documents/{doc_id}")
def p2_document(doc_id: int, topic_id: str | None = None):
    """tool_4 extract: the selected document's keywords (top TF-IDF terms)."""
    s = S()
    need(s.corpus)
    if not 0 <= doc_id < len(s.corpus.documents):
        raise HTTPException(404, "unknown document")
    row = s.corpus.tfidf[doc_id]
    order = np.argsort(-row.data)[:12]
    kws = [{"word": s.corpus.vocab[row.indices[i]], "score": round(float(row.data[i]), 3)} for i in order]
    topic_words: list[str] = []
    if topic_id and s.topic_hierarchy:
        node = next((t for t in _walk(s.topic_hierarchy) if t["id"] == topic_id), None)
        topic_words = [w["word"] for w in node["top_words"]] if node else []
    owners = owner_map(s.concept_hierarchy) if s.concept_hierarchy else {}
    return {
        "document": s.corpus.documents[doc_id],
        "document_keywords": kws,
        "topic_words": topic_words,
        "concept_words": {w: n["id"] for w, n in owners.items()},
    }


# ---- process 3 ------------------------------------------------------------------------
class EditReq(BaseModel):
    words: list[str]
    action: Literal["assign", "remove", "new_concept", "new_subconcept"]
    target: str | None = None
    name: str | None = None


@app.post("/api/p3/edit")
def p3_edit(req: EditReq):
    s = S()
    need(s.concept_hierarchy)
    with s.lock:
        try:
            new = apply_edit(s.corpus, s.concept_hierarchy, s.descriptor_scores, req.words, req.action, req.target, req.name)
        except ValueError as e:
            raise HTTPException(400, str(e))
        s.push_concepts(new)
        return workspace()


@app.post("/api/concepts/undo")
def undo():
    s = S()
    need(s.concept_history, "Nothing to undo")
    s.concept_hierarchy = s.concept_history.pop()
    return workspace()


# ---- process 4 ------------------------------------------------------------------------
def _recommend() -> dict:
    s = S()
    quality = evaluate(s.corpus, s.concept_hierarchy, s.topic_hierarchy)  # tool_5 evaluate
    recs = recommend(s.corpus, s.concept_hierarchy, quality, s.topic_hierarchy)  # tool_5 assign
    rec, region = select_recommendation(recs, s.rejected, s.concept_hierarchy, s.word_positions)  # tool_5 select
    open_recs = [r for r in recs if r["id"] not in s.rejected]
    return {"quality_scores": quality, "recommendations": open_recs, "recommendation": rec, "target_region": region}


@app.post("/api/p4/recommend")
def p4_recommend():
    s = S()
    need(s.concept_hierarchy)
    return _recommend()


class DecideReq(BaseModel):
    recommendation_id: str
    action: Literal["accept", "reject"]


@app.post("/api/p4/decide")
def p4_decide(req: DecideReq):
    s = S()
    need(s.concept_hierarchy)
    with s.lock:
        current = _recommend()
        rec = next((r for r in current["recommendations"] if r["id"] == req.recommendation_id), None)
        if rec is None:
            raise HTTPException(409, "That recommendation is no longer valid")
        if req.action == "accept":
            s.push_concepts(apply_recommendation(s.corpus, s.concept_hierarchy, s.descriptor_scores, rec))  # tool_4 modify
        else:
            s.rejected.add(rec["id"])
        return {"workspace": workspace(), **_recommend()}


# ---- process 5 ------------------------------------------------------------------------
class ProjectReq(BaseModel):
    method: str


@app.post("/api/p5/project")
def p5_project(req: ProjectReq):
    s = S()
    need(s.concept_hierarchy)
    if req.method not in METHODS:
        raise HTTPException(400, f"method must be one of {METHODS}")
    with s.lock:
        s.projection_method = req.method
        s.word_positions = _project(req.method)  # tool_3 translate
        s.word_positions_version += 1
        return workspace()


# ---- process 6 ------------------------------------------------------------------------
class RetrainReq(BaseModel):
    update: Literal["sync", "strengthen", "loosen"]


@app.post("/api/p6/retrain")
def p6_retrain(req: RetrainReq):
    s = S()
    need(s.topic_model)
    with s.lock:
        if req.update == "strengthen":
            s.guidance = round(min(0.9, s.guidance + 0.15), 2)
        elif req.update == "loosen":
            s.guidance = round(max(0.0, s.guidance - 0.15), 2)
        _train()  # tool_4 modify + model_2 train
        return workspace()


# ---- static frontend ------------------------------------------------------------------
DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/")
    def index():
        return FileResponse(DIST / "index.html")
