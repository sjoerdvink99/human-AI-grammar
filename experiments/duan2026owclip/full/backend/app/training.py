"""tool_3 — incremental training pipeline (process 6) and evaluation (process 7).

Only the new class's text prompt, visual prompt and bias are learned; CLIP, the
proposal generator, base-class prompts and previously tuned classes stay frozen.
"""
from __future__ import annotations

import random
import time
from typing import Callable

import numpy as np
import torch
from PIL import Image

from .detector import classify, new_class_scores
from .models import vlm
from .state import IMAGES, NewClass, store
from .tools import relabel

SCALE = 30.0
VAL_FRACTION = 0.2


def _crop_image(crop_id: int) -> tuple[Image.Image, list[float]]:
    c = store.crops[crop_id]
    return Image.open(IMAGES / c.image).convert("RGB"), c.box


def augment_crops(simple_ids: list[int], hard_ids: list[int], per_image: int = 4, seed: int = 0):
    """[tool_3 expand] training_crops_1 + training_targets_1.

    Each kept Simple crop yields the full box (target 1.0) and `per_image` partial
    crops; a partial crop keeping a fraction `a` of the object area gets target
    min(1, a / 0.8) — near-complete views count as positives, fragments as weak ones.
    Hard crops are kept unchanged with target 1.0.
    """
    rng = random.Random(seed)
    imgs, targets, info = [], [], []
    for cid in simple_ids:
        img, (x1, y1, x2, y2) = _crop_image(cid)
        w, h = x2 - x1, y2 - y1
        imgs.append(img.crop((x1, y1, x2, y2)))
        targets.append(1.0)
        info.append({"source": cid, "completeness": 1.0})
        for _ in range(per_image):
            a = rng.uniform(0.25, 0.95)
            ar = rng.uniform(0.75, 1.33)
            cw = min(w, w * np.sqrt(a) * np.sqrt(ar))
            ch = min(h, (w * h * a) / max(cw, 1))
            ox = x1 + rng.uniform(0, w - cw)
            oy = y1 + rng.uniform(0, h - ch)
            comp = (cw * ch) / max(w * h, 1)
            imgs.append(img.crop((ox, oy, ox + cw, oy + ch)))
            targets.append(float(min(1.0, comp / 0.8)))
            info.append({"source": cid, "completeness": round(float(comp), 3)})
    for cid in hard_ids:
        img, box = _crop_image(cid)
        imgs.append(img.crop(tuple(box)))
        targets.append(1.0)
        info.append({"source": cid, "completeness": 1.0, "hard": True})
    feats = vlm().encode_images(imgs) if imgs else np.zeros((0, 512), np.float32)
    return feats, np.array(targets, np.float32), info


def train_prompts(text_init, visual_init, X, y, steps: int = 300, lr: float = 5e-3):
    """[tool_3 train] learn text prompt, visual prompt and bias with soft-target BCE."""
    t = torch.tensor(text_init, requires_grad=True)
    v = torch.tensor(visual_init, requires_grad=True)
    b = torch.tensor(-SCALE * 0.22, requires_grad=True)
    Xt, yt = torch.tensor(X), torch.tensor(y)
    pos_w = float((yt < 0.5).sum()) / max(1.0, float((yt >= 0.5).sum()))
    weights = torch.where(yt >= 0.5, torch.tensor(pos_w), torch.tensor(1.0))
    opt = torch.optim.Adam([t, v, b], lr=lr)
    losses = []
    for step in range(steps):
        tn = torch.nn.functional.normalize(t, dim=0)
        vn = torch.nn.functional.normalize(v, dim=0)
        logit = SCALE * (0.5 * Xt @ tn + 0.5 * Xt @ vn) + b
        loss = torch.nn.functional.binary_cross_entropy_with_logits(logit, yt, weight=weights)
        opt.zero_grad()
        loss.backward()
        opt.step()
        if step % 10 == 0 or step == steps - 1:
            losses.append(round(float(loss.detach()), 4))
    return t.detach().numpy(), v.detach().numpy(), float(b.detach()), losses


