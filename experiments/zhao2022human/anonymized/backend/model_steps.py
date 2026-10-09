"""Model steps. Each function is one [model op] from the design, with one prompt,
typed inputs and validated outputs. All go through provider.call_model.

model_1 = the classifier under audit (assign labels, extract patch features)
model_2 = the concept model (train a concept vector, evaluate it on patches)
model_3 = a second classifier configured by the user (assign labels)
"""
from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor

from .provider import ModelError, call_model

# Feature space of model_1 (r5 / r17): attribute ratings in [0, 1].
ATTRIBUTES = [
    "curved_edge", "straight_edge", "sharp_corner", "red", "blue", "green", "yellow",
    "stripes", "dots", "solid_fill", "background_grid", "background_noise",
    "gray_occluder_bar", "mostly_empty_background", "low_contrast",
]
WORKERS = 4


def _chunks(seq, n):
    return [seq[i:i + n] for i in range(0, len(seq), n)]


def _parallel(fn, batches):
    with ThreadPoolExecutor(WORKERS) as ex:
        return list(ex.map(fn, batches))


# ---------------------------------------------------------------- model_1 assign (P1)
MODEL1_SYSTEM = ("You are an image classifier under audit. Classify quickly and honestly "
                 "from what is visible; do not guess from file names.")


def _classify_batch(items, classes, model=None, system=MODEL1_SYSTEM, guidance=""):
    ids = [it["id"] for it in items]
    prompt = (
        f"Classify each image into exactly one class from {json.dumps(classes)}.\n"
        + (f"Additional guidance: {guidance}\n" if guidance else "")
        + "Images are given as opaque ids mapped to file paths:\n"
        + "\n".join(f"- {it['id']}: {it['path']}" for it in items)
        + '\n\nReply with only JSON: {"predictions": [{"id": "<id>", "label": "<class>", '
          '"confidence": <0-1>}]} covering every id.'
    )
    for attempt in range(2):
        out = call_model(prompt, model=model, files=[it["path"] for it in items],
                         system=system, use_cache=attempt == 0)
        preds = {p.get("id"): p for p in out.get("predictions", []) if isinstance(p, dict)}
        if all(i in preds and preds[i].get("label") in classes for i in ids):
            return {i: {"label": preds[i]["label"],
                        "confidence": float(preds[i].get("confidence", 0.5))} for i in ids}
    raise ModelError(f"classifier returned invalid labels for batch {ids}")


def assign_labels(images, classes, progress=None, batch=6):
    """[model_1 assign]: r1 images -> r3 predicted labels (constrained to `classes`)."""
    batches = _chunks(images, batch)
    result = {}
    def run(b):
        r = _classify_batch(b, classes)
        if progress:
            progress(len(b))
        return r
    for r in _parallel(run, batches):
        result.update(r)
    return result


# ---------------------------------------------------------------- model_1 extract (P1, P4)
def _features_batch(items):
    ids = [it["id"] for it in items]
    prompt = (
        "You are the feature extractor of an image classifier. For each image patch, rate "
        f"how strongly each attribute is present, from 0 to 1. Attributes: {json.dumps(ATTRIBUTES)}.\n"
        "Patches (id: path):\n" + "\n".join(f"- {it['id']}: {it['path']}" for it in items)
        + '\n\nReply with only JSON: {"features": {"<id>": [<one number per attribute, in order>]}}'
    )
    for attempt in range(2):
        out = call_model(prompt, files=[it["path"] for it in items], use_cache=attempt == 0)
        feats = out.get("features", {})
        ok = all(isinstance(feats.get(i), list) and len(feats[i]) == len(ATTRIBUTES) for i in ids)
        if ok:
            return {i: [min(1.0, max(0.0, float(v))) for v in feats[i]] for i in ids}
    raise ModelError(f"feature extraction returned malformed vectors for {ids}")


