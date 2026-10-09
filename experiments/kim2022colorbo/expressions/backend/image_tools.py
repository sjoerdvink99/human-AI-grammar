"""tool_2 (image processing) and the rendering half of tool_3 (projection images).

All work happens on a SIZE x SIZE square working image.
"""
from __future__ import annotations

import base64
import io
import math

import numpy as np
from PIL import Image
from scipy import ndimage

from color_embedding import hex_to_rgb, rgb_to_hex

SIZE = 512
MIN_PIECE_AREA = 40


# ---------- encoding helpers ----------

def decode_data_url(data_url: str) -> Image.Image:
    b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
    return Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")


def to_data_url(arr: np.ndarray) -> str:
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


# ---------- [tool_2 modify]: capture -> processed_image ----------

def preprocess_capture(capture: Image.Image, source: str) -> dict:
    """Square-crop, resize, white-balance and find the drawn lines."""
    w, h = capture.size
    side = min(w, h)
    left, top = (w - side) // 2, (h - side) // 2
    img = capture.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
    rgb = np.asarray(img).astype(float)

    if source == "camera":
        # flatten uneven lighting: divide by a smooth estimate of the paper brightness
        bg = np.stack([ndimage.maximum_filter(rgb[..., c], size=41) for c in range(3)], -1)
        bg = ndimage.gaussian_filter(bg, sigma=(12, 12, 0))
        rgb = np.clip(rgb / np.maximum(bg, 1) * 255, 0, 255)
        rgb = ndimage.median_filter(rgb, size=(3, 3, 1))

    # white balance on the brightest pixels (the paper)
    gray = rgb.mean(-1)
    bright = gray >= np.percentile(gray, 90)
    paper = rgb[bright].mean(0)
    rgb = np.clip(rgb * (245.0 / np.maximum(paper, 1)), 0, 255)

    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1)
    gray = rgb.mean(-1)
    line_mask = (gray < 110) & (sat < 0.4)
    line_mask = ndimage.binary_closing(line_mask, iterations=1)
    line_mask = ndimage.binary_dilation(line_mask, iterations=1)
    return {"rgb": rgb, "line_mask": line_mask}


def processed_preview(processed: dict) -> np.ndarray:
    out = processed["rgb"].copy()
    out[processed["line_mask"]] = (20, 20, 20)
    return out


# ---------- [tool_2 extract]: processed_image -> pieces* + used_colors* ----------

def extract_pieces_and_colors(processed: dict) -> dict:
    rgb, line_mask = processed["rgb"], processed["line_mask"]
    labels, n = ndimage.label(~line_mask)
    border = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])).tolist())
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(np.ones_like(labels), labels, idx)

    keep = [i for i, a in zip(idx, areas) if a >= MIN_PIECE_AREA and i not in border]
    remap = np.zeros(n + 1, dtype=np.int32)
    for new_id, old in enumerate(keep, start=1):
        remap[old] = new_id
    labels = remap[labels]
    if not keep:
        return {"labels": labels, "pieces": [], "used_colors": [], "center": [SIZE / 2, SIZE / 2], "R": SIZE / 2}

    ids = np.arange(1, len(keep) + 1)
    cy, cx = np.array(ndimage.center_of_mass(np.ones_like(labels), labels, ids)).T
    areas = ndimage.sum(np.ones_like(labels), labels, ids)
    total = areas.sum()
    center = [float((cx * areas).sum() / total), float((cy * areas).sum() / total)]
    # radius of a piece = mean distance of its pixels from the centre (rings have centroid ~ centre)
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    dist = np.hypot(xx - center[0], yy - center[1])
    mean_r = np.array(ndimage.mean(dist, labels, ids))

    pieces = []
    for k, pid in enumerate(ids):
        mask = labels == pid
        # erode so anti-aliased line edges do not bias the colour
        inner = ndimage.binary_erosion(mask, iterations=2)
        px = rgb[inner] if inner.sum() > 10 else rgb[mask]
        col = np.median(px, axis=0)
        colored = bool(np.linalg.norm(col - np.array([245, 245, 245])) > 45)
        dx, dy = cx[k] - center[0], cy[k] - center[1]
        pieces.append({
            "id": int(pid),
            "area": int(areas[k]),
            "centroid": [round(float(cx[k]), 1), round(float(cy[k]), 1)],
            "radius": round(float(mean_r[k]), 1),
            "angle": round(math.degrees(math.atan2(dy, dx)) % 360, 1),
            "color": rgb_to_hex(col) if colored else None,
            "colored": colored,
        })
    R = max(p["radius"] for p in pieces) or SIZE / 2

    # used_colors: cluster the colours of coloured pieces
    used: list[dict] = []
    for p in pieces:
        if not p["colored"]:
            continue
        c = np.array(hex_to_rgb(p["color"]), dtype=float)
        for u in used:
            if np.linalg.norm(np.array(u["rgb"]) - c) < 40:
                u["members"].append(c)
                u["pieces"].append(p["id"])
                u["rgb"] = np.mean(u["members"], axis=0).tolist()
                break
        else:
            used.append({"rgb": c.tolist(), "members": [c], "pieces": [p["id"]]})
    for p in pieces:  # snap piece colours to their cluster
        for ui, u in enumerate(used):
            if p["id"] in u["pieces"]:
                p["color_cluster"] = ui
    used_colors = [{"hex": rgb_to_hex(u["rgb"]), "pieces": len(u["pieces"])} for u in used]
    return {"labels": labels, "pieces": pieces, "used_colors": used_colors, "center": center, "R": float(R)}