def run_training(name: str, progress: Callable[[str, float], None]) -> dict:
    """Process 6 then process 7 for one named class."""
    cls: NewClass = store.classes[name]
    if not cls.selected_phrases:
        raise ValueError("Select at least one feature phrase first.")
    if not cls.curated_simple and not cls.curated_hard:
        raise ValueError("Keep at least one Simple or Hard image first.")
    enc = vlm()
    rng = random.Random(42)

    # [model_2 translate] phrase_embeddings_1
    progress("model_2 translate: encoding phrases", 0.05)
    phrase_emb = enc.encode_texts([f"a photo of a {name}, {p}." for p in cls.selected_phrases])
    # [tool_3 compose] text_prompt_init_1
    text_init = phrase_emb.mean(0)
    text_init /= np.linalg.norm(text_init)

    # hold out part of the curated crops for evaluation
    def split(ids):
        ids = list(ids)
        rng.shuffle(ids)
        n_val = int(round(len(ids) * VAL_FRACTION)) if len(ids) >= 5 else 0
        return ids[n_val:], ids[:n_val]

    simple_tr, simple_val = split(cls.curated_simple)
    hard_tr, hard_val = split(cls.curated_hard)

    # [tool_3 expand] training_crops_1 + training_targets_1
    progress("tool_3 expand: crop augmentation", 0.15)
    Xp, yp, info = augment_crops(simple_tr, hard_tr)

    # negatives: known-class crops, other tuned classes, low-similarity unknown crops
    curated = set(cls.curated_simple) | set(cls.curated_hard)
    sim = dict(zip(cls.similarity_ids, cls.similarity_scores))
    low = cls.filter_ranges.get("hard", [0, 0])[0]
    neg_pool = [c.id for c in store.crops if c.label != "unknown" and c.label != name]
    neg_pool += [i for i, s in sim.items() if s < low and i not in curated]
    rng.shuffle(neg_pool)
    neg_pool = neg_pool[:1500]
    n_val_neg = int(len(neg_pool) * VAL_FRACTION)
    neg_val, neg_tr = neg_pool[:n_val_neg], neg_pool[n_val_neg:]

    X = np.concatenate([Xp, store.emb[neg_tr]]).astype(np.float32)
    y = np.concatenate([yp, np.zeros(len(neg_tr), np.float32)])
    visual_init = store.emb[simple_tr + hard_tr].mean(0) if (simple_tr or hard_tr) else text_init
    visual_init = visual_init / np.linalg.norm(visual_init)

    progress("tool_3 train: learning text and visual prompts", 0.4)
    t0 = time.time()
    t, v, b, losses = train_prompts(text_init, visual_init, X, y)
    store.detector[name] = {
        "text_prompt": t.astype(np.float32),  # tuned_text_prompts_1
        "visual_prompt": v.astype(np.float32),  # tuned_visual_prompts_1
        "bias": b,
        "scale": SCALE,
        "text_prompt_init": text_init.astype(np.float32),  # text_prompt_init_1
    }
    cls.trained = True
    targets_hist = np.histogram(yp, bins=5, range=(0, 1))[0].tolist() if len(yp) else []
    cls.training_summary = {
        "phrases": len(cls.selected_phrases),
        "training_crops": int(len(yp)),
        "positive_sources": len(simple_tr) + len(hard_tr),
        "negatives": len(neg_tr),
        "target_histogram": targets_hist,
        "loss_curve": losses,
        "seconds": round(time.time() - t0, 2),
        "val_ids": simple_val + hard_val,
        "val_neg_ids": neg_val,
        "init_vs_tuned_cosine": round(float(text_init @ (t / np.linalg.norm(t))), 4),
    }

    progress("tool_3 evaluate: measuring performance", 0.8)
    metrics = evaluate(trained=name)
    progress("done", 1.0)
    return metrics


def _ap(scores: np.ndarray, labels: np.ndarray) -> float:
    if labels.sum() == 0:
        return 0.0
    order = np.argsort(-scores)
    l = labels[order]
    tp = np.cumsum(l)
    prec = tp / np.arange(1, len(l) + 1)
    return float((prec * l).sum() / l.sum())


def evaluate(trained: str | None = None) -> dict:
    """[tool_3 evaluate] performance_metrics_1, overall and per class."""
    before = {c.id: c.label for c in store.crops}
    relabel()  # apply the updated detector to every crop
    per_class = {}
    for name, p in store.detector.items():
        summ = store.classes[name].training_summary
        pos, neg = summ.get("val_ids", []), summ.get("val_neg_ids", [])
        if not pos:  # tiny curations: fall back to training positives (flagged)
            pos = store.classes[name].curated_simple + store.classes[name].curated_hard
        ids = pos + neg
        lab = np.array([1] * len(pos) + [0] * len(neg))
        sc = new_class_scores(store.emb[ids], p) if ids else np.zeros(0)
        pred = np.array([store.crops[i].label == name for i in ids])
        tp = int((pred & (lab == 1)).sum())
        fp = int((pred & (lab == 0)).sum())
        fn = int((~pred & (lab == 1)).sum())
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        per_class[name] = {
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
            "ap": round(_ap(sc, lab), 4),
            "val_pos": len(pos),
            "val_neg": len(neg),
            "held_out": bool(summ.get("val_ids")),
            "detections": sum(1 for c in store.crops if c.label == name),
        }
    known = {}
    for k in store.settings.known_classes:
        base = [c for c in store.crops if c.base_label == k]
        kept = sum(1 for c in base if c.label == k)
        known[k] = {"count": len(base), "retention": round(kept / len(base), 4) if base else None}
    total_known = sum(v["count"] for v in known.values())
    retention = (
        sum((v["retention"] or 0) * v["count"] for v in known.values()) / total_known if total_known else None
    )
    newly_found = sum(1 for c in store.crops if before[c.id] == "unknown" and c.label != "unknown")
    m = {
        "round": len(store.metrics) + 1,
        "trained": trained,
        "time": time.strftime("%Y-%m-%d %H:%M:%S"),
        "per_class": per_class,
        "known": known,
        "overall": {
            "macro_f1": round(float(np.mean([v["f1"] for v in per_class.values()])), 4) if per_class else None,
            "mean_ap": round(float(np.mean([v["ap"] for v in per_class.values()])), 4) if per_class else None,
            "known_retention": round(retention, 4) if retention is not None else None,
            "unknown_remaining": sum(1 for c in store.crops if c.label == "unknown"),
            "newly_recognised": newly_found,
            "crops": len(store.crops),
        },
    }
    store.metrics.append(m)
    store.projection = {}  # unknown pool changed
    store.save()
    return m
