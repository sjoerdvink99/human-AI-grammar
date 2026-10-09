"""Processes 1-5 of the design. Function names are prefixed with the process number."""
from __future__ import annotations

import math
import random
import re
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from . import store
from .llm import ModelError, run_model

Progress = Callable[[str], None]

# Shared image/text "embedding" space used by model_2 (see NOTES.md).
ATTRIBUTES = [
    "round", "elongated", "angular", "symmetric", "pointed", "curved_outline",
    "has_wheels", "has_legs", "has_fins_or_wings", "has_petals_or_leaves", "has_handle_or_stick",
    "has_dome_or_canopy", "has_tail", "has_spots_or_pattern", "has_eye",
    "organic", "man_made", "animal", "plant", "vehicle", "building", "sky_object", "toy_or_tool",
    "red", "orange", "yellow", "green", "blue", "purple", "brown", "dark", "white_or_pale",
]
DIM = len(ATTRIBUTES)
SHEET_TILES = 16
TILE = 192
PARALLEL = 4


def _noop(_: str) -> None:
    pass


# ---------------------------------------------------------------- helpers
def contact_sheet(crop_files: list[Path], tag: str) -> Path:
    """tool: compose up to 16 crops into one numbered grid image so one model call sees many crops."""
    n = len(crop_files)
    cols = min(4, n)
    rows = math.ceil(n / cols)
    sheet = Image.new("RGB", (cols * TILE, rows * TILE), "white")
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.load_default(size=22)
    except TypeError:
        font = ImageFont.load_default()
    for i, f in enumerate(crop_files):
        im = Image.open(f).convert("RGB")
        im.thumbnail((TILE - 12, TILE - 12))
        x, y = (i % cols) * TILE, (i // cols) * TILE
        sheet.paste(im, (x + (TILE - im.width) // 2, y + (TILE - im.height) // 2))
        draw.rectangle([x, y, x + TILE - 1, y + TILE - 1], outline=(160, 160, 160), width=2)
        draw.rectangle([x + 2, y + 2, x + 34, y + 28], fill=(0, 0, 0))
        draw.text((x + 6, y + 3), str(i + 1), fill=(255, 255, 255), font=font)
    out = store.SHEETS_DIR / f"{tag}_{uuid.uuid4().hex[:8]}.png"
    sheet.save(out)
    return out


def _chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i : i + n]


def _crop_path(state: dict, cid: str) -> Path:
    for c in state["object_crops"]:
        if c["id"] == cid:
            return store.DATA / c["file"]
    raise KeyError(cid)


def _clip01(x) -> float:
    try:
        return float(min(1.0, max(0.0, float(x))))
    except (TypeError, ValueError):
        return 0.0


def _per_tile(result, n: int, key: str) -> dict[int, dict]:
    """Validate a {"tiles":[{"tile":i,...}]} answer from model_2."""
    items = result.get("tiles", []) if isinstance(result, dict) else result
    out: dict[int, dict] = {}
    for it in items or []:
        try:
            t = int(it.get("tile"))
        except (TypeError, ValueError, AttributeError):
            continue
        if 1 <= t <= n and key in it:
            out[t] = it
    return out


def _attr_vector(d) -> list[float]:
    if isinstance(d, list) and len(d) == DIM:
        return [_clip01(v) for v in d]
    if isinstance(d, dict):
        return [_clip01(d.get(a, 0.0)) for a in ATTRIBUTES]
    raise ValueError("bad attribute vector")


# ---------------------------------------------------------------- process 1
DETECT_PROMPT = """You are model_1, a class-agnostic object detector.
Find every distinct, separate foreground object in the image (ignore background, ground, sky).
Return ONLY JSON: {{"objects":[{{"box":[x0,y0,x1,y1],"name":"short guess"}}]}}
Box coordinates are fractions of image width/height in [0,1], tight around each object.
The image is {w}x{h} pixels. At most 12 objects."""


def p1_extract_objects(progress: Progress = _noop) -> None:
    """[model_1 extract]: source_images -> object_crops."""
    state = store.load()
    sources = state["source_images"]
    if not sources:
        raise ValueError("Upload or generate source images first.")

    def detect(src):
        path = store.DATA / src["file"]
        res = run_model("model_1", DETECT_PROMPT.format(w=src["w"], h=src["h"]), [path])
        boxes = []
        for o in (res.get("objects", []) if isinstance(res, dict) else []):
            b = o.get("box") if isinstance(o, dict) else None
            if not (isinstance(b, list) and len(b) == 4):
                continue
            x0, y0, x1, y1 = (_clip01(v) for v in b)
            x0, x1 = sorted((x0, x1))
            y0, y1 = sorted((y0, y1))
            if (x1 - x0) * src["w"] < 8 or (y1 - y0) * src["h"] < 8:
                continue
            boxes.append(([x0, y0, x1, y1], str(o.get("name", ""))[:40]))
        return src, boxes

    crops = []
    done = 0
    with ThreadPoolExecutor(PARALLEL) as ex:
        for src, boxes in ex.map(detect, sources):
            done += 1
            progress(f"model_1 extract: {done}/{len(sources)} images")
            im = Image.open(store.DATA / src["file"]).convert("RGB")
            for box, name in boxes:
                x0, y0, x1, y1 = box
                pad = 0.04
                px = [max(0, (x0 - pad * (x1 - x0)) * im.width), max(0, (y0 - pad * (y1 - y0)) * im.height),
                      min(im.width, (x1 + pad * (x1 - x0)) * im.width), min(im.height, (y1 + pad * (y1 - y0)) * im.height)]
                cid = "c" + uuid.uuid4().hex[:8]
                rel = f"crops/{cid}.png"
                im.crop(tuple(int(v) for v in px)).save(store.DATA / rel)
                crops.append({"id": cid, "source_id": src["id"], "file": rel, "box": box, "detector_label": name})
    with store.Txn() as s:
        s["object_crops"] = crops
        s["recognition_labels"] = {}
        s["unknown_images"] = []
        s["unknown_embeddings"] = {}
        s["clusters"] = None


RECOGNIZE_PROMPT = """You are model_2, a closed-vocabulary recognizer.
The image is a grid of {n} numbered object crops (number in the black box at each tile's top-left).
Known vocabulary: {vocab}.
For each tile, choose the label from the known vocabulary if the object clearly is one of them;
otherwise answer "unknown". Do NOT invent labels outside the vocabulary.
Return ONLY JSON: {{"tiles":[{{"tile":1,"label":"...","confidence":0.0}}]}} with one entry per tile."""


def p1_recognize(progress: Progress = _noop) -> None:
    """[model_2 assign]: object_crops -> recognition_labels (categorical, vocabulary + unknown)."""
    state = store.load()
    crops = state["object_crops"]
    vocab = [v.strip().lower() for v in state["known_vocabulary"] if v.strip()]
    allowed = set(vocab) | {"unknown"}
    batches = list(_chunks(crops, SHEET_TILES))

    def recog(batch):
        sheet = contact_sheet([store.DATA / c["file"] for c in batch], "recog")
        res = run_model("model_2", RECOGNIZE_PROMPT.format(n=len(batch), vocab=", ".join(vocab)), [sheet])
        tiles = _per_tile(res, len(batch), "label")
        out = {}
        for i, c in enumerate(batch, start=1):
            it = tiles.get(i, {})
            label = str(it.get("label", "unknown")).strip().lower()
            if label not in allowed:  # enforce the fixed categorical set
                label = "unknown"
            out[c["id"]] = {"label": label, "confidence": _clip01(it.get("confidence", 0.5))}
        return out

    labels: dict = {}
    with ThreadPoolExecutor(PARALLEL) as ex:
        for i, part in enumerate(ex.map(recog, batches), start=1):
            labels.update(part)
            progress(f"model_2 assign: {i}/{len(batches)} sheets")
    with store.Txn() as s:
        s["recognition_labels"] = labels


def p1_select_unknown() -> list[str]:
    """[tool_2 select]: keep crops labelled unknown."""
    with store.Txn() as s:
        s["unknown_images"] = [c["id"] for c in s["object_crops"]
                               if s["recognition_labels"].get(c["id"], {}).get("label") == "unknown"]
        return s["unknown_images"]


EMBED_IMAGES_PROMPT = """You are model_2, a vision-language encoder that maps images into a fixed attribute space.
The image is a grid of {n} numbered object crops (number in the black box at each tile's top-left).
For each tile, rate how strongly each attribute applies to the object, from 0.0 to 1.0:
{attrs}
Return ONLY JSON: {{"tiles":[{{"tile":1,"attributes":{{"round":0.0, ...all {dim} attributes...}}}}]}}"""


def p1_embed_unknown(progress: Progress = _noop) -> None:
    """[model_2 translate]: unknown_images -> unknown_embeddings (float[32] each)."""
    state = store.load()
    ids = state["unknown_images"]
    batches = list(_chunks(ids, SHEET_TILES))

    def embed(batch):
        sheet = contact_sheet([_crop_path(state, i) for i in batch], "embed")
        res = run_model("model_2", EMBED_IMAGES_PROMPT.format(n=len(batch), attrs=", ".join(ATTRIBUTES), dim=DIM), [sheet])
        tiles = _per_tile(res, len(batch), "attributes")
        out = {}
        for i, cid in enumerate(batch, start=1):
            if i not in tiles:
                raise ModelError(f"model_2 translate: no attributes for tile {i}")
            out[cid] = _attr_vector(tiles[i]["attributes"])
        return out

    emb: dict = {}
    with ThreadPoolExecutor(PARALLEL) as ex:
        for i, part in enumerate(ex.map(embed, batches), start=1):
            emb.update(part)
            progress(f"model_2 translate: {i}/{len(batches)} sheets")
    with store.Txn() as s:
        s["unknown_embeddings"] = emb


def run_process_1(progress: Progress = _noop) -> None:
    p1_extract_objects(progress)
    p1_recognize(progress)
    n = len(p1_select_unknown())
    progress(f"tool_2 select: {n} unknown objects")
    if n:
        p1_embed_unknown(progress)


# ---------------------------------------------------------------- embedding math (tools)
def emb_matrix(state: dict, ids: list[str]) -> np.ndarray:
    return np.array([state["unknown_embeddings"][i] for i in ids], dtype=float)


def centered(state: dict, X: np.ndarray) -> np.ndarray:
    allX = np.array(list(state["unknown_embeddings"].values()), dtype=float)
    return X - allX.mean(axis=0)


def cosine(A: np.ndarray, b: np.ndarray) -> np.ndarray:
    na = np.linalg.norm(A, axis=1) + 1e-9
    nb = np.linalg.norm(b) + 1e-9
    return (A @ b) / (na * nb)


# ---------------------------------------------------------------- process 2
def kmeans(X: np.ndarray, k: int, seed: int = 0, iters: int = 100) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = len(X)
    k = max(1, min(k, n))
    # k-means++ init
    centers = [X[rng.integers(n)]]
    for _ in range(1, k):
        d2 = np.min(((X[:, None, :] - np.array(centers)[None]) ** 2).sum(-1), axis=1)
        p = d2 / d2.sum() if d2.sum() > 0 else np.full(n, 1 / n)
        centers.append(X[rng.choice(n, p=p)])
    C = np.array(centers)
    labels = np.zeros(n, dtype=int)
    for _ in range(iters):
        new = ((X[:, None, :] - C[None]) ** 2).sum(-1).argmin(1)
        if (new == labels).all() and _ > 0:
            break
        labels = new
        for j in range(k):
            if (labels == j).any():
                C[j] = X[labels == j].mean(0)
    return labels


def pca2(X: np.ndarray) -> np.ndarray:
    Xc = X - X.mean(0)
    if len(X) < 2:
        return np.zeros((len(X), 2))
    _, _, vt = np.linalg.svd(Xc, full_matrices=False)
    P = Xc @ vt[:2].T
    if P.shape[1] < 2:
        P = np.hstack([P, np.zeros((len(P), 1))])
    span = np.abs(P).max(0)
    span[span == 0] = 1
    return P / span


def p2_cluster(k: int | None = None) -> dict:
    """[tool_1 assign] k-means -> cluster_memberships, then [tool_1 translate] PCA -> cluster_overview coords."""
    with store.Txn() as s:
        ids = [i for i in s["unknown_images"] if i in s["unknown_embeddings"]]
        if not ids:
            raise ValueError("No embedded unknown images; run process 1 first.")
        X = emb_matrix(s, ids)
        if k is None:
            k = max(2, round(math.sqrt(len(ids) / 2)))
        labels = kmeans(X, k)
        coords = pca2(X)
        s["clusters"] = {
            "k": int(k),
            "memberships": {i: int(l) for i, l in zip(ids, labels)},
            "coords": {i: [float(c[0]), float(c[1])] for i, c in zip(ids, coords)},
        }
        return s["clusters"]


def point_in_polygon(x: float, y: float, poly: list[list[float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1:
            inside = not inside
    return inside


def p2_select_in_lasso(lasso_region: list[list[float]]) -> list[str]:
    """[tool_2 select]: lasso polygon (in PCA coords) -> selected_cluster_images."""
    s = store.load()
    if not s["clusters"]:
        raise ValueError("Cluster first.")
    if len(lasso_region) < 3:
        return []
    return [i for i, (x, y) in s["clusters"]["coords"].items() if point_in_polygon(x, y, lasso_region)]


def assign_class_name(class_name: str, image_ids: list[str], via: str) -> dict:
    """[human assign] (processes 2 and 3): attach class_name to the chosen images."""
    name = class_name.strip()
    if not name:
        raise ValueError("Class name is empty.")
    if not image_ids:
        raise ValueError("No images selected.")
    with store.Txn() as s:
        cls = s["classes"].get(name) or store.new_class(name)
        cls["assigned_images"] = sorted(set(cls["assigned_images"]) | set(image_ids))
        cls["assigned_via"] = via
        s["classes"][name] = cls
        s["active_class"] = name
        return cls


# ---------------------------------------------------------------- process 3
def p3_sample(n: int = 12, seed: int | None = None) -> list[str]:
    """[tool_2 select]: random sample of unknown images to pick a seed from."""
    s = store.load()
    ids = [i for i in s["unknown_images"] if i in s["unknown_embeddings"]]
    rng = random.Random(seed)
    return rng.sample(ids, min(n, len(ids)))


def p3_match(seed_image: str, k: int = 10) -> list[dict]:
    """[tool_2 match]: cosine nearest neighbours of the seed in embedding space -> related_images."""
    s = store.load()
    ids = [i for i in s["unknown_images"] if i in s["unknown_embeddings"]]
    if seed_image not in ids:
        raise ValueError("Seed is not an embedded unknown image.")
    X = centered(s, emb_matrix(s, ids))
    sims = cosine(X, X[ids.index(seed_image)])
    order = np.argsort(-sims)[: k + 1]
    return [{"id": ids[j], "similarity": float(sims[j])} for j in order]


# ---------------------------------------------------------------- process 4
PHRASE_PROMPT = """You are helping teach an object detector a new class: "{name}".
List 10 short, distinct visual feature phrases that describe what a "{name}" looks like in an image
(shape, parts, colors, textures, typical context). Each phrase 2-8 words.
Write one phrase per line, no numbering, no extra text."""


def p4_compose_prompt(class_name: str) -> str:
    """[tool_2 compose]: class_name -> phrase_prompt."""
    return PHRASE_PROMPT.format(name=class_name.strip())


def p4_generate_phrases(phrase_prompt: str) -> str:
    """[model_3 generate]~: phrase_prompt -> raw_phrases."""
    return run_model("model_3", phrase_prompt, expect_json=False)


def p4_decompose(raw_phrases: str) -> list[str]:
    """[tool_2 decompose]: raw_phrases -> feature_phrases*."""
    out, seen = [], set()
    for line in raw_phrases.splitlines():
        line = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip().strip('"').rstrip(".").strip()
        if not line or len(line) > 80 or line.endswith(":"):
            continue
        key = line.lower()
        if key not in seen:
            seen.add(key)
            out.append(line)
    return out


def run_process_4(class_name: str) -> dict:
    prompt = p4_compose_prompt(class_name)
    raw = p4_generate_phrases(prompt)
    phrases = p4_decompose(raw)
    if not phrases:
        raise ModelError("model_3 returned no usable phrases; regenerate.")
    with store.Txn() as s:
        cls = s["classes"][class_name]
        if cls["raw_phrases"]:
            cls["phrase_rounds"].append({"raw_phrases": cls["raw_phrases"], "feature_phrases": cls["feature_phrases"]})
        cls["phrase_prompt"] = prompt
        cls["raw_phrases"] = raw
        cls["feature_phrases"] = phrases
        cls["selected_phrases"] = []
        return cls


# ---------------------------------------------------------------- process 5
SCORE_PROMPT = """You are model_2, a vision-language matcher.
The image is a grid of {n} numbered object crops (number in the black box at each tile's top-left).
For each tile, give a similarity score from 0.0 to 1.0 for how well the object matches the class "{name}"
(1.0 = clearly a typical {name}; ~0.5 = atypical/ambiguous {name} or partly similar; 0.0 = unrelated).
Return ONLY JSON: {{"tiles":[{{"tile":1,"score":0.0}}]}} with one entry per tile."""


def p5_score(class_name: str, progress: Progress = _noop) -> dict[str, float]:
    """[model_2 evaluate]: class_name + unknown_images -> similarity_scores."""
    state = store.load()
    ids = state["unknown_images"]
    batches = list(_chunks(ids, SHEET_TILES))

    def score(batch):
        sheet = contact_sheet([_crop_path(state, i) for i in batch], "score")
        res = run_model("model_2", SCORE_PROMPT.format(n=len(batch), name=class_name), [sheet])
        tiles = _per_tile(res, len(batch), "score")
        return {cid: _clip01(tiles.get(i, {}).get("score", 0.0)) for i, cid in enumerate(batch, start=1)}

    scores: dict = {}
    with ThreadPoolExecutor(PARALLEL) as ex:
        for i, part in enumerate(ex.map(score, batches), start=1):
            scores.update(part)
            progress(f"model_2 evaluate: {i}/{len(batches)} sheets")
    with store.Txn() as s:
        s["classes"][class_name]["similarity_scores"] = scores
    return scores


def p5_filter(class_name: str, filter_ranges: dict) -> dict:
    """[tool_2 select]: similarity_scores + filter_ranges -> simple_candidates + hard_candidates."""
    def rng(key):
        lo, hi = (float(v) for v in filter_ranges[key])
        return (min(lo, hi), max(lo, hi))

    simple, hard = rng("simple"), rng("hard")
    with store.Txn() as s:
        cls = s["classes"][class_name]
        scores = cls["similarity_scores"]
        order = sorted(scores, key=lambda i: -scores[i])
        sc = [i for i in order if simple[0] <= scores[i] <= simple[1]]
        hc = [i for i in order if hard[0] <= scores[i] <= hard[1] and i not in sc]
        cls["filter_ranges"] = {"simple": list(simple), "hard": list(hard)}
        cls["simple_candidates"] = sc
        cls["hard_candidates"] = hc
        # default: everything kept until the human deselects
        cls["curated_simple"] = list(sc)
        cls["curated_hard"] = []
        return cls
