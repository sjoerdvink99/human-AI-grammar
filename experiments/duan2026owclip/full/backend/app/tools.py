"""Deterministic steps of processes 1–5 (tool_1 clustering/projection, tool_2 data processing)."""
from __future__ import annotations

import json
import random
import re
from typing import Callable

import numpy as np
from PIL import Image

from . import llm
from .detector import classify
from .models import proposal_generator, vlm
from .state import CROPS, IMAGES, Crop, NewClass, store

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


# ---------------------------------------------------------------- process 1
def process_images(progress: Callable[[str, float], None]) -> dict:
    """source_images_1 -> [model_1 extract] -> object_crops_1 -> [model_2 assign] -> recognition_labels_1
    -> [tool_2 select] -> unknown_images_1 -> [model_2 translate] -> unknown_embeddings_1.

    Proposals and features of already processed images are reused; labels are always
    recomputed with the current detector so tuned classes leave the unknown pool.
    """
    files = sorted(p.name for p in IMAGES.iterdir() if p.suffix.lower() in IMAGE_EXT)
    todo = [f for f in files if not store.source_images.get(f, {}).get("proposed")]
    if todo:
        gen, enc = proposal_generator(), vlm()
    for n, f in enumerate(todo):
        progress(f"model_1 extract: {f}", n / max(1, len(todo)))
        img = Image.open(IMAGES / f).convert("RGB")
        props = gen.propose(img)
        crops_px = []
        new = []
        with store.lock:
            for box, score in props:
                cid = len(store.crops) + len(new)
                x1, y1, x2, y2 = box
                pad = 0.05 * max(x2 - x1, y2 - y1)
                c = img.crop((max(0, x1 - pad), max(0, y1 - pad), min(img.width, x2 + pad), min(img.height, y2 + pad)))
                crops_px.append(c)
                th = c.copy()
                th.thumbnail((192, 192))
                th.save(CROPS / f"{cid}.jpg", quality=88)
                new.append(Crop(id=cid, image=f, box=box, objectness=score))
            emb = enc.encode_images(crops_px) if crops_px else np.zeros((0, store.emb.shape[1]), np.float32)
            store.crops.extend(new)
            store.emb = np.concatenate([store.emb, emb.astype(np.float32)]) if len(emb) else store.emb
            store.source_images[f] = {"w": img.width, "h": img.height, "proposed": True}
        if n % 20 == 19:
            store.save()
    progress("model_2 assign: classifying crops", 0.97)
    relabel()
    store.projection = {}
    store.save()
    return {"images": len(store.source_images), "crops": len(store.crops), "unknown": len(store.unknown_ids())}


def relabel():
    with store.lock:
        labels, scores, base = classify(store.emb, store.settings, store.detector, vlm())
        for c, l, s, b in zip(store.crops, labels, scores, base):
            c.label, c.label_score, c.base_label = l, float(s), b


# ---------------------------------------------------------------- process 2
def cluster_and_project(k: int = 8, seed: int = 0) -> dict:
    """[tool_1 assign] K-means cluster_memberships_1, [tool_1 translate] t-SNE cluster_overview_1."""
    from sklearn.cluster import KMeans
    from sklearn.manifold import TSNE

    ids = store.unknown_ids()
    if len(ids) < 3:
        raise ValueError("Not enough unknown crops to cluster; process images first.")
    X = store.emb[ids]
    k = max(2, min(k, len(ids) - 1))
    clusters = KMeans(n_clusters=k, n_init=10, random_state=seed).fit_predict(X)
    perplexity = float(min(30, max(5, (len(ids) - 1) / 3)))
    xy = TSNE(n_components=2, metric="cosine", perplexity=perplexity, init="pca", random_state=seed).fit_transform(X)
    xy = (xy - xy.min(0)) / np.maximum(xy.max(0) - xy.min(0), 1e-9)  # normalise to [0,1]
    store.projection = {
        "k": k,
        "points": [{"id": i, "x": float(p[0]), "y": float(p[1]), "cluster": int(c)} for i, p, c in zip(ids, xy, clusters)],
    }
    store.save()
    return store.projection


def _inside(x: float, y: float, poly: list[list[float]]) -> bool:
    inside, j = False, len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def select_in_lasso(polygon: list[list[float]]) -> list[int]:
    """[tool_2 select] lasso_region_1 -> selected_cluster_images_1."""
    if len(polygon) < 3:
        return []
    return [p["id"] for p in store.projection.get("points", []) if _inside(p["x"], p["y"], polygon)]


# ---------------------------------------------------------------- process 3
def sample_unknown(n: int = 48, seed: int | None = None) -> list[int]:
    """[tool_2 select] sampled_images_1."""
    ids = store.unknown_ids()
    rng = random.Random(seed)
    return sorted(rng.sample(ids, min(n, len(ids))))


def match_related(seed_id: int, k: int = 100) -> list[dict]:
    """[tool_2 match] related_images_1: cosine top-k among unknown crops."""
    ids = np.array(store.unknown_ids())
    if len(ids) == 0:
        return []
    sims = store.emb[ids] @ store.emb[seed_id]
    order = np.argsort(-sims)[:k]
    return [{"id": int(ids[i]), "score": float(sims[i])} for i in order]


