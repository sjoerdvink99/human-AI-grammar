"""Process 1: scan -> tiles -> cell_counts -> proliferation_scores -> mitosis_scores
-> criteria -> recommendations -> ranks -> verbal_explanations.

Each function is named after the design step it implements.
"""
from __future__ import annotations

import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from PIL import Image

from . import recommend, store
from .model_client import ModelError, call_model

MAX_TILES = int(os.environ.get("MAX_TILES", "48"))
MIN_TILE = 400            # px; one tile = one high-power field (HPF)
MAX_SIDE = 6000           # scans larger than this are downscaled on upload
BATCH = int(os.environ.get("MODEL_BATCH", "6"))
PARALLEL = int(os.environ.get("MODEL_PARALLEL", "4"))
DEFAULT_THRESHOLD = recommend.Settings().mitosis_threshold

Image.MAX_IMAGE_PIXELS = 400_000_000


def save_scan(case_id: str, src: Path) -> dict:
    """Store the uploaded scan as scan.png (scan_1)."""
    img = Image.open(src).convert("RGB")
    if max(img.size) > MAX_SIDE:
        f = MAX_SIDE / max(img.size)
        img = img.resize((round(img.width * f), round(img.height * f)), Image.LANCZOS)
    out = store.case_dir(case_id) / "scan.png"
    img.save(out)
    return {"width": img.width, "height": img.height}


# ---- [tool decompose] -------------------------------------------------------
def decompose(case_id: str, scan: dict) -> list[dict]:
    W, H = scan["width"], scan["height"]
    size = max(MIN_TILE, math.ceil(math.sqrt(W * H / MAX_TILES)))
    while math.ceil(W / size) * math.ceil(H / size) > MAX_TILES:
        size += 16
    img = Image.open(store.case_dir(case_id) / "scan.png")
    tiles = []
    for row in range(math.ceil(H / size)):
        for col in range(math.ceil(W / size)):
            x, y = col * size, row * size
            w, h = min(size, W - x), min(size, H - y)
            if w < size / 4 or h < size / 4:
                continue  # sliver at the edge: too small to be a field
            tid = f"r{row}c{col}"
            path = store.case_dir(case_id) / "tiles" / f"{tid}.png"
            img.crop((x, y, x + w, y + h)).save(path)
            tiles.append({"tile_id": tid, "row": row, "col": col, "x": x, "y": y, "w": w, "h": h,
                          "path": str(path)})
    return tiles


# ---- batched model calls with validation ------------------------------------
def _run_batched(role: str, tiles: list[dict], build_prompt: Callable[[list[dict]], str],
                 parse_tile: Callable[[dict, dict], dict], warnings: list[str],
                 on_progress: Callable[[int], None]) -> dict[str, dict]:
    batches = [tiles[i : i + BATCH] for i in range(0, len(tiles), BATCH)]
    results: dict[str, dict] = {}
    done = [0]

    def run(batch: list[dict]) -> dict[str, dict]:
        ids = {t["tile_id"]: t for t in batch}
        got: dict[str, dict] = {}
        last_err = None
        for _attempt in range(2):
            todo = [t for t in batch if t["tile_id"] not in got]
            if not todo:
                break
            try:
                out = call_model(role, build_prompt(todo), [Path(t["path"]) for t in todo])
                for item in out.get("tiles", []):
                    tid = str(item.get("tile_id", ""))
                    if tid in ids and tid not in got:
                        try:
                            got[tid] = parse_tile(item, ids[tid])
                        except (TypeError, ValueError, KeyError) as e:
                            last_err = e
            except ModelError as e:
                last_err = e
        for t in batch:
            if t["tile_id"] not in got:
                warnings.append(f"{role}: no valid output for tile {t['tile_id']} ({last_err})")
        done[0] += len(batch)
        on_progress(done[0])
        return got

    with ThreadPoolExecutor(PARALLEL) as ex:
        for got in ex.map(run, batches):
            results.update(got)
    return results


def _tile_list(tiles: list[dict]) -> str:
    return "\n".join(f"- tile_id {t['tile_id']}: file {Path(t['path']).name} ({t['w']}x{t['h']} px)" for t in tiles)


