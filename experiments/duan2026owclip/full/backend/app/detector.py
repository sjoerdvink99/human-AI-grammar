"""The object detector being adapted: model_1 proposals classified by model_2 features.

Known (base) classes are recognised zero-shot with CLIP text prompts. Classes added by
incremental tuning carry a learned text prompt and a learned visual prompt
(tuned_text_prompts_1, tuned_visual_prompts_1); base parameters are never changed.
"""
from __future__ import annotations

import numpy as np

from .state import Settings

_text_cache: dict[tuple, np.ndarray] = {}


def known_text_embeddings(vlm, classes: list[str]) -> np.ndarray:
    key = tuple(classes)
    if key not in _text_cache:
        _text_cache[key] = vlm.encode_texts([f"a photo of a {c}." for c in classes])
    return _text_cache[key]


def new_class_scores(emb: np.ndarray, p: dict) -> np.ndarray:
    """Sigmoid confidence of one tuned class for each feature row."""
    t = p["text_prompt"] / np.linalg.norm(p["text_prompt"])
    v = p["visual_prompt"] / np.linalg.norm(p["visual_prompt"])
    logit = p["scale"] * (0.5 * (emb @ t) + 0.5 * (emb @ v)) + p["bias"]
    return 1.0 / (1.0 + np.exp(-logit))


def base_classify(emb: np.ndarray, settings: Settings, vlm) -> tuple[list[str], np.ndarray]:
    """model_2 assign with the base (zero-shot) classifier."""
    if len(emb) == 0:
        return [], np.zeros(0)
    T = known_text_embeddings(vlm, settings.known_classes)
    cos = emb @ T.T
    logits = 100.0 * cos
    probs = np.exp(logits - logits.max(1, keepdims=True))
    probs /= probs.sum(1, keepdims=True)
    best = probs.argmax(1)
    labels, scores = [], np.zeros(len(emb))
    for i, b in enumerate(best):
        ok = cos[i, b] >= settings.min_cosine and probs[i, b] >= settings.min_prob
        labels.append(settings.known_classes[b] if ok else "unknown")
        scores[i] = probs[i, b]
    return labels, scores


def classify(emb: np.ndarray, settings: Settings, detector: dict, vlm) -> tuple[list[str], np.ndarray, list[str]]:
    """Full detector: base classes plus every tuned class; returns labels, scores, base labels."""
    base_labels, base_scores = base_classify(emb, settings, vlm)
    labels, scores = list(base_labels), base_scores.copy()
    for name, p in detector.items():
        s = new_class_scores(emb, p)
        for i in np.where(s >= 0.5)[0]:
            current = scores[i] if labels[i] != "unknown" else 0.0
            if s[i] > current:
                labels[i], scores[i] = name, float(s[i])
    return labels, scores, base_labels
