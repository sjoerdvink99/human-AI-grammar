"""Processes 6 and 7: phrase embedding (model_2), prompt composition / expansion / training /
evaluation (tool_3, deterministic NumPy code)."""
from __future__ import annotations

import random
import uuid

import numpy as np
from PIL import Image, ImageEnhance, ImageOps

from . import store
from .llm import ModelError, run_model
from .pipeline import ATTRIBUTES, DIM, _attr_vector, _crop_path

# ---------------------------------------------------------------- process 6: model_2 translate
EMBED_TEXT_PROMPT = """You are model_2, a vision-language encoder that maps text into a fixed visual attribute space.
For each numbered phrase, rate from 0.0 to 1.0 how strongly an object described by the phrase shows each attribute:
{attrs}
Phrases:
{phrases}
Return ONLY JSON: {{"phrases":[{{"index":1,"attributes":{{"round":0.0, ...all {dim} attributes...}}}}]}}"""


def p6_embed_phrases(selected_phrases: list[str]) -> list[list[float]]:
    """[model_2 translate]: selected_phrases -> phrase_embeddings."""
    if not selected_phrases:
        raise ValueError("Select at least one feature phrase (process 4).")
    listing = "\n".join(f"{i}. {p}" for i, p in enumerate(selected_phrases, start=1))
    res = run_model("model_2", EMBED_TEXT_PROMPT.format(attrs=", ".join(ATTRIBUTES), phrases=listing, dim=DIM))
    items = {int(it["index"]): it for it in (res.get("phrases", []) if isinstance(res, dict) else [])
             if isinstance(it, dict) and str(it.get("index", "")).isdigit() and "attributes" in it}
    out = []
    for i in range(1, len(selected_phrases) + 1):
        if i not in items:
            raise ModelError(f"model_2 translate: missing phrase {i}")
        out.append(_attr_vector(items[i]["attributes"]))
    return out


# ---------------------------------------------------------------- tool_3 compose
def compose_text_prompt(phrase_embeddings: list[list[float]]) -> list[float]:
    """[tool_3 compose]: phrase_embeddings -> text_prompt_init (mean vector)."""
    return np.asarray(phrase_embeddings, dtype=float).mean(0).tolist()


# ---------------------------------------------------------------- tool_3 visual features
def pixel_features(im: Image.Image) -> np.ndarray:
    """Deterministic visual feature vector used by the visual prompt (hue/sat/value + edge orientations)."""
    im = im.convert("RGB").resize((64, 64))
    hsv = np.asarray(im.convert("HSV"), dtype=float) / 255.0
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    hue_hist, _ = np.histogram(h, bins=12, range=(0, 1), weights=s * (v > 0.15))
    hue_hist = hue_hist / (hue_hist.sum() + 1e-9)
    g = np.asarray(im.convert("L"), dtype=float) / 255.0
    gy, gx = np.gradient(g)
    mag = np.hypot(gx, gy)
    ang = (np.arctan2(gy, gx) % np.pi) / np.pi
    ori, _ = np.histogram(ang, bins=8, range=(0, 1), weights=mag)
    ori = ori / (ori.sum() + 1e-9)
    stats = [s.mean(), v.mean(), (s < 0.15).mean(), (v < 0.2).mean(), mag.mean() * 4]
    return np.concatenate([hue_hist, ori, stats])


VIS_DIM = 12 + 8 + 5


# ---------------------------------------------------------------- tool_3 expand
AUGS = ["hflip", "crop", "bright", "rotate"]


def _augment(im: Image.Image, kind: str, rng: random.Random) -> Image.Image:
    if kind == "hflip":
        return ImageOps.mirror(im)
    if kind == "crop":
        w, h = im.size
        f = rng.uniform(0.8, 0.92)
        x0, y0 = rng.uniform(0, w * (1 - f)), rng.uniform(0, h * (1 - f))
        return im.crop((int(x0), int(y0), int(x0 + w * f), int(y0 + h * f)))
    if kind == "bright":
        return ImageEnhance.Brightness(ImageEnhance.Color(im).enhance(rng.uniform(0.7, 1.3))).enhance(rng.uniform(0.8, 1.2))
    if kind == "rotate":
        return im.rotate(rng.uniform(-12, 12), expand=True, fillcolor=(255, 255, 255))
    return im


