"""System X — active attention guidance. FastAPI server holding the session state.

Process 1: dataset_1 + classifier_1
  -> [human specify] settings_1                         POST /api/round  (settings form)
  -> [tool_1 translate] attention_maps_1                 run_selection_round()
  -> [model_2 train] mixture_1                           run_selection_round()
  -> [model_2 evaluate] scores_1                         run_selection_round()
  -> [tool_2 select] candidate_views_1                   run_selection_round()
  -> [human select] positive/negative points             frontend canvas clicks
  -> [tool_2 extract] negative_regions_1                 POST /api/guidance
  -> [tool_2 evaluate] loss_1                            POST /api/guidance
  -> [human specify] fine_tune_request_1                 POST /api/finetune {"confirm": true}
  -> [model_1 train] classifier_2 (loop)                 POST /api/finetune, then run_selection_round() again
"""
from __future__ import annotations

import base64
import io
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import numpy as np
import torch
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from .attention import compute_attention_maps, gradcam
from .classifier import SmallCNN, evaluate_classifier, fine_tune, predict, pretrain, to_tensor
from .dataset import load_image_folder, make_synthetic
from .guidance import extract_negative_regions, per_image_loss, positive_mask, select_candidates
from .mixture import evaluate_informativeness, train_mixture

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "runs"
RUNS.mkdir(exist_ok=True)
FRONTEND = ROOT / "frontend"


# ---------- settings_1 (instruction record) ----------
class Settings(BaseModel):
    batch_size: int = Field(12, ge=1, le=48, description="images to annotate per round")
    n_components: int = Field(4, ge=1, le=12, description="mixture components (attention modes)")
    strategy: Literal["combined", "ambiguity", "atypicality"] = "combined"
    learning_rate: float = Field(1e-3, gt=0, le=0.05)
    epochs: int = Field(8, ge=1, le=50)
    guidance_weight: float = Field(5.0, ge=0, le=100, description="λ for the attention-guidance loss")
    replay_size: int = Field(16, ge=0, le=128, description="un-annotated pool images per step (cross-entropy only)")
    pos_radius: float = Field(9.0, ge=1, le=32)
    neg_radius: float = Field(10.0, ge=1, le=32)
    color_tolerance: float = Field(60.0, ge=0, le=442)
    reuse_annotations: bool = True


class Click(BaseModel):
    pos: list[tuple[float, float]] = []
    neg: list[tuple[float, float]] = []


class GuidanceRequest(BaseModel):
    annotations: dict[int, Click]


class FineTuneRequest(BaseModel):
    confirm: bool  # fine_tune_request_1 (instruction categorical)


# ---------- helpers ----------
def png_b64(arr: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


_STOPS = np.array([[0, 0, 4], [80, 18, 123], [182, 54, 121], [251, 136, 97], [252, 253, 191]], np.float32)


def heatmap_rgba(m: np.ndarray) -> np.ndarray:
    v = m / (m.max() + 1e-12)
    pos = v * (len(_STOPS) - 1)
    lo = np.floor(pos).astype(int).clip(0, len(_STOPS) - 2)
    t = (pos - lo)[..., None]
    rgb = _STOPS[lo] * (1 - t) + _STOPS[lo + 1] * t
    alpha = (np.sqrt(v) * 255)[..., None]
    return np.concatenate([rgb, alpha], -1).astype(np.uint8)


def mask_rgba(mask: np.ndarray, color) -> np.ndarray:
    out = np.zeros(mask.shape + (4,), np.uint8)
    out[mask] = (*color, 120)
    edge = mask & ~(np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1))
    out[edge] = (*color, 255)
    return out