# ---------- [tool_2 compose]: pieces* -> segments* ----------

def compose_segments(pieces: list[dict], R: float) -> list[dict]:
    """Group pieces that are rotational copies of each other: same ring, similar area, same colour state."""
    tol = 0.035 * R + 3
    segments: list[dict] = []
    for p in sorted(pieces, key=lambda p: (p["radius"], -p["area"])):
        key = p.get("color_cluster", -1)
        for s in segments:
            if (abs(s["radius"] - p["radius"]) < tol
                    and 0.6 < p["area"] / s["mean_area"] < 1.67
                    and s["color_cluster"] == key):
                s["piece_ids"].append(p["id"])
                n = len(s["piece_ids"])
                s["mean_area"] += (p["area"] - s["mean_area"]) / n
                s["radius"] += (p["radius"] - s["radius"]) / n
                break
        else:
            segments.append({
                "piece_ids": [p["id"]], "radius": p["radius"], "mean_area": float(p["area"]),
                "color_cluster": key, "color": p["color"],
            })
    segments.sort(key=lambda s: s["radius"])
    out = []
    for i, s in enumerate(segments):
        out.append({
            "id": i,
            "piece_ids": s["piece_ids"],
            "radius": round(s["radius"], 1),
            "ring": round(s["radius"] / (R or 1), 3),
            "count": len(s["piece_ids"]),
            "area": int(s["mean_area"] * len(s["piece_ids"])),
            "color": s["color"],
            "colored": s["color"] is not None,
        })
    return out


# ---------- visualisations of pieces / segments ----------

def _hue_colors(n: int, seed: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    hues = (np.arange(n) * 0.618034 + rng.random()) % 1.0
    import colorsys
    return np.array([[c * 255 for c in colorsys.hsv_to_rgb(h, 0.55, 0.95)] for h in hues])


def render_label_groups(labels: np.ndarray, line_mask: np.ndarray, groups: list[list[int]]) -> np.ndarray:
    out = np.full((SIZE, SIZE, 3), 255.0)
    cols = _hue_colors(len(groups))
    lut = np.zeros((labels.max() + 1, 3))
    has = np.zeros(labels.max() + 1, bool)
    for g, ids in enumerate(groups):
        lut[ids] = cols[g]
        has[ids] = True
    m = has[labels]
    out[m] = lut[labels][m]
    out[line_mask] = (30, 30, 30)
    return out


# ---------- [tool_2 modify]: segments* + ai_palettes* -> completed_mandalas* ----------

def segment_mask(labels: np.ndarray, seg: dict) -> np.ndarray:
    return np.isin(labels, seg["piece_ids"])


def fill_segments(processed: dict, labels: np.ndarray, segments: list[dict], palette: dict[int, str]) -> dict:
    """Paint every uncoloured segment with its palette colour. Returns full image and fill-only overlay."""
    full = processed_preview(processed)
    overlay = np.zeros((SIZE, SIZE, 3))
    for seg in segments:
        hexc = palette.get(seg["id"])
        if not hexc:
            continue
        m = segment_mask(labels, seg)
        full[m] = hex_to_rgb(hexc)
        overlay[m] = hex_to_rgb(hexc)
    return {"full": full, "overlay": overlay}


# ---------- [tool_2 decompose]: completed mandala -> layers* ----------

def decompose_layers(labels: np.ndarray, segments: list[dict], palette: dict[int, str]) -> list[dict]:
    layers = []
    for seg in segments:
        hexc = palette.get(seg["id"])
        if not hexc:
            continue
        img = np.zeros((SIZE, SIZE, 3))
        img[segment_mask(labels, seg)] = hex_to_rgb(hexc)
        layers.append({"segment_id": seg["id"], "color": hexc, "ring": seg["ring"], "image": img})
    return layers


def piece_at(labels: np.ndarray, x: float, y: float, search: int = 6) -> int:
    xi, yi = int(round(x)), int(round(y))
    for r in range(search + 1):
        win = labels[max(0, yi - r): yi + r + 1, max(0, xi - r): xi + r + 1]
        vals = win[win > 0]
        if vals.size:
            return int(np.bincount(vals).argmax())
    return 0


# ---------- tool_3 execute: projection images ----------

def render_projection_grid(images: list[np.ndarray]) -> np.ndarray:
    """projected_view_1: all completed mandalas side by side on black (black = no light)."""
    if not images:
        return np.zeros((SIZE, SIZE, 3))
    cols = 2 if len(images) > 1 else 1
    rows = math.ceil(len(images) / cols)
    tile = SIZE // cols
    out = np.zeros((tile * rows, tile * cols, 3))
    for i, im in enumerate(images):
        small = np.asarray(Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).resize((tile, tile), Image.LANCZOS))
        r, c = divmod(i, cols)
        out[r * tile:(r + 1) * tile, c * tile:(c + 1) * tile] = small
    return out