# ---- [model_1 extract] -> cell_counts ---------------------------------------
def extract_cell_counts(tiles, warnings, on_progress) -> list[dict]:
    def prompt(batch):
        return (
            "You are model_1, a cell counter for H&E-stained histopathology. Each image is one "
            "high-power field (tile) of a tumour scan. For every tile, count the cell nuclei "
            "visible (purple/blue round or oval bodies; include dark condensed nuclei). An estimate "
            "is fine for crowded tiles.\n\nTiles:\n" + _tile_list(batch) +
            '\n\nReturn JSON: {"tiles": [{"tile_id": "<id>", "cell_count": <integer>}]} with one entry per tile.'
        )

    def parse(item, tile):
        n = int(round(float(item["cell_count"])))
        if n < 0 or n > 20000:
            raise ValueError("cell_count out of range")
        return {"tile_id": tile["tile_id"], "cell_count": n}

    res = _run_batched("model_1", tiles, prompt, parse, warnings, on_progress)
    return [res.get(t["tile_id"], {"tile_id": t["tile_id"], "cell_count": None}) for t in tiles]


# ---- [model_2 evaluate] -> proliferation_scores ------------------------------
def evaluate_proliferation(tiles, cell_counts, warnings, on_progress) -> list[dict]:
    counts = {c["tile_id"]: c["cell_count"] for c in cell_counts}

    def prompt(batch):
        lines = "\n".join(f"- tile_id {t['tile_id']}: file {Path(t['path']).name}, cell_count {counts.get(t['tile_id'])}"
                          for t in batch)
        return (
            "You are model_2, a proliferation assessor for H&E-stained tumour tissue. For each tile "
            "(one high-power field), rate proliferative activity from 0 to 1: consider density of "
            "tumour cells, nuclear enlargement and crowding, hyperchromasia, and presence of dark "
            "condensed chromatin. 0 = quiescent stroma/background, 1 = densely packed, highly "
            "proliferative tumour. Use the given cell counts as context.\n\nTiles:\n" + lines +
            '\n\nReturn JSON: {"tiles": [{"tile_id": "<id>", "score": <number 0..1>}]} with one entry per tile.'
        )

    def parse(item, tile):
        s = float(item["score"])
        if not 0 <= s <= 1:
            raise ValueError("score out of range")
        return {"tile_id": tile["tile_id"], "score": round(s, 3)}

    res = _run_batched("model_2", tiles, prompt, parse, warnings, on_progress)
    return [res.get(t["tile_id"], {"tile_id": t["tile_id"], "score": None}) for t in tiles]


# ---- [model_3 evaluate] -> mitosis_scores ------------------------------------
def evaluate_mitosis(tiles, cell_counts, proliferation_scores, warnings, on_progress) -> list[dict]:
    counts = {c["tile_id"]: c["cell_count"] for c in cell_counts}
    prolif = {p["tile_id"]: p["score"] for p in proliferation_scores}
    by_id = {t["tile_id"]: t for t in tiles}

    def prompt(batch):
        lines = "\n".join(
            f"- tile_id {t['tile_id']}: file {Path(t['path']).name} ({t['w']}x{t['h']} px), "
            f"cell_count {counts.get(t['tile_id'])}, proliferation {prolif.get(t['tile_id'])}"
            for t in batch)
        return (
            "You are model_3, a mitotic-figure detector for H&E-stained tumour tissue. In each tile, "
            "find candidate mitotic figures: very dark, condensed chromatin in bar (metaphase plate), "
            "cross/star, clumped or paired (anaphase/telophase) shapes, without a nuclear membrane. "
            "Report each candidate with its centre as fractions of tile width (x) and height (y), "
            "0..1 from the top-left corner, and a score from 0 to 1 for how likely it is a true "
            "mitosis (low scores for ambiguous dark nuclei, apoptotic bodies, or debris). Report at "
            "most 15 candidates per tile; an empty list is valid.\n\nTiles:\n" + lines +
            '\n\nReturn JSON: {"tiles": [{"tile_id": "<id>", "candidates": [{"x": <0..1>, "y": <0..1>, "score": <0..1>}]}]} '
            "with one entry per tile."
        )

    def parse(item, tile):
        cands = []
        for c in item["candidates"][:15]:
            x, y, s = float(c["x"]), float(c["y"]), float(c["score"])
            if not (0 <= x <= 1 and 0 <= y <= 1 and 0 <= s <= 1):
                continue  # drop malformed candidates rather than the whole tile
            cands.append((x, y, s))
        return {"tile_id": tile["tile_id"], "candidates": cands}

    res = _run_batched("model_3", tiles, prompt, parse, warnings, on_progress)
    out = []
    for tid, r in res.items():
        t = by_id[tid]
        for i, (x, y, s) in enumerate(sorted(r["candidates"], key=lambda c: -c[2])):
            out.append({"cell_id": f"{tid}-m{i}", "tile_id": tid,
                        "x": round(t["x"] + x * t["w"]), "y": round(t["y"] + y * t["h"]),
                        "score": round(s, 3)})
    return out


