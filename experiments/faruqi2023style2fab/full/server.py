"""HTTP server for System X: function-preserving mesh stylisation.

Run:  python3 server.py [--port 8000]
Each endpoint implements one transformation of the design (see README.md)."""
from __future__ import annotations

import argparse
import json
import mimetypes
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import numpy as np

from s2f.classify import ExampleIndex, assign, match, segment_features
from s2f.examples import load_labeled_examples
from s2f.llm import ModelError
from s2f.mesh import parse_obj, to_obj
from s2f.segmentation import decompose, estimate_segment_count, spectrum
from s2f.standardize import standardize, to_original_units
from s2f.stylize import PATTERNS, stylize

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
SAMPLES = ROOT / "samples"
VENDOR = {"/vendor/three/": ROOT / "node_modules" / "three"}

SESSIONS: dict[str, dict] = {}
LOCK = threading.Lock()
LABELED_EXAMPLES: list[dict] = []
INDEX: ExampleIndex | None = None


class ApiError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def session(body) -> dict:
    s = SESSIONS.get(body.get("sid", ""))
    if s is None:
        raise ApiError("unknown session; load a mesh first", 404)
    return s


def need(s, key, step):
    if s.get(key) is None:
        raise ApiError(f"run '{step}' first")
    return s[key]


def segments_payload(s) -> dict:
    v = s["segments_version"]
    return {"version": v, "id": f"segments_{v}", "segment_count": int(s["segments"].max()) + 1,
            "face_segments": s["segments"].astype(int).tolist(),
            "segments": [{k: seg[k] for k in ("segment", "n_faces", "neighbors", "centroid")}
                         | {"area_pct": round(seg["features"]["area_frac"] * 100, 1),
                            "features": {k: round(float(x), 3) for k, x in seg["features"].items()}}
                         for seg in s["features"]]}


# ---------------- transformations ----------------
def api_load(body):
    """Start a session with mesh_1 (+ labeled_examples_1)."""
    if body.get("sample"):
        name = Path(body["sample"]).name
        path = SAMPLES / name
        if not path.exists():
            raise ApiError("unknown sample")
        text, filename = path.read_text(), name
    else:
        text, filename = body.get("obj", ""), body.get("filename", "upload.obj")
    try:
        mesh_1 = parse_obj(text)
    except Exception as e:
        raise ApiError(f"could not read OBJ: {e}")
    sid = uuid.uuid4().hex[:12]
    SESSIONS[sid] = {"filename": filename, "up_axis": body.get("up_axis", "y"), "mesh_1": mesh_1,
                     "segment_count_history": [], "labels_history": [], "style_rounds": []}
    return {"sid": sid, "mesh_1": {"filename": filename, "vertices": len(mesh_1.vertices), "faces": len(mesh_1.faces)},
            "labeled_examples": {"count": len(LABELED_EXAMPLES),
                                 "segments": sum(len(e["segments"]) for e in LABELED_EXAMPLES)}}


def api_standardize(body):
    """[tool_1 modify] mesh_1 -> mesh_2"""
    s = session(body)
    mesh_2, report = standardize(s["mesh_1"], s["up_axis"])
    s.update(mesh_2=mesh_2, spectrum=spectrum(mesh_2), segments=None, matches=None)
    return {"mesh_2": mesh_2.to_json(), "report": report}


def api_extract(body):
    """[tool_2 extract] mesh_2 -> segment_count_1"""
    s = session(body)
    need(s, "mesh_2", "standardize")
    k, info = estimate_segment_count(s["spectrum"])
    s["segment_count"] = k
    s["segment_count_history"] = [k]
    return {"segment_count": k, "id": "segment_count_1", **info}


def api_decompose(body):
    """[tool_2 decompose] mesh_2 + segment_count -> segments. With a new count this is process 2's re-segmentation."""
    s = session(body)
    mesh_2 = need(s, "mesh_2", "standardize")
    if "segment_count" in body:  # [human modify] segment_count_1 -> segment_count_2 (process 2)
        k = int(body["segment_count"])
        if k != s.get("segment_count"):
            s["segment_count"] = k
            s["segment_count_history"].append(k)
    k = need(s, "segment_count", "extract")
    t = time.time()
    seg = decompose(mesh_2, s["spectrum"], k)
    s["segments"] = seg
    s["segments_version"] = s.get("segments_version", 0) + 1
    s["features"] = segment_features(mesh_2, s["spectrum"], seg)
    s["matches"] = None
    out = segments_payload(s)
    out["requested_count"] = k
    out["segment_count_version"] = len(s["segment_count_history"])
    out["seconds"] = round(time.time() - t, 2)
    return out


def api_match(body):
    """[tool_2 match] segments + labeled_examples -> matches"""
    s = session(body)
    need(s, "segments", "decompose")
    s["matches"] = match(s["features"], INDEX)
    return {"id": f"matches_{s['segments_version']}", "matches": s["matches"]}


def api_assign(body):
    """[tool_2 assign] segments + matches -> functionality_labels_1 (or resegmented_labels_1)"""
    s = session(body)
    matches = need(s, "matches", "match")
    labels = assign(s["features"], matches)
    s["labels_history"].append({"source": "auto", "segments_version": s["segments_version"],
                                "labels": {l["segment"]: l["label"] for l in labels}})
    ident = "functionality_labels_1" if s["segments_version"] == 1 else f"resegmented_labels_{s['segments_version'] - 1}"
    return {"id": ident, "labels": labels}


