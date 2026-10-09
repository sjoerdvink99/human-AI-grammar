"""REST service: paper collection, similarity search (tool_6), JSON export (tool_7)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

from . import embed, store
from .llm import LLMError
from .search import SimilaritySettings, match_seeds, match_vector

app = FastAPI(title="Literature explorer")


@lru_cache
def corpus() -> tuple[list[dict], dict[str, store.VectorIndex]]:
    if not store.DB_PATH.exists():
        raise HTTPException(503, "Corpus not prepared. Run `uv run python -m app.prepare` in backend/.")
    return store.load_papers(), store.load_indexes()


def results(papers: list[dict], hits: list[tuple[int, float]]) -> list[dict]:
    return [{"id": i, "score": round(s, 4), "title": papers[i]["title"]} for i, s in hits]


@app.get("/api/papers")
def get_papers() -> dict:
    """paper_corpus_1 + specter_projection_1 + glove_projection_1."""
    papers, idx = corpus()
    return {
        "papers": papers,
        "projections": {m: idx[m].xy.round(5).tolist() for m in store.METHODS},
        "facets": embed.FACETS,
    }


class SeedRequest(SimilaritySettings):
    seeds: list[int] = Field(min_length=1)


@app.post("/api/similar")
def similar(req: SeedRequest) -> dict:
    """Process 3, tool_6 match: seed_papers_1 + similarity_settings_1 -> similar_papers_1 + similarity_scores_1."""
    papers, idx = corpus()
    if any(not 0 <= s < len(papers) for s in req.seeds):
        raise HTTPException(400, "unknown seed paper id")
    return {"results": results(papers, match_seeds(idx[req.method], req.seeds, req))}


class WorkingAbstract(BaseModel):
    """working_abstract_1."""

    title: str = ""
    abstract: str = ""
    k: int = Field(25, ge=1, le=200)

    @field_validator("abstract")
    @classmethod
    def long_enough(cls, v: str) -> str:
        if len(v.split()) < 10:
            raise ValueError("abstract must have at least 10 words")
        return v


@app.post("/api/similar_abstract")
async def similar_abstract(req: WorkingAbstract) -> dict:
    """Process 4: model_1 translate (query_embedding_1), then tool_6 match."""
    papers, idx = corpus()
    text = f"{req.title.strip()}. {req.abstract.strip()}" if req.title.strip() else req.abstract.strip()
    try:
        q = await run_in_threadpool(embed.specter_embed, [("query", text)], batch=1, workers=1)
    except LLMError as e:
        raise HTTPException(502, f"embedding model failed: {e}")
    if not q[0].any():
        raise HTTPException(502, "embedding model returned no valid vector; try again")
    return {
        "results": results(papers, match_vector(idx["specter"], q[0], req.k)),
        "query_embedding": q[0].tolist(),
    }


class ExportRequest(BaseModel):
    ids: list[int]


@app.post("/api/export")
def export(req: ExportRequest) -> JSONResponse:
    """Process 6, tool_7 translate: saved_papers_1 -> saved_papers_json_1."""
    papers, _ = corpus()
    fields = ("title", "authors", "venue", "year", "doi", "abstract", "keywords")
    body = [{f: papers[i][f] for f in fields} for i in req.ids if 0 <= i < len(papers)]
    return JSONResponse(body, headers={"Content-Disposition": 'attachment; filename="saved_papers.json"'})


_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _dist.exists():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="ui")