def expand_training_set(state: dict, curated_simple: list[str], seed: int = 0) -> tuple[list[dict], list[float]]:
    """[tool_3 expand]: curated_simple -> training_crops + training_targets (soft targets)."""
    rng = random.Random(seed)
    crops, targets = [], []
    for cid in curated_simple:
        im = Image.open(_crop_path(state, cid)).convert("RGB")
        crops.append({"source": cid, "aug": "original", "file": state_file_of(state, cid)})
        targets.append(1.0)
        for kind in AUGS:
            out = _augment(im, kind, rng)
            rel = f"augmented/{cid}_{kind}_{uuid.uuid4().hex[:6]}.png"
            out.save(store.DATA / rel)
            crops.append({"source": cid, "aug": kind, "file": rel})
            targets.append(0.9)
    return crops, targets


def state_file_of(state: dict, cid: str) -> str:
    return next(c["file"] for c in state["object_crops"] if c["id"] == cid)


# ---------------------------------------------------------------- tool_3 train
def _cos_and_grad(t: np.ndarray, A: np.ndarray):
    nt = np.linalg.norm(t) + 1e-9
    na = np.linalg.norm(A, axis=1) + 1e-9
    c = (A @ t) / (na * nt)
    grad = A / (na[:, None] * nt) - c[:, None] * t[None] / nt**2  # d c_i / d t
    return c, grad


def negatives_for(state: dict, cls: dict) -> list[str]:
    pos = set(cls["assigned_images"]) | set(cls["curated_simple"]) | set(cls["curated_hard"]) \
        | set(cls["simple_candidates"]) | set(cls["hard_candidates"])
    other = set()
    for name, c in state["classes"].items():
        if name != cls["class_name"]:
            other |= set(c["assigned_images"])
    lo = min(cls["filter_ranges"]["hard"][0], cls["filter_ranges"]["simple"][0])
    scores = cls["similarity_scores"]
    neg = [i for i in state["unknown_images"] if i not in pos and i in state["unknown_embeddings"]
           and (i in other or (i in scores and scores[i] < lo))]
    return neg


def training_negatives(state: dict, cls: dict) -> list[str]:
    """Every third negative is held out of training so process 7 can report a held-out split."""
    return [n for k, n in enumerate(negatives_for(state, cls)) if k % 3 != 0]


class Space:
    """Centering statistics for both prompt spaces, computed over all unknown images."""

    def __init__(self, state: dict):
        ids = [i for i in state["unknown_images"] if i in state["unknown_embeddings"]]
        self.attr_mean = np.array([state["unknown_embeddings"][i] for i in ids]).mean(0)
        self.pix_cache: dict[str, np.ndarray] = {}
        for i in ids:
            self.pix_cache[i] = pixel_features(Image.open(_crop_path(state, i)))
        self.pix_mean = np.array(list(self.pix_cache.values())).mean(0)

    def attr(self, state, cid):
        return np.asarray(state["unknown_embeddings"][cid]) - self.attr_mean

    def pix_of_file(self, rel):
        return pixel_features(Image.open(store.DATA / rel)) - self.pix_mean

    def pix(self, cid):
        return self.pix_cache[cid] - self.pix_mean