# ---------- session state ----------
class Session:
    def __init__(self):
        self.lock = threading.Lock()
        data_dir = os.environ.get("SYSTEMX_DATA")
        self.ds = load_image_folder(data_dir) if data_dir else make_synthetic()  # dataset_1
        self.pool = self.ds.indices("pool")
        tag = "folder-" + Path(data_dir).name if data_dir else "synthetic"
        ckpt = RUNS / f"pretrained-{tag}.pt"
        self.model = SmallCNN(len(self.ds.classes))  # classifier_1
        if ckpt.exists():
            self.model.load_state_dict(torch.load(ckpt))
        else:
            self.model = pretrain(self.ds)
            torch.save(self.model.state_dict(), ckpt)
        self.version = 1
        self.settings: Settings | None = None  # settings_1
        self.history = [self._snapshot(None, None)]
        self.annotated: dict[int, int] = {}  # image id -> round in which it was annotated
        self.guidance: dict[int, dict] = {}  # committed guidance (masks), reused when settings allow
        self.pending: dict[int, dict] | None = None  # guidance of this round awaiting fine_tune_request
        self.round: dict | None = None
        self.step = "settings"
        self.log: list[str] = []

    def _snapshot(self, loss, n_new):
        metrics = evaluate_classifier(self.model, self.ds, compute_attention_maps)
        path = RUNS / f"classifier_{self.version}.pt"
        torch.save(self.model.state_dict(), path)
        return {"version": self.version, "metrics": metrics, "loss_before": loss, "new_annotations": n_new, "time": time.strftime("%H:%M:%S")}

    def _cam_for(self, i: int) -> np.ndarray:
        x = to_tensor(self.ds.images[[i]])
        t = torch.as_tensor(self.ds.labels[[i]], dtype=torch.long)
        self.model.eval()
        return gradcam(self.model, x, t).detach().numpy()[0]

    def say(self, msg):
        self.log.append(f"{time.strftime('%H:%M:%S')} {msg}")
        self.log = self.log[-200:]
        print(msg, flush=True)

    # steps 2-5
    def run_selection_round(self):
        s = self.settings
        X, Y = self.ds.images[self.pool], self.ds.labels[self.pool]
        self.say(f"[tool_1 translate] Grad-CAM for {len(self.pool)} pool images (classifier_{self.version})")
        maps = compute_attention_maps(self.model, X, Y)  # attention_maps_N
        self.say(f"[model_2 train] Gaussian mixture, {s.n_components} components")
        mix = train_mixture(maps, s.n_components)  # mixture_N
        self.say(f"[model_2 evaluate] informativeness scores ({s.strategy})")
        info = evaluate_informativeness(mix, maps, s.strategy)  # scores_N
        chosen = select_candidates(self.pool, info, s.batch_size, set(self.annotated))
        self.say(f"[tool_2 select] {len(chosen)} candidate views")
        pred, conf = predict(self.model, X[chosen]) if chosen else ([], [])
        candidates = []
        for j, k in enumerate(chosen):
            i = int(self.pool[k])
            candidates.append({
                "id": i,
                "label": self.ds.classes[int(self.ds.labels[i])],
                "prediction": self.ds.classes[int(pred[j])],
                "confidence": round(float(conf[j]), 3),
                "score": round(float(info["score"][k]), 3),
                "component": int(info["component"][k]),
                "ambiguity": round(float(info["ambiguity"][k]), 3),
                "atypicality": round(float(info["atypicality"][k]), 3),
                "image": png_b64(self.ds.images[i]),
                "attention": png_b64(heatmap_rgba(maps[k])),
            })
        comp_maps = [png_b64(heatmap_rgba(np.kron(mm, np.ones((8, 8))))[..., :3]) for mm in mix.mean_maps]
        counts = np.bincount(info["component"], minlength=s.n_components)
        sel_set = set(chosen)
        self.round = {
            "classifier_version": self.version,
            "candidates": candidates,
            "mixture": [{"component": c, "weight": round(w, 3), "count": int(counts[c]), "mean_map": comp_maps[c]} for c, w in enumerate(mix.weights)],
            "scores": [{"score": round(float(v), 3), "component": int(info["component"][k]), "selected": k in sel_set} for k, v in enumerate(info["score"])],
        }
        self._maps = maps
        self.pending = None
        self.step = "annotate"

    def public(self):
        return {
            "classes": self.ds.classes,
            "synthetic": self.ds.synthetic,
            "version": self.version,
            "step": self.step,
            "settings": (self.settings or Settings()).model_dump(),
            "settings_schema": Settings.model_json_schema()["properties"],
            "history": self.history,
            "round": self.round,
            "n_annotated": len(self.annotated),
            "log": self.log[-30:],
        }


S: Session | None = None


@asynccontextmanager
async def lifespan(_app):
    global S
    S = Session()
    yield


app = FastAPI(title="System X — active attention guidance", lifespan=lifespan)


@app.get("/api/state")
def state():
    return S.public()