def api_labels(body):
    """[human modify] functionality_labels_1 -> functionality_labels_2 (user corrections)."""
    s = session(body)
    need(s, "segments", "decompose")
    labels = {int(k): v for k, v in body.get("labels", {}).items()}
    n = int(s["segments"].max()) + 1
    if set(labels) != set(range(n)) or any(v not in ("functional", "aesthetic") for v in labels.values()):
        raise ApiError("labels must give 'functional' or 'aesthetic' for every segment")
    s["labels_history"].append({"source": "user", "segments_version": s["segments_version"], "labels": labels})
    return {"ok": True, "version": len(s["labels_history"])}


def api_stylize(body):
    """[model modify]~ mesh_2 + segments + functionality_labels_2 + style_prompt_1 -> mesh_3"""
    s = session(body)
    need(s, "segments", "decompose")
    if body.get("labels"):
        api_labels(body)
    if not s["labels_history"]:
        raise ApiError("assign labels first")
    labels = s["labels_history"][-1]["labels"]
    prompt = str(body.get("style_prompt", "")).strip()
    if not prompt:
        raise ApiError("enter a style prompt")
    if len(prompt) > 1000:
        raise ApiError("style prompt is too long (max 1000 characters)")
    t = time.time()
    try:
        mesh_3, fseg3, program, warnings, report = stylize(s["mesh_2"], s["segments"], s["features"], labels, prompt)
    except ModelError as e:
        raise ApiError(f"stylisation model failed: {e}", 502)
    except ValueError as e:
        raise ApiError(str(e))
    round_no = len(s["style_rounds"]) + 1
    s["style_rounds"].append({"mesh_3": mesh_3, "prompt": prompt, "program": program, "labels": dict(labels)})
    return {"round": round_no, "id": f"mesh_3 (round {round_no})", "style_prompt": prompt,
            "mesh_3": mesh_3.to_json(fseg3), "program": program, "warnings": warnings,
            "preservation": report, "seconds": round(time.time() - t, 1),
            "labels": {str(k): v for k, v in labels.items()}}


def export_obj(sid: str, which: str) -> tuple[str, str]:
    s = SESSIONS.get(sid)
    if s is None:
        raise ApiError("unknown session", 404)
    if which == "original":
        mesh, name = need(s, "mesh_2", "standardize"), "standardized"
    else:
        try:
            r = s["style_rounds"][int(which) - 1]
        except (ValueError, IndexError):
            raise ApiError("unknown round", 404)
        mesh, name = r["mesh_3"], f"stylized_round{which}"
    header = f"System X export ({name}) of {s['filename']}"
    if which != "original":
        header += f"\nstyle prompt: {s['style_rounds'][int(which) - 1]['prompt']}"
    stem = Path(s["filename"]).stem
    return to_obj(to_original_units(mesh), header), f"{stem}_{name}.obj"


def api_info(_body):
    return {"samples": sorted(p.name for p in SAMPLES.glob("*.obj")),
            "patterns": PATTERNS,
            "labeled_examples": [{"name": e["name"], "family": e["family"],
                                  "segments": [{"segment": s["segment"], "part": s.get("part"), "label": s["label"]}
                                               for s in e["segments"]]} for e in LABELED_EXAMPLES]}


ROUTES = {
    "/api/info": api_info, "/api/load": api_load, "/api/standardize": api_standardize,
    "/api/extract": api_extract, "/api/decompose": api_decompose, "/api/match": api_match,
    "/api/assign": api_assign, "/api/labels": api_labels, "/api/stylize": api_stylize,
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("[%s] %s" % (self.log_date_time_string(), fmt % args))

    def _send(self, status, body: bytes, ctype: str, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status, obj):
        self._send(status, json.dumps(obj, default=lambda o: o.item() if isinstance(o, np.generic) else str(o)).encode(),
                   "application/json")

    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/info":
                return self._json(200, api_info({}))
            if path.startswith("/api/export/"):
                _, _, _, sid, which = path.split("/")[:5]
                text, fname = export_obj(sid, which.removesuffix(".obj"))
                return self._send(200, text.encode(), "text/plain",
                                  {"Content-Disposition": f'attachment; filename="{fname}"'})
            if path.startswith("/samples/"):
                return self._static(SAMPLES, path[len("/samples/"):])
            for prefix, base in VENDOR.items():
                if path.startswith(prefix):
                    return self._static(base, path[len(prefix):])
            return self._static(WEB, "index.html" if path == "/" else path.lstrip("/"))
        except ApiError as e:
            self._json(e.status, {"error": str(e)})

    def _static(self, base: Path, rel: str):
        p = (base / rel).resolve()
        if not str(p).startswith(str(base.resolve())) or not p.is_file():
            return self._json(404, {"error": "not found"})
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if p.suffix == ".js":
            ctype = "text/javascript"
        self._send(200, p.read_bytes(), ctype)

    def do_POST(self):
        path = urlparse(self.path).path
        fn = ROUTES.get(path)
        if fn is None:
            return self._json(404, {"error": "not found"})
        try:
            n = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(n) or b"{}")
            with LOCK if fn is not api_stylize else _nolock():
                out = fn(body)
            self._json(200, out)
        except ApiError as e:
            self._json(e.status, {"error": str(e)})
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            self._json(500, {"error": f"{type(e).__name__}: {e}"})


class _nolock:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def main():
    global LABELED_EXAMPLES, INDEX
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--rebuild-examples", action="store_true")
    a = ap.parse_args()
    print("loading labeled examples ...")
    LABELED_EXAMPLES = load_labeled_examples(rebuild=a.rebuild_examples)
    INDEX = ExampleIndex(LABELED_EXAMPLES)
    print(f"{len(LABELED_EXAMPLES)} labeled examples, {len(INDEX.meta)} labeled segments")
    if not (ROOT / "node_modules" / "three").exists():
        print("WARNING: node_modules/three missing - run `npm install` for the 3D viewer")
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    print(f"System X running on http://127.0.0.1:{a.port}")
    srv.serve_forever()


if __name__ == "__main__":
    main()
