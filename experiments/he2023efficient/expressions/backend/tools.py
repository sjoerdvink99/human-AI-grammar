"""Deterministic tool steps of the design.

- tool_1 translate : classifier + dataset + settings -> attention_maps (visual)*
- tool_2 select    : attention_maps + scores -> candidate_views (visual)*
- tool_2 extract   : candidate_views + negative_points -> negative_regions (spatial)*
- tool_2 evaluate  : classifier + annotations -> loss (numeric)
"""
from __future__ import annotations

import base64
import io
from collections import deque

import numpy as np
import torch
from PIL import Image

from .classifier import CELL, GRID, AttnNet, predict
from .data import CLASS_NAMES, Dataset
from .models import attention_loss

SCALE = 4  # 32px -> 128px on screen


# ------------------------------------------------------------------ rendering
def _colormap(v: np.ndarray) -> np.ndarray:
    """v in [0,1] -> RGB using a compact 'inferno'-like ramp."""
    stops = np.array(
        [[0, 0, 4], [87, 16, 110], [188, 55, 84], [249, 142, 9], [252, 255, 164]], dtype=np.float32
    ) / 255
    x = np.clip(v, 0, 1) * (len(stops) - 1)
    i = np.minimum(x.astype(int), len(stops) - 2)
    f = (x - i)[..., None]
    return stops[i] * (1 - f) + stops[i + 1] * f


def _png(arr: np.ndarray, rgba: bool = False) -> str:
    img = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), "RGBA" if rgba else "RGB")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def render_image(img: np.ndarray, size: int = 32 * SCALE) -> str:
    rgb = img.transpose(1, 2, 0)
    pil = Image.fromarray((rgb * 255).astype(np.uint8)).resize((size, size), Image.NEAREST)
    return _png(np.asarray(pil) / 255.0)


def _norm(attn: np.ndarray) -> np.ndarray:
    """Scale to [0,1]; diffuse maps (max near uniform) stay faint instead of saturating."""
    return np.clip(attn / max(attn.max(), 8.0 / attn.size), 0, 1)