def train_prompts(state: dict, cls: dict, text_prompt_init, training_crops, training_targets,
                  curated_hard, steps: int = 300, lr: float = 0.05, hard_weight: float = 2.0, anchor: float = 0.1):
    """[tool_3 train]: learn a text prompt (attribute space) and a visual prompt (pixel-feature space)
    so that score(x) = sigmoid(w_t*cos(t, a(x)) + w_v*cos(v, p(x)) + b) fits the targets.
    Augmented crops share their source's attribute embedding (semantic invariance) but get their own pixel features."""
    sp = Space(state)
    A, P, y, w = [], [], [], []
    for c, tgt in zip(training_crops, training_targets):
        A.append(sp.attr(state, c["source"]))
        P.append(sp.pix_of_file(c["file"]))
        y.append(tgt); w.append(1.0)
    for cid in curated_hard:
        A.append(sp.attr(state, cid)); P.append(sp.pix(cid)); y.append(1.0); w.append(hard_weight)
    negs = training_negatives(state, cls)
    for cid in negs:
        A.append(sp.attr(state, cid)); P.append(sp.pix(cid)); y.append(0.0); w.append(1.0)
    if not negs:
        raise ValueError("No negatives available: score images (process 5) so low-similarity images can serve as negatives.")
    A, P, y, w = map(np.asarray, (A, P, y, w))
    w = w / w.sum()

    t0 = np.asarray(text_prompt_init, float) - sp.attr_mean
    t = t0.copy()
    v = P[y > 0].mean(0) if (y > 0).any() else np.ones(P.shape[1])
    params = {"t": t, "v": v, "wt": np.array(5.0), "wv": np.array(5.0), "b": np.array(-2.0)}
    m = {k: np.zeros_like(p) for k, p in params.items()}
    s2 = {k: np.zeros_like(p) for k, p in params.items()}
    log = []
    for step in range(1, steps + 1):
        ct, gt = _cos_and_grad(params["t"], A)
        cv, gv = _cos_and_grad(params["v"], P)
        z = params["wt"] * ct + params["wv"] * cv + params["b"]
        p = 1 / (1 + np.exp(-z))
        loss = -(w * (y * np.log(p + 1e-9) + (1 - y) * np.log(1 - p + 1e-9))).sum() \
            + anchor * np.sum((params["t"] - t0) ** 2) / (np.sum(t0**2) + 1e-9)
        dz = w * (p - y)
        grads = {
            "t": (dz[:, None] * params["wt"] * gt).sum(0) + anchor * 2 * (params["t"] - t0) / (np.sum(t0**2) + 1e-9),
            "v": (dz[:, None] * params["wv"] * gv).sum(0),
            "wt": np.array((dz * ct).sum()),
            "wv": np.array((dz * cv).sum()),
            "b": np.array(dz.sum()),
        }
        for k in params:  # Adam
            m[k] = 0.9 * m[k] + 0.1 * grads[k]
            s2[k] = 0.999 * s2[k] + 0.001 * grads[k] ** 2
            params[k] = params[k] - lr * (m[k] / (1 - 0.9**step)) / (np.sqrt(s2[k] / (1 - 0.999**step)) + 1e-8)
        if step % 25 == 0 or step == 1:
            log.append({"step": step, "loss": float(loss)})
    tuned_text = {"vector": (params["t"] + sp.attr_mean).tolist(), "weight": float(params["wt"])}
    tuned_visual = {"vector": (params["v"] + sp.pix_mean).tolist(), "weight": float(params["wv"]), "bias": float(params["b"])}
    return tuned_text, tuned_visual, log, len(negs)


def run_process_6(class_name: str, progress=lambda m: None) -> dict:
    state = store.load()
    cls = state["classes"][class_name]
    if not cls["curated_simple"]:
        raise ValueError("Curate at least one simple example (process 5).")
    progress("model_2 translate: embedding selected phrases")
    phrase_embeddings = p6_embed_phrases(cls["selected_phrases"])
    progress("tool_3 compose")
    text_prompt_init = compose_text_prompt(phrase_embeddings)
    progress("tool_3 expand")
    training_crops, training_targets = expand_training_set(state, cls["curated_simple"])
    progress("tool_3 train")
    tuned_text, tuned_visual, log, n_neg = train_prompts(
        state, cls, text_prompt_init, training_crops, training_targets, cls["curated_hard"])
    with store.Txn() as s:
        c = s["classes"][class_name]
        c.update(phrase_embeddings=phrase_embeddings, text_prompt_init=text_prompt_init,
                 training_crops=training_crops, training_targets=training_targets,
                 tuned_text_prompts=tuned_text, tuned_visual_prompts=tuned_visual,
                 training_log=log, n_negatives=n_neg, performance_metrics=[])
        return c


