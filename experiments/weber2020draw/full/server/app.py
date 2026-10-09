"""Flask backend for System X: sessions, training jobs, and the model steps of processes 1-3.

Tool steps (compose, export) run in the browser (web/app.js), as the design names the tool actor
"HTML/JavaScript image editing interface".
"""
from __future__ import annotations

import base64
import io
import os
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Optional

import numpy as np
from flask import Flask, jsonify, request, send_from_directory
from PIL import Image

from .generator import GeneratorProvider, GeneratorState

WEB_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
MAX_SIDE = int(os.environ.get("SYSTEMX_MAX_SIDE", "384"))
INITIAL_ITERATIONS = int(os.environ.get("SYSTEMX_INITIAL_ITERATIONS", "1200"))
MAX_ITERATIONS = 5000
# Loss weight inside the mask once the target is a painted image: paint guides, the prior still smooths.
PAINT_HOLE_WEIGHT = 0.3

provider = GeneratorProvider()


# ---------------------------------------------------------------------------- image codec
def decode_data_url(data_url: str) -> Image.Image:
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    return Image.open(io.BytesIO(base64.b64decode(data_url)))


def encode_png(arr: np.ndarray) -> str:
    """HxWx3 float [0,1] or HxW bool -> PNG data URL."""
    if arr.dtype == bool:
        img = Image.fromarray((arr * 255).astype(np.uint8), "L")
    else:
        img = Image.fromarray((np.clip(arr, 0, 1) * 255).round().astype(np.uint8), "RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def working_size(w: int, h: int) -> tuple[int, int]:
    s = min(1.0, MAX_SIDE / max(w, h))
    return max(32, int(round(w * s / 32)) * 32), max(32, int(round(h * s / 32)) * 32)


def image_to_array(img: Image.Image, size: tuple[int, int]) -> np.ndarray:
    img = img.convert("RGB").resize(size, Image.LANCZOS)
    return np.asarray(img, dtype=np.float32) / 255.0


def mask_to_array(img: Image.Image, size: tuple[int, int]) -> np.ndarray:
    """Mask image -> HxW bool, True = damaged (to reconstruct).

    Accepts white-on-black masks, or RGBA masks where painted (opaque) pixels mark damage.
    """
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA").resize(size, Image.NEAREST)
        a = np.asarray(rgba)[..., 3]
        if a.min() < 255:  # real alpha channel: opaque = damaged
            return a > 127
    g = np.asarray(img.convert("L").resize(size, Image.NEAREST))
    return g > 127


# ---------------------------------------------------------------------------- session state
@dataclass
class Job:
    kind: str  # "initial" | "paint" | "mask"
    total: int
    done: int = 0
    loss: Optional[float] = None
    preview: Optional[str] = None
    running: bool = True
    error: Optional[str] = None
    cancel: bool = False
    started: float = field(default_factory=time.time)


@dataclass
class Session:
    id: str
    width: int
    height: int
    damaged_image: np.ndarray  # damaged_image_1
    mask: np.ndarray  # mask_n (True = reconstruct)
    mask_version: int = 1
    target: Optional[np.ndarray] = None  # image the generator is currently fitted to
    target_hole_weight: float = 0.0
    generator: Optional[GeneratorState] = None  # generator_n
    restoration: Optional[np.ndarray] = None  # restoration_n
    rounds: list = field(default_factory=list)  # earlier restorations, kept for comparison
    job: Optional[Job] = None


SESSIONS: dict[str, Session] = {}


def loss_weight(s: Session) -> np.ndarray:
    return np.where(s.mask, s.target_hole_weight, 1.0).astype(np.float32)


def run_job(s: Session, kind: str, iterations: int, fresh: bool = False) -> None:
    """[model train] then [model translate], in a background thread with live previews."""
    job = Job(kind=kind, total=iterations)
    s.job = job

    def progress(i, total, loss, preview):
        job.done, job.loss = i, loss
        if preview is not None:
            job.preview = encode_png(preview)

    def work():
        try:
            gen = None if fresh else s.generator
            gen = provider.train(gen, s.target, loss_weight(s), iterations, progress, lambda: job.cancel)
            s.generator = gen  # generator_n -> generator_n+1
            s.restoration = provider.translate(gen)  # [model translate] -> restoration
            png = encode_png(s.restoration)
            s.rounds.append({
                "round": len(s.rounds) + 1,
                "kind": kind,
                "iterations": job.done,
                "total_iterations": gen.iterations,
                "mask_version": s.mask_version,
                "image": png,
            })
            job.preview = png
        except Exception as e:  # noqa: BLE001 - surfaced to the UI
            job.error = f"{type(e).__name__}: {e}"
        finally:
            job.running = False

    threading.Thread(target=work, daemon=True).start()


def parse_iterations(value, default: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        n = default
    return max(1, min(MAX_ITERATIONS, n))


# ---------------------------------------------------------------------------- app
app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024


def get_session(sid: str) -> Session:
    s = SESSIONS.get(sid)
    if s is None:
        from flask import abort
        abort(404, "unknown session")
    return s


def busy(s: Session):
    if s.job and s.job.running:
        return jsonify({"error": "the generator is still training"}), 409
    return None


def session_json(s: Session, include_rounds: bool = True) -> dict:
    j = s.job
    out = {
        "id": s.id,
        "width": s.width,
        "height": s.height,
        "mask_version": s.mask_version,
        "generator_version": s.generator.version + 1 if s.generator else 0,
        "generator_iterations": s.generator.iterations if s.generator else 0,
        "has_restoration": s.restoration is not None,
        "job": None if j is None else {
            "kind": j.kind, "total": j.total, "done": j.done, "loss": j.loss,
            "preview": j.preview, "running": j.running, "error": j.error,
            "elapsed": round(time.time() - j.started, 1),
        },
    }
    if include_rounds:
        out["rounds"] = [{k: v for k, v in r.items()} for r in s.rounds]
    return out


@app.get("/")
def index():
    return send_from_directory(WEB_DIR, "index.html")


@app.get("/<path:path>")
def static_files(path):
    return send_from_directory(WEB_DIR, path)


@app.post("/api/sessions")
def create_session():
    """Process 1 (Initial restoration): damaged_image_1 + mask_1 -> generator_1 -> restoration_1."""
    body = request.get_json(force=True)
    if not body.get("image") or not body.get("mask"):
        return jsonify({"error": "both a damaged image and a mask are required"}), 400
    img = decode_data_url(body["image"])
    size = working_size(*img.size)
    damaged = image_to_array(img, size)
    mask = mask_to_array(decode_data_url(body["mask"]), size)
    if not mask.any():
        return jsonify({"error": "the mask marks no damaged pixels"}), 400
    if mask.all():
        return jsonify({"error": "the mask covers the whole image; nothing is left to learn from"}), 400
    s = Session(id=uuid.uuid4().hex[:12], width=size[0], height=size[1], damaged_image=damaged, mask=mask)
    s.target, s.target_hole_weight = damaged, 0.0
    SESSIONS[s.id] = s
    run_job(s, "initial", parse_iterations(body.get("iterations"), INITIAL_ITERATIONS), fresh=True)
    out = session_json(s)
    out["damaged_image"] = encode_png(damaged)
    out["mask"] = encode_png(mask)
    return jsonify(out)


@app.post("/api/sessions/<sid>/restart")
def restart(sid):
    """Process 1 again from damaged_image_1 and the current mask, with a fresh generator."""
    s = get_session(sid)
    if (r := busy(s)):
        return r
    body = request.get_json(force=True) or {}
    s.target, s.target_hole_weight = s.damaged_image, 0.0
    run_job(s, "initial", parse_iterations(body.get("iterations"), INITIAL_ITERATIONS), fresh=True)
    return jsonify(session_json(s))


@app.get("/api/sessions/<sid>")
def status(sid):
    s = get_session(sid)
    include = request.args.get("rounds", "1") != "0"
    return jsonify(session_json(s, include_rounds=include))


@app.post("/api/sessions/<sid>/paint")
def paint(sid):
    """Process 2: painted_image_1 + mask_1 + generator_1 + paint_iterations_1 -> generator_2 -> restoration."""
    s = get_session(sid)
    if (r := busy(s)):
        return r
    if s.generator is None:
        return jsonify({"error": "no restoration yet"}), 400
    body = request.get_json(force=True)
    if not body.get("painted_image"):
        return jsonify({"error": "painted_image is required"}), 400
    painted = image_to_array(decode_data_url(body["painted_image"]), (s.width, s.height))
    s.target, s.target_hole_weight = painted, PAINT_HOLE_WEIGHT
    run_job(s, "paint", parse_iterations(body.get("iterations"), 300))
    return jsonify(session_json(s))


@app.post("/api/sessions/<sid>/mask")
def edit_mask(sid):
    """Process 3: mask_2 + generator_1 + mask_iterations_1 -> generator_2 -> restoration."""
    s = get_session(sid)
    if (r := busy(s)):
        return r
    if s.generator is None:
        return jsonify({"error": "no restoration yet"}), 400
    body = request.get_json(force=True)
    if not body.get("mask"):
        return jsonify({"error": "mask is required"}), 400
    mask = mask_to_array(decode_data_url(body["mask"]), (s.width, s.height))
    if mask.all():
        return jsonify({"error": "the mask covers the whole image"}), 400
    s.mask = mask
    s.mask_version += 1  # mask_1 -> mask_2
    run_job(s, "mask", parse_iterations(body.get("iterations"), 300))
    return jsonify(session_json(s))


@app.post("/api/sessions/<sid>/cancel")
def cancel(sid):
    s = get_session(sid)
    if s.job:
        s.job.cancel = True
    return jsonify({"ok": True})


@app.get("/api/sessions/<sid>/mask")
def get_mask(sid):
    s = get_session(sid)
    return jsonify({"mask": encode_png(s.mask), "mask_version": s.mask_version})


def main():
    port = int(os.environ.get("PORT", "5173"))
    print(f"System X on http://127.0.0.1:{port}  (device: {provider.device})")
    app.run(host="127.0.0.1", port=port, threaded=True)


if __name__ == "__main__":
    main()