@app.get("/api/dataset")
def dataset(offset: int = 0, limit: int = 50, split: str = "pool"):
    """dataset_1 shown as a table."""
    ids = S.ds.indices(split) if split != "all" else np.arange(len(S.ds.labels))
    page = ids[offset : offset + limit]
    pred, conf = predict(S.model, S.ds.images[page]) if len(page) else ([], [])
    preds = {int(i): (int(p), float(c)) for i, p, c in zip(page, pred, conf)}
    return {"total": int(len(ids)), "rows": S.ds.rows(page, preds, S.annotated)}


@app.get("/api/image/{image_id}.png")
def image(image_id: int):
    if not 0 <= image_id < len(S.ds.labels):
        raise HTTPException(404)
    buf = io.BytesIO()
    Image.fromarray(S.ds.images[image_id]).save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


@app.post("/api/round")
def start_round(settings: Settings):
    """[human specify] -> settings_1, then the system computes steps 2-5."""
    with S.lock:
        S.settings = settings
        S.say(f"[human specify] settings: {settings.model_dump()}")
        S.run_selection_round()
        return S.public()


@app.post("/api/guidance")
def guidance(req: GuidanceRequest):
    """[tool_2 extract] negative points -> negative regions; [tool_2 evaluate] -> loss_1."""
    if S.round is None:
        raise HTTPException(400, "no active round")
    s = S.settings
    valid = {c["id"] for c in S.round["candidates"]}
    with S.lock:
        results, pending, losses = [], {}, []
        ids = [i for i, c in req.annotations.items() if i in valid and (c.pos or c.neg)]
        if not ids:
            raise HTTPException(400, "add at least one click before computing the guidance loss")
        x = to_tensor(S.ds.images[ids])
        t = torch.as_tensor(S.ds.labels[ids], dtype=torch.long)
        S.model.eval()
        cams = gradcam(S.model, x, t).detach().numpy()
        for j, i in enumerate(ids):
            c = req.annotations[i]
            neg = extract_negative_regions(S.ds.images[i], c.neg, s.neg_radius, s.color_tolerance) if c.neg else None
            pos = positive_mask(c.pos, s.pos_radius) if c.pos else None
            g = {"neg": None if neg is None else neg.astype(np.float32), "pos": None if pos is None else pos.astype(np.float32), "points": c.model_dump()}
            pending[i] = g
            l = per_image_loss(cams[j], g)
            losses.append(l["loss"])
            results.append({
                "id": i, **l,
                "negative_region": png_b64(mask_rgba(neg, (255, 60, 60))) if neg is not None else None,
                "positive_region": png_b64(mask_rgba(pos, (60, 220, 120))) if pos is not None else None,
                "negative_region_pixels": int(neg.sum()) if neg is not None else 0,
            })
        S.pending = pending
        S.step = "confirm"
        total = float(np.mean(losses))
        S.say(f"[tool_2 extract+evaluate] {len(ids)} annotated images, guidance loss {total:.4f}")
        return {"images": results, "loss": total, "guidance_weight": s.guidance_weight}


@app.post("/api/finetune")
def finetune(req: FineTuneRequest):
    """[human specify] fine_tune_request_1 -> [model_1 train] -> classifier_N+1, then loop back to steps 2-5."""
    if not S.pending:
        raise HTTPException(400, "compute the guidance loss first")
    with S.lock:
        if not req.confirm:
            S.pending = None
            S.step = "annotate"
            S.say("[human specify] fine-tune declined; back to annotation")
            return S.public()
        rnd = len(S.history)
        loss_before = float(np.mean([per_image_loss(S._cam_for(i), g)["loss"] for i, g in S.pending.items()]))
        for i, g in S.pending.items():
            S.annotated[i] = rnd
        S.guidance.update(S.pending)
        train_on = dict(S.guidance) if S.settings.reuse_annotations else dict(S.pending)
        S.say(f"[model_1 train] fine-tuning classifier_{S.version} on {len(train_on)} guided images")
        hist = fine_tune(S.model, S.ds, train_on, S.settings, log=S.say)
        S.version += 1
        snap = S._snapshot(loss_before, len(S.pending))
        snap["training"] = hist
        S.history.append(snap)
        S.say(f"classifier_{S.version}: {snap['metrics']}")
        S.run_selection_round()  # loop: new candidates with the updated classifier
        return S.public()


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND), name="static")
