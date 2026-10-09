"""Generate a synthetic demo dataset of simple shape scenes.

Classes (by construction):
  house  - a triangle directly above a square
  target - a circle inside a square
  tower  - a circle above another circle
Each scene also gets 0-2 random distractor shapes.
Writes demo/images/*.png (unlabeled pool) and demo/holdout/*.png + demo/holdout/labels.csv
"""
import os, random, sys
from PIL import Image, ImageDraw

random.seed(int(sys.argv[1]) if len(sys.argv) > 1 else 7)
ROOT = os.path.join(os.path.dirname(__file__), "..", "demo")
COLORS = {"red": (220, 50, 50), "blue": (50, 90, 220), "green": (40, 160, 70), "orange": (240, 150, 30), "purple": (140, 60, 180)}
W = H = 320

def shape(d, kind, cx, cy, r, color):
    c = COLORS[color]
    if kind == "circle": d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c, outline=(0, 0, 0), width=2)
    elif kind == "square": d.rectangle([cx - r, cy - r, cx + r, cy + r], fill=c, outline=(0, 0, 0), width=2)
    elif kind == "triangle": d.polygon([(cx, cy - r), (cx - r, cy + r), (cx + r, cy + r)], fill=c, outline=(0, 0, 0))
    elif kind == "star":
        import math
        pts = []
        for i in range(10):
            a = -math.pi / 2 + i * math.pi / 5
            rr = r if i % 2 == 0 else r * 0.45
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        d.polygon(pts, fill=c, outline=(0, 0, 0))

def rc(): return random.choice(list(COLORS))

def scene(label):
    img = Image.new("RGB", (W, H), (245, 245, 240))
    d = ImageDraw.Draw(img)
    # main composition on one side, distractors on the other
    left = random.random() < 0.5
    mx = random.randint(70, 110) if left else random.randint(210, 250)
    if label == "house":
        shape(d, "square", mx, 220, 40, rc()); shape(d, "triangle", mx, 140, 40, rc())
    elif label == "target":
        shape(d, "square", mx, 160, 60, rc()); shape(d, "circle", mx, 160, 25, rc())
    elif label == "tower":
        shape(d, "circle", mx, 225, 35, rc()); shape(d, "circle", mx, 150, 30, rc())
    ox = 245 if left else 75
    for i in range(random.randint(0, 2)):
        k = random.choice(["circle", "square", "triangle", "star"])
        shape(d, k, ox + random.randint(-20, 20), 70 + i * 140, 25, rc())
    return img

def build(folder, n, with_labels):
    os.makedirs(folder, exist_ok=True)
    rows = []
    for i in range(n):
        label = ["house", "target", "tower"][i % 3]
        name = f"{os.path.basename(folder)}_{i:03d}.png"
        scene(label).save(os.path.join(folder, name))
        rows.append((name, label))
    if with_labels:
        with open(os.path.join(folder, "labels.csv"), "w") as f:
            f.write("filename,label\n")
            for r in rows: f.write(f"{r[0]},{r[1]}\n")
    else:
        # keep a hidden answer key for testing only (not used by the app)
        with open(os.path.join(ROOT, "pool_answer_key.csv"), "w") as f:
            f.write("filename,label\n")
            for r in rows: f.write(f"{r[0]},{r[1]}\n")

build(os.path.join(ROOT, "images"), 36, False)
build(os.path.join(ROOT, "holdout"), 15, True)
print("demo written to", os.path.abspath(ROOT))
