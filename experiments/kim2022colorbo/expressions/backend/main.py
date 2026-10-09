"""FastAPI backend. Run: uvicorn main:app --port 8000 (from backend/)."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import color_embedding as ce
import image_tools as it
import pipeline as pl

app = FastAPI(title="System X — mandala colouring")
STATE = {"embedding": ce.load_or_train(), "training_palettes": ce.load_training_palettes()}


def embedding_view(emb: ce.ColorEmbedding) -> dict:
    return {
        "n_palettes": emb.n_palettes,
        "dim": int(emb.vectors.shape[1]),
        "tokens": [
            {"token": t, "hex": emb.centers[t], "count": emb.counts[t], "x": emb.coords2d[t][0], "y": emb.coords2d[t][1]}
            for t in range(len(emb.centers))
        ],
    }


# ---------- Process 1 ----------

@app.get("/api/training_palettes")
def get_training_palettes():
    return STATE["training_palettes"]


@app.get("/api/color_embedding")
def get_embedding():
    return embedding_view(STATE["embedding"])


@app.post("/api/color_embedding/train")
async def train(file: UploadFile | None = File(None)):
    """[model train]: training_palettes -> color_embedding. Optional CSV upload replaces the table."""
    try:
        rows = ce.load_training_palettes((await file.read()).decode()) if file else STATE["training_palettes"]
    except (ValueError, UnicodeDecodeError) as e:
        raise HTTPException(400, str(e))
    emb = ce.train_color_embedding(rows)
    ce.save_embedding(emb)
    STATE.update(embedding=emb, training_palettes=rows)
    return embedding_view(emb)


# ---------- Process 2 ----------

class RoundIn(BaseModel):
    capture: str  # data URL produced by [tool_1 translate]
    request: str
    source: str = "paper"


def round_view(r: pl.Round, with_completions: bool = False) -> dict:
    out = {
        "id": r.id,
        "request": r.request,
        "source": r.source,
        "processed_image": it.to_data_url(it.processed_preview(r.processed)),
        "pieces": r.pieces,
        "pieces_image": it.to_data_url(it.render_label_groups(r.labels, r.processed["line_mask"], [[p["id"]] for p in r.pieces])),
        "used_colors": r.used_colors,
        "segments": r.segments,
        "segments_image": it.to_data_url(it.render_label_groups(r.labels, r.processed["line_mask"], [s["piece_ids"] for s in r.segments])),
    }
    if with_completions:
        out.update(
            suggested_colors=r.suggested_colors,
            match_source=r.match_source,
            match_note=r.match_note,
            ai_palettes=r.ai_palettes,
            completed_mandalas=[{"palette": c["palette"], "image": it.to_data_url(c["full"])} for c in r.completed],
            projected_view=it.to_data_url(it.render_projection_grid([c["full"] for c in r.completed])),
        )
    return out


@app.post("/api/rounds")
def create_round(body: RoundIn):
    """[tool_2 modify] -> [tool_2 extract] -> [tool_2 compose]."""
    try:
        r = pl.start_round(body.capture, body.request, body.source)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return round_view(r)


def get_round(rid: str) -> pl.Round:
    if rid not in pl.ROUNDS:
        raise HTTPException(404, "unknown round")
    return pl.ROUNDS[rid]


@app.post("/api/rounds/{rid}/match")
def match(rid: str):
    """[model match] -> [tool_2 select] -> [tool_2 modify] -> projected_view_1 for [tool_3 execute]."""
    r = get_round(rid)
    emb = STATE["embedding"]
    pl.match_colors(emb, r)
    pl.select_palettes(emb, r)
    pl.complete_mandalas(r)
    return round_view(r, with_completions=True)


# ---------- Process 3 ----------

class CompletionChoice(BaseModel):
    index: int


@app.post("/api/rounds/{rid}/select_completion")
def select_completion(rid: str, choice: CompletionChoice):
    r = get_round(rid)
    try:
        comp = pl.select_completion(r, choice.index)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"selected_completion": it.to_data_url(comp["full"]), "projected_view": it.to_data_url(comp["overlay"])}


# ---------- Process 4 ----------

class LayerChoice(BaseModel):
    completion_index: int
    x: float  # in working-image pixels (0..512)
    y: float


@app.post("/api/rounds/{rid}/layer")
def layer(rid: str, choice: LayerChoice):
    r = get_round(rid)
    try:
        res = pl.decompose_and_select_layer(r, choice.completion_index, choice.x, choice.y)
    except ValueError as e:
        raise HTTPException(400, str(e))
    layers = [{"segment_id": l["segment_id"], "color": l["color"], "ring": l["ring"], "image": it.to_data_url(l["image"])}
              for l in res["layers"]]
    sel = res["selected_index"]
    return {
        "layers": layers,
        "selected_index": sel,
        "selected_layer": layers[sel]["image"] if sel is not None else None,
        "projected_view": layers[sel]["image"] if sel is not None else None,
    }


# ---------- static frontend (after `npm run build`) ----------

DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="static")
else:
    @app.get("/")
    def no_frontend():
        return FileResponse(Path(__file__).resolve().parent.parent / "README.md")
