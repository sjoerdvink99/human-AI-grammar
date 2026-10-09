"""Generate a small demo dataset of drawn scenes.

Known classes (in the default vocabulary): house, tree, car, sun, cloud.
Novel classes (to be discovered): fish, umbrella, mushroom, star, kite.
"""
from __future__ import annotations

import math
import random
import uuid

from PIL import Image, ImageDraw

from . import store

W, H = 720, 480
PALETTE = [(220, 50, 50), (240, 140, 30), (240, 200, 40), (60, 160, 70), (50, 110, 210), (140, 70, 180), (230, 90, 160)]


def _rot(points, cx, cy, ang):
    c, s = math.cos(ang), math.sin(ang)
    return [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in points]


def house(d, cx, cy, r, rng):
    wall = rng.choice([(230, 210, 170), (200, 120, 90), (240, 240, 230)])
    d.rectangle([cx - r, cy - r * 0.2, cx + r, cy + r], fill=wall, outline="black", width=2)
    d.polygon([(cx - r * 1.15, cy - r * 0.2), (cx, cy - r), (cx + r * 1.15, cy - r * 0.2)], fill=(150, 40, 40), outline="black")
    d.rectangle([cx - r * 0.2, cy + r * 0.35, cx + r * 0.2, cy + r], fill=(110, 70, 30))
    d.rectangle([cx + r * 0.4, cy + r * 0.05, cx + r * 0.8, cy + r * 0.4], fill=(170, 210, 240), outline="black")


def tree(d, cx, cy, r, rng):
    d.rectangle([cx - r * 0.15, cy + r * 0.1, cx + r * 0.15, cy + r], fill=(110, 70, 30))
    g = rng.choice([(40, 140, 50), (70, 170, 60), (30, 110, 40)])
    d.ellipse([cx - r * 0.75, cy - r, cx + r * 0.75, cy + r * 0.35], fill=g, outline="black")


def car(d, cx, cy, r, rng):
    col = rng.choice(PALETTE)
    d.rectangle([cx - r, cy - r * 0.1, cx + r, cy + r * 0.4], fill=col, outline="black", width=2)
    d.polygon([(cx - r * 0.55, cy - r * 0.1), (cx - r * 0.3, cy - r * 0.5), (cx + r * 0.4, cy - r * 0.5), (cx + r * 0.6, cy - r * 0.1)], fill=col, outline="black")
    for wx in (cx - r * 0.55, cx + r * 0.55):
        d.ellipse([wx - r * 0.25, cy + r * 0.2, wx + r * 0.25, cy + r * 0.7], fill=(30, 30, 30))


def sun(d, cx, cy, r, rng):
    for k in range(12):
        a = k * math.pi / 6
        d.line([(cx + math.cos(a) * r * 0.6, cy + math.sin(a) * r * 0.6), (cx + math.cos(a) * r, cy + math.sin(a) * r)], fill=(240, 180, 20), width=4)
    d.ellipse([cx - r * 0.55, cy - r * 0.55, cx + r * 0.55, cy + r * 0.55], fill=(250, 210, 40), outline=(220, 150, 0))


def cloud(d, cx, cy, r, rng):
    for ox, oy, rr in ((-0.5, 0.1, 0.4), (0, -0.15, 0.5), (0.5, 0.1, 0.4), (0, 0.2, 0.4)):
        d.ellipse([cx + ox * r - rr * r, cy + oy * r - rr * r, cx + ox * r + rr * r, cy + oy * r + rr * r], fill=(250, 250, 255), outline=(170, 170, 190))


def fish(d, cx, cy, r, rng, hard=False):
    col = (130, 130, 130) if hard else rng.choice(PALETTE)
    ang = rng.uniform(-0.9, 0.9) if hard else rng.uniform(-0.2, 0.2)
    flip = rng.random() < 0.5
    s = -1 if flip else 1
    body = [(cx + s * r * 0.8 * math.cos(t), cy + r * 0.45 * math.sin(t)) for t in [i * math.pi / 16 for i in range(32)]]
    tail = [(cx - s * r * 0.7, cy), (cx - s * r * 1.15, cy - r * 0.45), (cx - s * r * 1.15, cy + r * 0.45)]
    d.polygon(_rot(tail, cx, cy, ang), fill=col, outline="black")
    d.polygon(_rot(body, cx, cy, ang), fill=col, outline="black")
    ex, ey = _rot([(cx + s * r * 0.45, cy - r * 0.1)], cx, cy, ang)[0]
    d.ellipse([ex - 5, ey - 5, ex + 5, ey + 5], fill="white", outline="black")
    d.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], fill="black")


