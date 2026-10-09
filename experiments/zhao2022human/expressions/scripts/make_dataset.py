"""Generate the synthetic demo dataset: data/dataset/<class>/<n>.png.

Four shape classes (circle, square, triangle, star). Each image varies in colour, fill texture
(solid / stripes / dots / checker), background (plain / grass / sky / brick) and size, and a few
images are deliberately ambiguous (rounded squares, tiny or partly cropped shapes) so the
classifier makes some mistakes worth diagnosing.
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw

SIZE = 192
CLASSES = ["circle", "square", "triangle", "star"]
COLORS = {"red": (215, 50, 45), "blue": (45, 90, 210), "yellow": (240, 200, 40), "purple": (140, 60, 170), "orange": (240, 130, 30)}


def background(draw, kind, rng):
    if kind == "plain":
        draw.rectangle((0, 0, SIZE, SIZE), fill=(235, 235, 230))
    elif kind == "sky":
        for y in range(SIZE):
            c = int(150 + 80 * y / SIZE)
            draw.line((0, y, SIZE, y), fill=(c - 60, c - 20, 255))
        for _ in range(3):
            x, y = rng.randint(0, SIZE), rng.randint(0, SIZE // 2)
            draw.ellipse((x - 25, y - 10, x + 25, y + 10), fill=(250, 250, 250))
    elif kind == "grass":
        draw.rectangle((0, 0, SIZE, SIZE), fill=(80, 160, 70))
        for _ in range(140):
            x, y = rng.randint(0, SIZE), rng.randint(0, SIZE)
            draw.line((x, y, x + rng.randint(-3, 3), y - 8), fill=(40, 110, 40), width=2)
    elif kind == "brick":
        draw.rectangle((0, 0, SIZE, SIZE), fill=(170, 90, 70))
        for row, y in enumerate(range(0, SIZE, 16)):
            draw.line((0, y, SIZE, y), fill=(220, 210, 200), width=2)
            off = 0 if row % 2 else 16
            for x in range(off, SIZE, 32):
                draw.line((x, y, x, y + 16), fill=(220, 210, 200), width=2)


def shape_mask(cls, cx, cy, r, rng):
    mask = Image.new("L", (SIZE, SIZE), 0)
    d = ImageDraw.Draw(mask)
    if cls == "circle":
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    elif cls == "square":
        radius = rng.choice([0, 0, 0, int(r * 0.6)])  # sometimes rounded -> circle-like
        d.rounded_rectangle((cx - r, cy - r, cx + r, cy + r), radius=radius, fill=255)
    elif cls == "triangle":
        d.polygon([(cx, cy - r), (cx + r, cy + r * 0.8), (cx - r, cy + r * 0.8)], fill=255)
    elif cls == "star":
        pts = []
        spikes = rng.choice([5, 5, 6])
        inner = rng.choice([0.45, 0.45, 0.75])  # sometimes fat -> polygon-like
        for i in range(spikes * 2):
            a = math.pi * i / spikes - math.pi / 2
            rr = r if i % 2 == 0 else r * inner
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        d.polygon(pts, fill=255)
    return mask


def texture(kind, color):
    tex = Image.new("RGB", (SIZE, SIZE), color)
    d = ImageDraw.Draw(tex)
    dark = tuple(max(0, c - 110) for c in color)
    light = tuple(min(255, c + 90) for c in color)
    if kind == "stripes":
        for x in range(-SIZE, SIZE * 2, 14):
            d.line((x, 0, x + SIZE, SIZE), fill=dark, width=5)
    elif kind == "dots":
        for y in range(4, SIZE, 14):
            for x in range(4, SIZE, 14):
                d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=light)
    elif kind == "checker":
        for y in range(0, SIZE, 16):
            for x in range(0, SIZE, 16):
                if (x // 16 + y // 16) % 2:
                    d.rectangle((x, y, x + 15, y + 15), fill=dark)
    return tex


def make(cls, i, rng):
    img = Image.new("RGB", (SIZE, SIZE))
    background(ImageDraw.Draw(img), rng.choice(["plain", "sky", "grass", "brick"]), rng)
    kind = i % 4  # 0,1: clean · 2: larger distractor of another class · 3: shape mostly cropped off the edge
    color = COLORS[rng.choice(list(COLORS))]
    tex = texture(rng.choice(["solid", "stripes", "dots", "checker"]), color)
    if kind == 3:
        r = rng.randint(60, 80)
        cx = rng.choice([-r // 3, SIZE + r // 3])
        cy = rng.randint(r, SIZE - r)
    else:
        r = rng.randint(28, 40) if kind == 2 else rng.randint(45, 70)
        cx, cy = rng.randint(r, SIZE // 2), rng.randint(r, SIZE - r)
    img.paste(tex, (0, 0), shape_mask(cls, cx, cy, r, rng))
    if kind == 2:
        other = rng.choice([c for c in CLASSES if c != cls])
        dcol = COLORS[rng.choice(list(COLORS))]
        dr = rng.randint(40, 52)
        img.paste(texture(rng.choice(["solid", "stripes", "dots", "checker"]), dcol), (0, 0),
                  shape_mask(other, SIZE - dr - 4, rng.randint(dr, SIZE - dr), dr, rng))
    return img


def main(out="data/dataset", per_class=8, seed=7):
    rng = random.Random(seed)
    for cls in CLASSES:
        os.makedirs(os.path.join(out, cls), exist_ok=True)
        for i in range(per_class):
            make(cls, i, rng).save(os.path.join(out, cls, f"{cls}_{i:02d}.png"))
    print(f"wrote {per_class * len(CLASSES)} images to {out}")


if __name__ == "__main__":
    main(per_class=int(sys.argv[1]) if len(sys.argv) > 1 else 8)
