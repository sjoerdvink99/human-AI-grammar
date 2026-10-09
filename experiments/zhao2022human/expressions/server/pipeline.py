"""Process 1 (and the model calls reused by processes 4 and 6).

images_1 + ground_truth_labels_1
  -> [model_1 assign]     classify_images      -> predicted_labels_1
  -> [tool_1 decompose]   make_patches         -> patches_1
  -> [model_1 extract]    embed_images         -> embeddings_1
  -> [tool_2 translate]   analysis.pca_layout  -> layout_1
  -> [tool_2 compose]     web/app.js renderPatchView -> patch_view_1
"""
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw, ImageFont

from provider import call_model, ModelError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET = os.environ.get("DATASET_DIR", os.path.join(ROOT, "data", "dataset"))
WORK = os.path.join(ROOT, "data", "work")
GRID = 3            # tool_1 decompose: GRID x GRID patches per image
IMG_SIZE = 192      # images are resized to this square size
WORKERS = int(os.environ.get("MODEL_WORKERS", "4"))

# The 16 named dimensions of embeddings_1. model_1 scores every patch on each (0-9 -> 0..1).
ATTRIBUTES = [
    "red", "orange", "yellow", "green", "blue", "purple", "brown", "white or light grey",
    "diagonal or straight stripes", "dots or spots", "checkerboard squares", "brick or grid lines",
    "curved outline", "straight outline edge", "pointed corner or spike", "coverage by a coloured foreground shape",
]

os.makedirs(WORK, exist_ok=True)
for sub in ("images", "patches", "aug", "sheets"):
    os.makedirs(os.path.join(WORK, sub), exist_ok=True)


def _font(size):
    for path in ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def load_dataset():
    """images_1 + ground_truth_labels_1 from DATASET/<class>/<file>."""
    classes = sorted(d for d in os.listdir(DATASET) if os.path.isdir(os.path.join(DATASET, d)))
    images = []
    for cls in classes:
        for name in sorted(os.listdir(os.path.join(DATASET, cls))):
            if not name.lower().endswith((".png", ".jpg", ".jpeg")):
                continue
            iid = f"{cls}__{os.path.splitext(name)[0]}"
            out = os.path.join(WORK, "images", iid + ".png")
            if not os.path.exists(out):
                Image.open(os.path.join(DATASET, cls, name)).convert("RGB").resize((IMG_SIZE, IMG_SIZE)).save(out)
            images.append({"id": iid, "file": out, "gt": cls})
    return classes, images


def _contact_sheet(files, tile, cols, key):
    """Tile images with a visible index under each, so one model call can cover many items."""
    lab = max(18, tile // 6)
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (tile + 6), rows * (tile + lab + 6)), "white")
    d = ImageDraw.Draw(sheet)
    font = _font(lab - 4)
    for i, f in enumerate(files):
        x, y = (i % cols) * (tile + 6) + 3, (i // cols) * (tile + lab + 6) + 3
        sheet.paste(Image.open(f).convert("RGB").resize((tile, tile), Image.NEAREST), (x, y))
        d.text((x + 2, y + tile + 1), f"#{i}", fill="black", font=font)
    path = os.path.join(WORK, "sheets", key + ".png")
    sheet.save(path)
    return path


def _chunks(seq, n):
    return [seq[i:i + n] for i in range(0, len(seq), n)]


def classify_images(files, classes, role="model_1", model=None):
    """[model_1 assign] / [model_3 assign]: one class from `classes` per image (categorical, validated)."""
    def run(chunk):
        key = role + "_" + (model or "") + "_" + hashlib.md5("".join(chunk).encode()).hexdigest()[:12]
        sheet = _contact_sheet(chunk, 160, 4, key)
        prompt = (
            "You are an image classifier being audited. The attached sheet shows "
            f"{len(chunk)} numbered tiles (#0..#{len(chunk) - 1}); each tile is one image. "
            f"Classify each tile into exactly one of these classes: {json.dumps(classes)}. "
            "Judge only by what is visible in the tile. "
            'Return {"labels": {"0": "<class>", "1": "<class>", ...}} with one entry per tile.'
        )
        for attempt in range(2):
            out = call_model(role, prompt, [sheet], model=model)
            labels = out.get("labels", {}) if isinstance(out, dict) else {}
            got = [labels.get(str(i)) for i in range(len(chunk))]
            if all(g in classes for g in got):
                return got
            prompt += f"\nYour previous answer was invalid: every value must be one of {json.dumps(classes)}."
        raise ModelError(f"{role} returned labels outside the class set: {got}")

    with ThreadPoolExecutor(WORKERS) as ex:
        results = list(ex.map(run, _chunks(list(files), 12)))
    return [lab for chunk in results for lab in chunk]


def make_patches(images):
    """[tool_1 decompose]: GRID x GRID crops of each image."""
    patches = []
    step = IMG_SIZE // GRID
    for img in images:
        im = Image.open(img["file"])
        for r in range(GRID):
            for c in range(GRID):
                pid = f"{img['id']}__{r}{c}"
                box = [c * step, r * step, (c + 1) * step, (r + 1) * step]
                out = os.path.join(WORK, "patches", pid + ".png")
                if not os.path.exists(out):
                    im.crop(box).save(out)
                patches.append({"id": pid, "image": img["id"], "box": box, "file": out})
    return patches


_CACHE_FILE = os.path.join(WORK, "embedding_cache.json")
_cache = json.load(open(_CACHE_FILE)) if os.path.exists(_CACHE_FILE) else {}


def _digest(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def embed_images(files, progress=None):
    """[model_1 extract]: one 16-dim attribute vector (0..1) per image patch, cached by content."""
    digests = [_digest(f) for f in files]
    todo = sorted({d: f for d, f in zip(digests, files) if d not in _cache}.items())
    attr_list = "\n".join(f"{k}: {a}" for k, a in enumerate(ATTRIBUTES))

    def run(chunk):
        sheet = _contact_sheet([f for _, f in chunk], 112, 6, "emb_" + chunk[0][0][:12])
        prompt = (
            "You are the feature extractor of an image classifier. The attached sheet shows "
            f"{len(chunk)} numbered image patches (#0..#{len(chunk) - 1}). For every patch, rate how strongly "
            f"each of these {len(ATTRIBUTES)} visual attributes is present, on an integer scale 0 (absent) to 9 (dominant):\n"
            f"{attr_list}\n"
            'Return {"vectors": {"0": [16 integers], "1": [...], ...}} with one entry per patch, attributes in the order listed.'
        )
        for attempt in range(2):
            out = call_model("model_1", prompt, [sheet])
            vecs = out.get("vectors", {}) if isinstance(out, dict) else {}
            got = [vecs.get(str(i)) for i in range(len(chunk))]
            if all(isinstance(v, list) and len(v) == len(ATTRIBUTES) and all(isinstance(x, (int, float)) for x in v) for v in got):
                return [(d, [min(9, max(0, float(x))) / 9 for x in v]) for (d, _), v in zip(chunk, got)]
            prompt += f"\nYour previous answer was invalid: give exactly {len(chunk)} vectors of {len(ATTRIBUTES)} numbers."
        raise ModelError("model_1 returned malformed embeddings")

    chunks = _chunks(todo, 36)
    done = 0
    with ThreadPoolExecutor(WORKERS) as ex:
        for res in ex.map(run, chunks):
            _cache.update(dict(res))
            done += 1
            json.dump(_cache, open(_CACHE_FILE, "w"))
            if progress:
                progress(f"model_1 extract: {done}/{len(chunks)} patch sheets embedded")
    return [_cache[d] for d in digests]
