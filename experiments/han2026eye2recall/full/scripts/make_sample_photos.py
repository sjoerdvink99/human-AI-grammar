"""Draw sepia placeholder 'historical photographs' so the app runs out of the box.

Replace them with real (public-domain or family) photographs: put JPG/PNG files in photos/
and list them, in viewing order, in photos/manifest.json.
"""
import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "photos"
W, H = 1200, 800


def sepia(img: Image.Image) -> Image.Image:
    g = np.asarray(img.convert("L"), float) / 255
    rng = np.random.default_rng(1)
    g = np.clip(g + rng.normal(0, 0.035, g.shape), 0, 1)
    yy, xx = np.mgrid[0:H, 0:W]
    vign = 1 - 0.45 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
    g = g * np.clip(vign, 0.3, 1)
    rgb = np.dstack([g * 240 + 15, g * 200 + 12, g * 150 + 8]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(rgb).filter(ImageFilter.GaussianBlur(0.8))


def person(d, x, y, s, shade=40, dress=False):
    d.ellipse([x - 9 * s, y - 60 * s, x + 9 * s, y - 42 * s], fill=shade + 60)
    if dress:
        d.polygon([(x - 8 * s, y - 42 * s), (x + 8 * s, y - 42 * s), (x + 18 * s, y), (x - 18 * s, y)], fill=shade)
    else:
        d.rectangle([x - 11 * s, y - 42 * s, x + 11 * s, y - 15 * s], fill=shade)
        d.rectangle([x - 9 * s, y - 15 * s, x - 2 * s, y], fill=shade - 10)
        d.rectangle([x + 2 * s, y - 15 * s, x + 9 * s, y], fill=shade - 10)


def street():
    img = Image.new("L", (W, H), 200)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 520, W, H], fill=150)  # road
    for i, x in enumerate(range(0, W, 200)):
        h = 260 + (i % 3) * 60
        d.rectangle([x + 5, 520 - h, x + 195, 520], fill=120 + (i % 2) * 30)
        for wy in range(520 - h + 30, 480, 70):
            for wx in (x + 30, x + 110):
                d.rectangle([wx, wy, wx + 45, wy + 40], fill=60)
        d.rectangle([x + 75, 440, x + 125, 520], fill=50)  # door
    d.rectangle([380, 440, 560, 470], fill=230)  # shop sign
    d.text((400, 448), "BAKERY", fill=40)
    # tram
    d.rounded_rectangle([700, 420, 1050, 560], 18, fill=80)
    for wx in range(720, 1040, 55):
        d.rectangle([wx, 440, wx + 40, 490], fill=190)
    d.line([0, 380, W, 380], fill=60, width=2)
    for x, s, dr in [(250, 1.6, False), (300, 1.5, True), (600, 1.7, False), (1120, 1.4, True)]:
        person(d, x, 640, s, dress=dr)
    # bicycle
    d.ellipse([140, 640, 200, 700], outline=40, width=4)
    d.ellipse([220, 640, 280, 700], outline=40, width=4)
    d.line([170, 670, 210, 630, 250, 670], fill=40, width=4)
    return img


def beach():
    img = Image.new("L", (W, H), 215)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 330, W, 470], fill=140)  # sea
    for y in range(345, 470, 18):
        d.line([0, y, W, y + 4], fill=170, width=2)
    d.rectangle([0, 470, W, H], fill=225)  # sand
    for i, x in enumerate([120, 330, 900]):  # beach chairs (strandstoelen)
        d.rectangle([x, 380, x + 110, 560], fill=90 + i * 20)
        d.pieslice([x - 5, 340, x + 115, 440], 180, 360, fill=70 + i * 20)
        d.rectangle([x + 15, 430, x + 95, 540], fill=180)
    for x, s, dr in [(520, 1.7, True), (580, 1.2, False), (640, 1.0, True), (760, 1.8, False)]:
        person(d, x, 700, s, dress=dr)
    d.polygon([(1000, 680), (1060, 600), (1120, 680)], fill=110)  # sand castle
    d.rectangle([1050, 570, 1053, 600], fill=40)
    d.polygon([(1053, 570), (1080, 578), (1053, 586)], fill=60)
    return img


def kitchen():
    img = Image.new("L", (W, H), 180)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 560, W, H], fill=110)  # floor
    for x in range(0, W, 80):
        d.line([x, 560, x - 120, H], fill=95, width=2)
    d.rectangle([80, 300, 380, 560], fill=60)  # stove
    d.rectangle([110, 380, 350, 520], fill=40)
    d.ellipse([140, 270, 220, 310], fill=90)  # kettle
    d.rectangle([560, 120, 860, 360], fill=220)  # window
    d.line([710, 120, 710, 360], fill=100, width=8)
    d.line([560, 240, 860, 240], fill=100, width=8)
    d.rectangle([450, 480, 1000, 510], fill=90)  # table
    d.rectangle([470, 510, 490, 680], fill=80)
    d.rectangle([960, 510, 980, 680], fill=80)
    d.ellipse([560, 455, 640, 485], fill=235)  # plate
    d.rectangle([760, 440, 800, 482], fill=200)  # milk bottle
    d.rectangle([1020, 200, 1150, 560], fill=130)  # cupboard
    d.ellipse([1035, 260, 1135, 360], fill=230)  # clock
    d.line([1085, 310, 1085, 275], fill=30, width=4)
    d.line([1085, 310, 1110, 320], fill=30, width=4)
    person(d, 420, 690, 2.3, dress=True)
    person(d, 880, 640, 1.2, shade=55)
    return img


def school():
    img = Image.new("L", (W, H), 205)
    d = ImageDraw.Draw(img)
    d.rectangle([100, 120, 1100, 420], fill=130)  # building
    d.polygon([(80, 120), (600, 30), (1120, 120)], fill=90)
    for x in range(160, 1060, 150):
        d.rectangle([x, 180, x + 90, 280], fill=60)
    d.rectangle([540, 300, 660, 420], fill=50)
    d.rectangle([500, 145, 700, 172], fill=225)
    d.text((540, 152), "SCHOOL 1952", fill=30)
    d.rectangle([0, 420, W, H], fill=170)
    random.seed(3)
    for row, (y, s) in enumerate([(560, 1.3), (650, 1.45), (750, 1.6)]):
        for x in range(170 + row * 25, 1060, 85):
            person(d, x, y, s, shade=35 + random.randint(0, 40), dress=random.random() < 0.5)
    person(d, 1120, 760, 1.9, shade=30)  # teacher
    return img


PHOTOS = [
    ("street", "A shopping street with a tram", "c. 1955", street),
    ("beach", "A day at the beach", "c. 1960", beach),
    ("kitchen", "Family kitchen", "c. 1958", kitchen),
    ("school", "School class photo", "1952", school),
]

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    manifest = []
    for pid, title, year, fn in PHOTOS:
        sepia(fn()).save(OUT / f"{pid}.jpg", quality=90)
        manifest.append({"id": pid, "file": f"{pid}.jpg", "title": title, "year": year})
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2))
    print(f"wrote {len(manifest)} photos to {OUT}")