# ---- [tool compose] -> criteria ----------------------------------------------
CRITERIA_COLUMNS = ["tile_id", "row", "col", "x", "y", "w", "h", "cell_count", "density_per_mpx",
                    "proliferation", "n_candidates", f"n_mitoses_ge_{DEFAULT_THRESHOLD}",
                    "max_mitosis", "sum_mitosis"]


def compose_criteria(tiles, cell_counts, proliferation_scores, mitosis_scores) -> dict:
    counts = {c["tile_id"]: c["cell_count"] for c in cell_counts}
    prolif = {p["tile_id"]: p["score"] for p in proliferation_scores}
    rows = []
    for t in tiles:
        ms = [m["score"] for m in mitosis_scores if m["tile_id"] == t["tile_id"]]
        cc = counts.get(t["tile_id"])
        rows.append({
            "tile_id": t["tile_id"], "row": t["row"], "col": t["col"],
            "x": t["x"], "y": t["y"], "w": t["w"], "h": t["h"],
            "cell_count": cc,
            "density_per_mpx": None if cc is None else round(cc / (t["w"] * t["h"]) * 1e6, 1),
            "proliferation": prolif.get(t["tile_id"]),
            "n_candidates": len(ms),
            f"n_mitoses_ge_{DEFAULT_THRESHOLD}": sum(1 for s in ms if s >= DEFAULT_THRESHOLD),
            "max_mitosis": max(ms, default=0.0),
            "sum_mitosis": round(sum(ms), 3),
        })
    return {"columns": CRITERIA_COLUMNS, "rows": rows}


def recommend_version(criteria, mitosis_scores, settings: recommend.Settings) -> dict:
    """[tool select] then [tool rank]."""
    recs = recommend.select(criteria, mitosis_scores, settings)
    ranks = recommend.rank(recs)
    return {"settings": settings.to_dict(), "local": recs["local"], "hpf": recs["hpf"],
            "cell": recs["cell"], "ranks": ranks}


# ---- the whole process ---------------------------------------------------------
def run_analysis(case_id: str) -> None:
    state = store.load(case_id)
    warnings: list[str] = []

    def stage(name, pct):
        store.update(case_id, status="running", stage=name, progress=pct)

    try:
        stage("decompose", 0)
        tiles = decompose(case_id, state["scan"])
        n = len(tiles)
        store.update(case_id, tiles=tiles)

        stage("model_1 extract: counting cells", 5)
        cell_counts = extract_cell_counts(tiles, warnings, lambda d: stage("model_1 extract: counting cells", 5 + 30 * d // n))
        stage("model_2 evaluate: proliferation", 35)
        prolif = evaluate_proliferation(tiles, cell_counts, warnings, lambda d: stage("model_2 evaluate: proliferation", 35 + 30 * d // n))
        stage("model_3 evaluate: mitoses", 65)
        mitosis = evaluate_mitosis(tiles, cell_counts, prolif, warnings, lambda d: stage("model_3 evaluate: mitoses", 65 + 30 * d // n))

        if all(c["cell_count"] is None for c in cell_counts) and not mitosis:
            raise RuntimeError("all model calls failed: " + "; ".join(warnings[:3]))

        stage("compose / select / rank / translate", 96)
        criteria = compose_criteria(tiles, cell_counts, prolif, mitosis)
        settings = recommend.Settings()
        v1 = recommend_version(criteria, mitosis, settings)
        explanations = recommend.translate(v1, v1["ranks"], criteria, settings)

        store.update(case_id, status="done", stage="done", progress=100, warnings=warnings,
                     cell_counts=cell_counts, proliferation_scores=prolif, mitosis_scores=mitosis,
                     criteria=criteria, recommendations={"1": v1}, active_version="1",
                     verbal_explanations=explanations)
    except Exception as e:  # surfaced in the UI
        store.update(case_id, status="error", error=f"{type(e).__name__}: {e}", warnings=warnings)
        raise


if __name__ == "__main__":  # debug: python -m server.pipeline <case_id>
    import sys

    run_analysis(sys.argv[1])
    print(json.dumps(store.load(sys.argv[1])["recommendations"]["1"]["ranks"][:5], indent=1))