# ---------------------------------------------------------------- class naming
def validate_class_name(name: str) -> str:
    name = re.sub(r"\s+", " ", name.strip().lower())
    if not name:
        raise ValueError("Class name is empty.")
    if len(name) > 40 or not re.fullmatch(r"[a-z0-9][a-z0-9 \-']*", name):
        raise ValueError("Use up to 40 letters, digits, spaces, hyphens or apostrophes.")
    if name in store.settings.known_classes or name in store.classes or name == "unknown":
        raise ValueError(f"'{name}' is already a class.")
    return name


# ---------------------------------------------------------------- process 4
PHRASE_TEMPLATE = """You help annotate a new object class for an open-vocabulary object detector.
Write exactly ten short phrases that describe distinctive VISUAL features of a "{name}" as it appears in photographs:
shape, parts, colours, textures, materials, typical pose or surroundings.
Rules: each phrase has 2 to 8 words; no full sentences; do not repeat the class name; no non-visual facts (sounds, behaviour, history, uses).

Example — class "zebra":
["black and white stripes", "horse-like body shape", "short upright mane", "four slender legs with hooves", "tufted tail end", "dark muzzle", "rounded upright ears", "standing on dry grassland", "striped legs", "often seen in herds"]

Example — class "fire hydrant":
["short cylindrical metal post", "bright red or yellow paint", "rounded domed cap", "side outlet nozzles", "bolted base flange", "standing on a sidewalk", "pentagonal operating nut", "chipped glossy paint", "knee-high height", "chained outlet caps"]

Return only a JSON array of ten strings.
Class: "{name}"
"""


def compose_phrase_prompt(name: str) -> str:
    """[tool_2 compose] class_name_1 -> phrase_prompt_1."""
    return PHRASE_TEMPLATE.format(name=name)


def decompose_phrases(raw: str, name: str) -> list[str]:
    """[tool_2 decompose] raw_phrases_1 -> feature_phrases_1 (validated, at most ten)."""
    items: list[str] = []
    m = re.search(r"\[.*\]", raw, re.S)
    if m:
        try:
            items = [str(x) for x in json.loads(m.group(0))]
        except json.JSONDecodeError:
            items = []
    if not items:
        items = [re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line) for line in raw.splitlines()]
    out, seen = [], set()
    for it in items:
        p = re.sub(r"\s+", " ", it.strip().strip("\"'").rstrip(".")).strip()
        if not p or len(p) > 80 or not (1 <= len(p.split()) <= 10):
            continue
        key = p.lower()
        if key in seen or key == name:
            continue
        seen.add(key)
        out.append(p)
    if len(out) < 3:
        raise ValueError("The language model reply did not contain usable feature phrases.")
    return out[:10]


def generate_phrases(name: str):
    """Process 4 model steps: compose -> [model_3 generate]~ -> decompose. Runs in a thread."""
    cls = store.classes[name]
    cls.phrase_status, cls.phrase_error = "generating", ""
    try:
        cls.phrase_prompt = compose_phrase_prompt(name)
        raw = llm.complete(cls.phrase_prompt)
        phrases = decompose_phrases(raw, name)
        with store.lock:
            if cls.feature_phrases:
                cls.phrase_rounds.append(cls.feature_phrases)
            cls.raw_phrases, cls.feature_phrases = raw, phrases
            # keep checks on phrases that survive a regeneration
            cls.selected_phrases = [p for p in cls.selected_phrases if p in phrases]
            cls.phrase_status = "ready"
    except Exception as e:  # noqa: BLE001
        cls.phrase_status, cls.phrase_error = "error", str(e)
    store.save()


# ---------------------------------------------------------------- process 5
def compute_similarity(cls: NewClass):
    """[model_2 evaluate] similarity_scores_1 for every unknown crop."""
    ids = store.unknown_ids()
    scores = vlm().class_similarity(cls.name, store.emb[ids]) if ids else np.zeros(0)
    cls.similarity_ids = ids
    cls.similarity_scores = [round(float(s), 5) for s in scores]
    if len(scores):
        # default: Simple = clearly matching crops (top 15 % and cosine >= 0.26),
        # Hard = the 0.03-wide band just below it
        top = float(scores.max())
        s_lo = min(max(float(np.quantile(scores, 0.85)), 0.26), top)
        cls.filter_ranges = {
            "simple": [round(s_lo, 4), round(top, 4)],
            "hard": [round(s_lo - 0.03, 4), round(s_lo, 4)],
        }


def select_by_ranges(cls: NewClass, ranges: dict) -> dict:
    """[tool_2 select] filter_ranges_1 -> simple_candidates_1 + hard_candidates_1."""
    s_lo, s_hi = ranges["simple"]
    h_lo, h_hi = ranges["hard"]
    simple, hard = [], []
    for i, s in sorted(zip(cls.similarity_ids, cls.similarity_scores), key=lambda t: -t[1]):
        if s_lo <= s <= s_hi:
            simple.append({"id": i, "score": s})
        elif h_lo <= s <= h_hi:
            hard.append({"id": i, "score": s})
    cls.filter_ranges = {"simple": [s_lo, s_hi], "hard": [h_lo, h_hi]}
    return {"simple": simple, "hard": hard}