def umbrella(d, cx, cy, r, rng, hard=False):
    col = rng.choice(PALETTE)
    if hard:  # closed umbrella: thin and pointy
        d.polygon([(cx, cy - r), (cx - r * 0.18, cy + r * 0.4), (cx + r * 0.18, cy + r * 0.4)], fill=col, outline="black")
        d.line([(cx, cy + r * 0.4), (cx, cy + r * 0.8)], fill=(60, 40, 20), width=4)
        d.arc([cx, cy + r * 0.65, cx + r * 0.3, cy + r * 0.95], 0, 180, fill=(60, 40, 20), width=4)
        return
    d.pieslice([cx - r, cy - r * 0.8, cx + r, cy + r * 0.6], 180, 360, fill=col, outline="black")
    d.line([(cx, cy - r * 0.1), (cx, cy + r * 0.8)], fill=(60, 40, 20), width=4)
    d.arc([cx - r * 0.3, cy + r * 0.6, cx, cy + r * 0.95], 0, 180, fill=(60, 40, 20), width=4)


def mushroom(d, cx, cy, r, rng, hard=False):
    cap = (150, 110, 70) if hard else rng.choice([(210, 40, 40), (200, 60, 50), (230, 120, 40)])
    d.rectangle([cx - r * 0.22, cy, cx + r * 0.22, cy + r * 0.8], fill=(240, 230, 210), outline="black")
    d.pieslice([cx - r * 0.85, cy - r * 0.7, cx + r * 0.85, cy + r * 0.35], 180, 360, fill=cap, outline="black")
    if not hard:
        for _ in range(4):
            sx, sy = cx + rng.uniform(-0.5, 0.5) * r, cy - rng.uniform(0.15, 0.45) * r
            d.ellipse([sx - 5, sy - 5, sx + 5, sy + 5], fill="white")


def star(d, cx, cy, r, rng, hard=False):
    col = (150, 200, 240) if hard else rng.choice([(250, 210, 40), (240, 170, 30), (250, 230, 90)])
    n = 6 if hard else 5
    ang0 = rng.uniform(0, math.pi)
    pts = []
    for k in range(n * 2):
        rr = r if k % 2 == 0 else r * 0.42
        a = ang0 + k * math.pi / n
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=col, outline="black")


def kite(d, cx, cy, r, rng, hard=False):
    col = rng.choice(PALETTE)
    ang = rng.uniform(-0.5, 0.5)
    pts = _rot([(cx, cy - r), (cx + r * 0.55, cy - r * 0.2), (cx, cy + r * 0.7), (cx - r * 0.55, cy - r * 0.2)], cx, cy, ang)
    d.polygon(pts, fill=col, outline="black")
    d.line([pts[0], pts[2]], fill="black", width=1)
    d.line([pts[1], pts[3]], fill="black", width=1)
    tx, ty = pts[2]
    for k in range(5):
        nx, ny = tx + (6 if k % 2 else -6), ty + 14
        d.line([(tx, ty), (nx, ny)], fill=(80, 80, 80), width=2)
        tx, ty = nx, ny


KNOWN = {"house": house, "tree": tree, "car": car, "sun": sun, "cloud": cloud}
NOVEL = {"fish": fish, "umbrella": umbrella, "mushroom": mushroom, "star": star, "kite": kite}


def generate(n_scenes: int = 14, seed: int = 7) -> list[dict]:
    store.ensure_dirs()
    rng = random.Random(seed)
    cells = [(c, r) for c in range(4) for r in range(2)]
    out = []
    for s in range(n_scenes):
        bg = rng.choice([(235, 245, 255), (245, 245, 235), (230, 240, 230), (250, 240, 240)])
        im = Image.new("RGB", (W, H), bg)
        d = ImageDraw.Draw(im)
        chosen = rng.sample(cells, rng.randint(4, 5))
        for i, (c, r) in enumerate(chosen):
            cx = (c + 0.5) * W / 4 + rng.uniform(-15, 15)
            cy = (r + 0.5) * H / 2 + rng.uniform(-15, 15)
            rad = rng.uniform(50, 68)
            if i < 2:
                name = rng.choice(list(KNOWN))
                KNOWN[name](d, cx, cy, rad, rng)
            else:
                name = rng.choice(list(NOVEL))
                NOVEL[name](d, cx, cy, rad, rng, hard=rng.random() < 0.25)
        sid = "s" + uuid.uuid4().hex[:8]
        rel = f"sources/{sid}.png"
        im.save(store.DATA / rel)
        out.append({"id": sid, "file": rel, "w": W, "h": H})
    return out
