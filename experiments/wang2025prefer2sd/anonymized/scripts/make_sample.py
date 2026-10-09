"""Generate the bundled sample dataset: 36 fictional emblems (PNG + CSV).

Run: python3 scripts/make_sample.py
"""
import csv
import math
import os
import random

from PIL import Image, ImageDraw

random.seed(7)
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "sample")
IMG = os.path.join(OUT, "images")
os.makedirs(IMG, exist_ok=True)

COLORS = {
    "red": (200, 40, 50), "blue": (30, 70, 170), "green": (30, 130, 70),
    "gold": (230, 180, 30), "white": (245, 245, 245), "black": (25, 25, 25),
    "purple": (110, 50, 140), "orange": (230, 120, 30),
}
FIELDS = ["red", "blue", "green", "black", "purple"]
BANDS = [None, "horizontal", "vertical", "diagonal", "cross"]
SYMBOLS = [None, "star", "circle", "triangle", "diamond", "crescent"]
REGIONS = ["North Reach", "Lowmarsh", "Eastern Isles", "Highvale"]
SYLL = ["ar", "bel", "cor", "dun", "el", "fen", "gar", "hol", "ish", "kel", "lor", "mar", "nor", "ost", "ral", "sev", "tor", "ul", "ven", "wyn"]


def star(cx, cy, r):
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return pts


def draw(field, band, band_color, symbol, symbol_color, path):
    im = Image.new("RGB", (160, 160), COLORS[field])
    d = ImageDraw.Draw(im)
    bc = COLORS[band_color] if band_color else None
    if band == "horizontal":
        d.rectangle([0, 60, 160, 100], fill=bc)
    elif band == "vertical":
        d.rectangle([60, 0, 100, 160], fill=bc)
    elif band == "diagonal":
        d.polygon([(0, 0), (30, 0), (160, 130), (160, 160), (130, 160), (0, 30)], fill=bc)
    elif band == "cross":
        d.rectangle([0, 68, 160, 92], fill=bc)
        d.rectangle([68, 0, 92, 160], fill=bc)
    sc = COLORS[symbol_color] if symbol_color else None
    if symbol == "star":
        d.polygon(star(80, 80, 34), fill=sc)
    elif symbol == "circle":
        d.ellipse([50, 50, 110, 110], fill=sc)
    elif symbol == "triangle":
        d.polygon([(80, 44), (116, 112), (44, 112)], fill=sc)
    elif symbol == "diamond":
        d.polygon([(80, 40), (116, 80), (80, 120), (44, 80)], fill=sc)
    elif symbol == "crescent":
        d.ellipse([46, 46, 114, 114], fill=sc)
        d.ellipse([62, 40, 126, 104], fill=COLORS[field])
    im.save(path)


rows = []
for i in range(36):
    field = random.choice(FIELDS)
    band = random.choice(BANDS)
    band_color = random.choice([c for c in ["white", "gold", "black", "orange"] if c != field]) if band else None
    symbol = random.choice(SYMBOLS)
    symbol_color = random.choice([c for c in ["gold", "white", "red", "black"] if c not in (field, band_color)]) if symbol else None
    name = (random.choice(SYLL) + random.choice(SYLL) + random.choice(["ia", "and", "mere", "holt", "ford"])).capitalize()
    eid = f"e{i + 1:02d}"
    img = f"{eid}.png"
    draw(field, band, band_color, symbol, symbol_color, os.path.join(IMG, img))
    edges = []
    root = "emblem"
    edges.append(f"{root} > field:{field}")
    parent = f"field:{field}"
    if band:
        edges.append(f"{parent} > band:{band}:{band_color}")
        parent = f"band:{band}:{band_color}"
    if symbol:
        edges.append(f"{parent} > symbol:{symbol}:{symbol_color}")
    rows.append({
        "id": eid,
        "name": name,
        "region": random.choice(REGIONS),
        "founded": random.randint(1100, 1890),
        "population_k": round(random.uniform(5, 900), 1),
        "image": img,
        "structure": "; ".join(edges),
    })

with open(os.path.join(OUT, "emblems.csv"), "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
print("wrote", len(rows), "rows to", OUT)