# ---------------------------------------------------------------- process 7: tool_3 evaluate
def average_precision(scores: np.ndarray, y: np.ndarray) -> float:
    order = np.argsort(-scores)
    ys = y[order]
    if ys.sum() == 0:
        return 0.0
    hits = np.cumsum(ys)
    prec = hits / np.arange(1, len(ys) + 1)
    return float((prec * ys).sum() / ys.sum())


def auc(scores: np.ndarray, y: np.ndarray) -> float:
    pos, neg = scores[y == 1], scores[y == 0]
    if len(pos) == 0 or len(neg) == 0:
        return float("nan")
    return float(((pos[:, None] > neg[None]).mean() + 0.5 * (pos[:, None] == neg[None]).mean()))


def r_precision(scores: np.ndarray, y: np.ndarray) -> float:
    k = int(y.sum())
    if k == 0:
        return 0.0
    return float(y[np.argsort(-scores)[:k]].mean())


def evaluate_prompts(class_name: str) -> list[dict]:
    """[tool_3 evaluate]: tuned prompts -> performance_metrics, comparing against the untuned text prompt."""
    state = store.load()
    cls = state["classes"][class_name]
    if not cls["tuned_text_prompts"]:
        raise ValueError("Train prompts first (process 6).")
    sp = Space(state)
    pos = set(cls["assigned_images"]) | set(cls["curated_simple"]) | set(cls["curated_hard"])
    pos &= set(state["unknown_embeddings"])
    neg = set(negatives_for(state, cls)) - pos
    trained = set(cls["curated_simple"]) | set(cls["curated_hard"]) | set(training_negatives(state, cls))
    tt, tv = cls["tuned_text_prompts"], cls["tuned_visual_prompts"]
    t0 = np.asarray(cls["text_prompt_init"]) - sp.attr_mean
    t = np.asarray(tt["vector"]) - sp.attr_mean
    v = np.asarray(tv["vector"]) - sp.pix_mean

    def score_all(ids):
        A = np.array([sp.attr(state, i) for i in ids])
        P = np.array([sp.pix(i) for i in ids])
        c0 = _cos_and_grad(t0, A)[0]
        ct = _cos_and_grad(t, A)[0]
        cv = _cos_and_grad(v, P)[0]
        comb = 1 / (1 + np.exp(-(tt["weight"] * ct + tv["weight"] * cv + tv["bias"])))
        return {"initial text prompt": c0, "tuned text prompt": ct, "tuned visual prompt": cv, "tuned text + visual": comb}

    metrics = []
    for split, ids in (("all labelled", sorted(pos | neg)),
                       ("held out", sorted((pos | neg) - trained))):
        if not ids:
            continue
        y = np.array([1.0 if i in pos else 0.0 for i in ids])
        if y.sum() == 0 or y.sum() == len(y):
            continue
        for variant, sc in score_all(ids).items():
            for mname, fn in (("AP", average_precision), ("AUC", auc), ("R-precision", r_precision)):
                metrics.append({"split": split, "variant": variant, "metric": mname, "value": fn(sc, y),
                                "n_pos": int(y.sum()), "n_neg": int(len(y) - y.sum())})
    # ranking of all unknown images with the final model, for inspection
    ids = [i for i in state["unknown_images"] if i in state["unknown_embeddings"]]
    comb = score_all(ids)["tuned text + visual"]
    ranking = [{"id": i, "score": float(s)} for i, s in sorted(zip(ids, comb), key=lambda x: -x[1])]
    with store.Txn() as s:
        s["classes"][class_name]["performance_metrics"] = metrics
        s["classes"][class_name]["ranking"] = ranking
    return metrics