def extract_features(patches, progress=None, batch=8):
    """[model_1 extract]: patches -> numeric feature vectors (len(ATTRIBUTES))."""
    result = {}
    def run(b):
        r = _features_batch(b)
        if progress:
            progress(len(b))
        return r
    for r in _parallel(run, _chunks(patches, batch)):
        result.update(r)
    return result


# ---------------------------------------------------------------- model_2 train (P4)
def train_concept(concept_name, examples, previous=None):
    """[model_2 train]: labelled feature vectors (r17 + r15) -> concept vector r18.

    examples: list of {"features": [...], "label": "positive"|"negative"}
    """
    pos = [e["features"] for e in examples if e["label"] == "positive"]
    neg = [e["features"] for e in examples if e["label"] == "negative"]
    if not pos:
        raise ModelError("need at least one positive example")
    fmt = lambda vs: "\n".join(json.dumps([round(v, 2) for v in x]) for x in vs) or "(none)"
    prompt = (
        f"You are a concept model. Learn a linear concept detector for the concept "
        f'"{concept_name}" over these feature dimensions: {json.dumps(ATTRIBUTES)}.\n'
        f"Positive examples (feature vectors):\n{fmt(pos)}\n"
        f"Negative examples:\n{fmt(neg)}\n"
        + (f"Previous round weights: {json.dumps(previous)}\n" if previous else "")
        + "Choose weights (-3..3, one per dimension) and a bias so that sigmoid(w·x + b) is "
          "high for positives and low for negatives.\n"
          'Reply with only JSON: {"weights": [...], "bias": <number>, "summary": "<one sentence describing the concept>"}'
    )
    for attempt in range(2):
        out = call_model(prompt, use_cache=attempt == 0)
        w = out.get("weights")
        if isinstance(w, list) and len(w) == len(ATTRIBUTES):
            return {"weights": [max(-3.0, min(3.0, float(v))) for v in w],
                    "bias": float(out.get("bias", 0.0)),
                    "summary": str(out.get("summary", ""))}
    raise ModelError("concept model returned malformed weights")


# ---------------------------------------------------------------- model_2 evaluate (P4)
def _score_batch(args):
    concept_name, vector, items = args
    ids = [it["id"] for it in items]
    prompt = (
        f'You are a concept model for the concept "{concept_name}" ({vector["summary"]}).\n'
        f"Feature dimensions: {json.dumps(ATTRIBUTES)}\n"
        f"Your learned weights: {json.dumps([round(w, 2) for w in vector['weights']])}, bias {round(vector['bias'], 2)}.\n"
        "Score how strongly each patch shows the concept (0-1), using your weights.\n"
        "Patches:\n" + "\n".join(f"{it['id']}: {json.dumps([round(v, 2) for v in it['features']])}" for it in items)
        + '\n\nReply with only JSON: {"scores": {"<id>": <0-1>}} covering every id.'
    )
    for attempt in range(2):
        out = call_model(prompt, use_cache=attempt == 0)
        sc = out.get("scores", {})
        if all(isinstance(sc.get(i), (int, float)) for i in ids):
            return {i: min(1.0, max(0.0, float(sc[i]))) for i in ids}
    raise ModelError("concept model returned incomplete scores")


def evaluate_concept(concept_name, vector, patches, batch=40):
    """[model_2 evaluate]: r18 + r5 -> r19 concept score per patch."""
    batches = [(concept_name, vector, b) for b in _chunks(patches, batch)]
    result = {}
    for r in _parallel(_score_batch, batches):
        result.update(r)
    return result


# ---------------------------------------------------------------- model_3 assign (P6)
def assign_labels_model3(images, classes, config):
    """[model_3 assign]: r25 images + r30 config -> r31 labels from a second classifier."""
    model = config.get("model") or "sonnet"
    guidance = config.get("guidance", "")
    system = ("You are a second, independent image classifier used to cross-check another model. "
              "Look carefully at the full shape outline, even when parts are hidden.")
    result = {}
    def run(b):
        return _classify_batch(b, classes, model=model, system=system, guidance=guidance)
    for r in _parallel(run, _chunks(images, 6)):
        result.update(r)
    return result
