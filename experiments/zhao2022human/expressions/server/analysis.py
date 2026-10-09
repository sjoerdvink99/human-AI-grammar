"""Deterministic tools: tool_2 (translate/select), tool_4 (evaluate/select), tool_1 extract (P5)."""
import numpy as np


def pca_layout(embeddings):
    """[tool_2 translate] embeddings_1 -> layout_1: 2-D PCA, scaled to [0, 1]."""
    X = np.asarray(embeddings, dtype=float)
    X = X - X.mean(axis=0)
    _, _, vt = np.linalg.svd(X, full_matrices=False)
    Y = X @ vt[:2].T
    Y = (Y - Y.min(axis=0)) / np.maximum(Y.max(axis=0) - Y.min(axis=0), 1e-9)
    return Y.round(4).tolist()


def model_metrics(pred, gt, classes):
    """[tool_4 evaluate] predicted + ground truth -> model_metrics_1 (table)."""
    pred, gt = np.asarray(pred), np.asarray(gt)
    rows = []
    for c in classes:
        tp = int(((pred == c) & (gt == c)).sum())
        fp = int(((pred == c) & (gt != c)).sum())
        fn = int(((pred != c) & (gt == c)).sum())
        p = tp / (tp + fp) if tp + fp else 0.0
        r = tp / (tp + fn) if tp + fn else 0.0
        f = 2 * p * r / (p + r) if p + r else 0.0
        rows.append({"class": c, "precision": round(p, 3), "recall": round(r, 3), "f1": round(f, 3), "support": int((gt == c).sum())})
    return {"accuracy": round(float((pred == gt).mean()), 3) if len(gt) else 0.0, "rows": rows}


def filter_patches(patches, layout, preds, patch_filter):
    """[tool_2 select] patch_view_1 + patch_filter_1 -> filtered_patches_1."""
    gt_set = set(patch_filter.get("gt") or [])
    pred_set = set(patch_filter.get("pred") or [])
    correctness = patch_filter.get("correctness", "all")
    region = patch_filter.get("region")  # [x0, y0, x1, y1] in layout coordinates
    out = []
    for p, (x, y) in zip(patches, layout):
        gt, pr = p["gt"], preds[p["image"]]
        if gt_set and gt not in gt_set:
            continue
        if pred_set and pr not in pred_set:
            continue
        if correctness == "correct" and gt != pr:
            continue
        if correctness == "wrong" and gt == pr:
            continue
        if region and not (region[0] <= x <= region[2] and region[1] <= y <= region[3]):
            continue
        out.append(p["id"])
    return out


def concept_patches(patch_ids, scores, threshold):
    """[tool_4 select] concept_scores_1 -> concept_patches_1."""
    return [pid for pid, s in zip(patch_ids, scores) if s >= threshold]


def concept_images(concept_pids, patch_index):
    """[tool_1 extract] concept_patches_1 -> concept_images_1 (with the concept boxes per image)."""
    imgs = {}
    for pid in concept_pids:
        p = patch_index[pid]
        imgs.setdefault(p["image"], []).append(p["box"])
    return imgs


def confusion(gt, pred, classes):
    """[tool_4 evaluate] rows = ground truth, columns = prediction."""
    idx = {c: i for i, c in enumerate(classes)}
    m = np.zeros((len(classes), len(classes)), dtype=int)
    for g, p in zip(gt, pred):
        m[idx[g], idx[p]] += 1
    return m.tolist()


def tcav_scores(concept_image_ids, all_images, preds, classes):
    """[tool_4 evaluate] TCAV-style concept score per class.

    The classifier is a black box (no gradients), so the directional-derivative TCAV is replaced
    by the share of images *predicted* as class c that contain the concept (score) versus the
    share of images whose *ground truth* is c that contain it (baseline). score > baseline means the
    model associates the concept with c more than the data does.
    """
    has = set(concept_image_ids)
    out = []
    for c in classes:
        pc = [i["id"] for i in all_images if preds[i["id"]] == c]
        gc = [i["id"] for i in all_images if i["gt"] == c]
        out.append({
            "class": c,
            "score": round(sum(i in has for i in pc) / len(pc), 3) if pc else 0.0,
            "baseline": round(sum(i in has for i in gc) / len(gc), 3) if gc else 0.0,
        })
    return out


def difference(a, b):
    """[tool_4 evaluate] difference_matrix_1 = other_confusion_matrix_1 - confusion_matrix_1."""
    return (np.asarray(b) - np.asarray(a)).tolist()