def render_attention(attn: np.ndarray, size: int = 32 * SCALE, alpha: float = 0.6) -> str:
    """Transparent RGBA heat-map overlay for an 8x8 attention map."""
    norm = _norm(attn)
    up = np.asarray(
        Image.fromarray((norm * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR)
    ) / 255.0
    rgba = np.concatenate([_colormap(up), (alpha * up**0.7)[..., None]], axis=-1)
    return _png(rgba, rgba=True)


def render_blend(img: np.ndarray, attn: np.ndarray, size: int = 32 * SCALE) -> str:
    base = np.asarray(
        Image.fromarray((img.transpose(1, 2, 0) * 255).astype(np.uint8)).resize((size, size), Image.NEAREST)
    ) / 255.0
    norm = _norm(attn)
    up = np.asarray(Image.fromarray((norm * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR)) / 255.0
    a = 0.65 * up[..., None] ** 0.7
    return _png(base * (1 - a) + _colormap(up) * a)


# ---------------------------------------------------------- tool_1 translate
def tool_1_translate(net: AttnNet, ds: Dataset, settings: dict, seed: int = 0) -> dict:
    """Compute the classifier's attention for a sample of the dataset and render it."""
    idx = ds.indices(settings["split"])
    if settings["target_class"] != "all":
        idx = idx[ds.labels[idx] == CLASS_NAMES.index(settings["target_class"])]
    rng = np.random.default_rng(seed)
    if len(idx) > settings["sample_size"]:
        idx = np.sort(rng.choice(idx, settings["sample_size"], replace=False))
    pred, conf, attn = predict(net, ds.images[idx])
    maps = [
        {
            "id": int(i),
            "label": CLASS_NAMES[int(ds.labels[i])],
            "pred": CLASS_NAMES[int(p)],
            "confidence": float(c),
            "blend": render_blend(ds.images[i], a, size=64),
        }
        for i, p, c, a in zip(idx, pred, conf, attn)
    ]
    return {"indices": idx, "attention": attn, "maps": maps}


# ------------------------------------------------------------- tool_2 select
def tool_2_select(
    ds: Dataset, indices: np.ndarray, attention: np.ndarray, scores: list[dict], settings: dict
) -> list[dict]:
    """Pick candidate views to show the human.

    - "representative": per mixture component, the maps it explains best (highest log-likelihood
      among maps assigned to it), so every attention pattern is reviewed.
    - "atypical": the lowest-likelihood maps overall (outlying attention).
    """
    n = settings["views_per_component"]
    comp = np.array([s["component"] for s in scores])
    ll = np.array([s["log_likelihood"] for s in scores])
    chosen: list[int] = []
    if settings["selection"] == "atypical":
        k = n * settings["n_components"]
        chosen = list(np.argsort(ll)[:k])
    else:
        for c in sorted(set(comp.tolist())):
            members = np.nonzero(comp == c)[0]
            chosen += list(members[np.argsort(-ll[members])][:n])
    views = []
    for j in chosen:
        i = int(indices[j])
        views.append(
            {
                "id": i,
                "component": int(comp[j]),
                "log_likelihood": float(ll[j]),
                "label": CLASS_NAMES[int(ds.labels[i])],
                "image": render_image(ds.images[i]),
                "overlay": render_attention(attention[j]),
                "attention": attention[j].tolist(),
            }
        )
    return views


# ------------------------------------------------------------ tool_2 extract
def _cell(pt: dict) -> tuple[int, int]:
    return (min(GRID - 1, max(0, int(pt["y"] // CELL))), min(GRID - 1, max(0, int(pt["x"] // CELL))))


def _dilate(mask: np.ndarray, r: int) -> np.ndarray:
    if r <= 0:
        return mask
    out = mask.copy()
    for y, x in zip(*np.nonzero(mask)):
        out[max(0, y - r) : y + r + 1, max(0, x - r) : x + r + 1] = True
    return out


def grow_region(attn: np.ndarray, seed: tuple[int, int], threshold: float, dilation: int) -> np.ndarray:
    """Flood-fill (4-connected) from the clicked cell over cells whose attention is at least
    ``threshold`` x the map's maximum *and* at least twice uniform attention (so a click on a
    diffuse map does not flood the whole image); then dilate by ``dilation`` cells.
    If the clicked cell itself is below that level, the region is just the clicked cell."""
    mask = np.zeros((GRID, GRID), dtype=bool)
    mask[seed] = True
    thr = max(threshold * attn.max(), 2.0 / attn.size)
    if attn[seed] >= thr:
        q = deque([seed])
        while q:
            y, x = q.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < GRID and 0 <= nx < GRID and not mask[ny, nx] and attn[ny, nx] >= thr:
                    mask[ny, nx] = True
                    q.append((ny, nx))
    return _dilate(mask, dilation)


def positive_mask(points: list[dict], radius: int) -> np.ndarray:
    mask = np.zeros((GRID, GRID), dtype=bool)
    for p in points:
        mask[_cell(p)] = True
    return _dilate(mask, radius)


def tool_2_extract(views: list[dict], annotations: dict, settings: dict) -> list[dict]:
    """Turn negative points into negative regions; keep positive points as given.

    annotations: {view_id: {"positive": [{x,y}], "negative": [{x,y}]}} in image pixels (0..32).
    Returns one record per annotated view.
    """
    out = []
    by_id = {v["id"]: v for v in views}
    for vid, ann in annotations.items():
        vid = int(vid)
        if vid not in by_id or not (ann.get("positive") or ann.get("negative")):
            continue
        attn = np.array(by_id[vid]["attention"])
        neg = np.zeros((GRID, GRID), dtype=bool)
        for p in ann.get("negative", []):
            neg |= grow_region(attn, _cell(p), settings["region_threshold"], settings["region_dilation"])
        pos = positive_mask(ann.get("positive", []), settings["positive_radius"])
        neg &= ~positive_mask(ann.get("positive", []), 0)  # a cell the human marked positive is never negative
        out.append(
            {
                "id": vid,
                "positive_points": ann.get("positive", []),
                "positive_mask": pos.tolist(),
                "negative_region": neg.tolist(),
            }
        )
    return out


# ----------------------------------------------------------- tool_2 evaluate
@torch.no_grad()
def tool_2_evaluate(net: AttnNet, ds: Dataset, regions: list[dict], settings: dict) -> dict:
    """Attention loss of the current classifier on the annotated views -> loss_1."""
    if not regions:
        return {"total": 0.0, "negative_mass": 0.0, "positive_mass": 0.0, "n_views": 0, "per_view": []}
    idx = np.array([r["id"] for r in regions])
    nm = torch.tensor(np.array([r["negative_region"] for r in regions], dtype=np.float32))
    pm = torch.tensor(np.array([r["positive_mask"] for r in regions], dtype=np.float32))
    net.eval()
    _, attn = net(torch.from_numpy(ds.images[idx]))
    total, negm, posm = attention_loss(attn, nm, pm, settings["lambda_neg"], settings["beta_pos"])
    per_neg = (attn * nm).sum((1, 2))
    per_pos = (attn * pm).sum((1, 2))
    return {
        "total": float(total),
        "negative_mass": float(negm),
        "positive_mass": float(posm),
        "n_views": len(regions),
        "per_view": [
            {"id": int(i), "negative_mass": float(n), "positive_mass": float(p)}
            for i, n, p in zip(idx, per_neg, per_pos)
        ],
    }
