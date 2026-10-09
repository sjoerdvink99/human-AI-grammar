"""HTTP server and application state for System X.

Run:  python3 server/app.py   (then open http://localhost:8765)
"""
import json
import os
import sys
import threading
import time
import traceback
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, unquote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import analysis  # noqa: E402
import concepts  # noqa: E402
import pipeline  # noqa: E402
from provider import ROLE_MODELS  # noqa: E402

ROOT = pipeline.ROOT
STATE_FILE = os.path.join(pipeline.WORK, "state.json")
PORT = int(os.environ.get("PORT", "8765"))

LOCK = threading.RLock()
JOB = {"busy": False, "task": None, "message": "idle", "error": None, "log": []}

# ---------------------------------------------------------------- state
S = {
    "classes": [], "images": [], "predicted_labels": {}, "patches": [], "embeddings": [],
    "layout": [], "model_metrics": None, "concepts": {},
}


def save():
    with LOCK:
        json.dump(S, open(STATE_FILE, "w"))


def load():
    if os.path.exists(STATE_FILE):
        S.update(json.load(open(STATE_FILE)))


def url(path):
    return "/files/" + os.path.relpath(path, ROOT)


def patch_index():
    return {p["id"]: p for p in S["patches"]}


def progress(msg):
    JOB["message"] = msg
    JOB["log"].append(time.strftime("%H:%M:%S ") + msg)


def run_job(task, fn, *args):
    with LOCK:
        if JOB["busy"]:
            raise RuntimeError(f"busy with {JOB['task']}")
        JOB.update(busy=True, task=task, message=f"{task} started", error=None, log=[])

    def target():
        try:
            fn(*args)
            progress(f"{task} done")
        except Exception as e:  # surfaced to the UI
            traceback.print_exc()
            JOB["error"] = str(e)
            progress(f"{task} failed: {e}")
        finally:
            JOB["busy"] = False
    threading.Thread(target=target, daemon=True).start()


# ---------------------------------------------------------------- process 1 + 2
def process_1():
    classes, images = pipeline.load_dataset()
    S.update(classes=classes, images=images, concepts=S.get("concepts", {}))
    progress(f"loaded {len(images)} images, {len(classes)} classes")
    # [model_1 assign]
    if set(S["predicted_labels"]) != {i["id"] for i in images}:
        progress("model_1 assign: classifying images …")
        preds = pipeline.classify_images([i["file"] for i in images], classes)
        S["predicted_labels"] = {i["id"]: p for i, p in zip(images, preds)}
        save()
    # [tool_1 decompose]
    patches = pipeline.make_patches(images)
    gt = {i["id"]: i["gt"] for i in images}
    for p in patches:
        p["gt"] = gt[p["image"]]
    S["patches"] = patches
    progress(f"tool_1 decompose: {len(patches)} patches")
    # [model_1 extract]
    progress("model_1 extract: embedding patches …")
    S["embeddings"] = pipeline.embed_images([p["file"] for p in patches], progress)
    # [tool_2 translate]
    S["layout"] = analysis.pca_layout(S["embeddings"])
    # process 2 continues from process 1: [tool_4 evaluate]
    process_2()
    save()


def process_2():
    ids = [i["id"] for i in S["images"]]
    S["model_metrics"] = analysis.model_metrics([S["predicted_labels"][i] for i in ids],
                                                [i["gt"] for i in S["images"]], S["classes"])


# ---------------------------------------------------------------- process 4
def process_4(name):
    """Runs from the human assign of process 3, and again from each human assign in process 4."""
    c = S["concepts"][name]
    idx = patch_index()
    pids = list(c["labels"])
    # [tool_3 expand]
    progress("tool_3 expand: augmenting labeled patches")
    groups = concepts.augment([idx[p]["file"] for p in pids])
    aug_files = [f for g in groups for f in g]
    aug_y = [1 if c["labels"][p] == "positive" else 0 for p, g in zip(pids, groups) for _ in g]
    # [model_1 extract]
    progress(f"model_1 extract: embedding {len(aug_files)} augmented patches …")
    aug_emb = pipeline.embed_images(aug_files, progress)
    # [model_2 train] on labeled embeddings_1 + augmented_embeddings_1
    pos = {p["id"]: k for k, p in enumerate(S["patches"])}
    X = [S["embeddings"][pos[p]] for p in pids] + aug_emb
    y = [1 if c["labels"][p] == "positive" else 0 for p in pids] + aug_y
    if len(set(y)) < 2:
        raise RuntimeError("need at least one positive and one negative example to train")
    progress("model_2 train")
    extractor = concepts.train_extractor(X, y)
    # [model_2 evaluate]
    scores = concepts.score(extractor, S["embeddings"])
    c["rounds"].append({
        "round": len(c["rounds"]) + 1, "time": time.strftime("%H:%M:%S"),
        "n_pos": sum(y[:len(pids)]), "n_neg": len(pids) - sum(y[:len(pids)]), "n_aug": len(aug_files),
        "extractor": extractor, "scores": scores,
        "augmented": [url(f) for f in aug_files[:24]],
    })
    save()


# ---------------------------------------------------------------- process 5 + 6
def process_5(name, threshold):
    c = S["concepts"][name]
    scores = c["rounds"][-1]["scores"]
    idx = patch_index()
    cps = analysis.concept_patches([p["id"] for p in S["patches"]], scores, threshold)
    imgs = analysis.concept_images(cps, idx)
    ids = list(imgs)
    gtmap = {i["id"]: i["gt"] for i in S["images"]}
    c["analysis"] = {
        "threshold": threshold,
        "concept_patches": cps,
        "concept_images": [{"id": i, "boxes": imgs[i]} for i in ids],
        "tcav_scores": analysis.tcav_scores(ids, S["images"], S["predicted_labels"], S["classes"]),
        "confusion_matrix": analysis.confusion([gtmap[i] for i in ids], [S["predicted_labels"][i] for i in ids], S["classes"]),
        "round": len(c["rounds"]),
    }
    c.pop("comparison", None)
    save()


def process_6(name, comparison_model):
    c = S["concepts"][name]
    a = c["analysis"]
    ids = [ci["id"] for ci in a["concept_images"]]
    files = {i["id"]: i["file"] for i in S["images"]}
    gtmap = {i["id"]: i["gt"] for i in S["images"]}
    progress(f"model_3 assign: classifying {len(ids)} concept images with {comparison_model['model']} …")
    preds = pipeline.classify_images([files[i] for i in ids], S["classes"], role="model_3", model=comparison_model["model"]) if ids else []
    other = analysis.confusion([gtmap[i] for i in ids], preds, S["classes"])
    c["comparison"] = {
        "comparison_model": comparison_model,
        "comparison_predictions": dict(zip(ids, preds)),
        "other_confusion_matrix": other,
        "difference_matrix": analysis.difference(a["confusion_matrix"], other),
        "judgment": "",
    }
    save()


# ---------------------------------------------------------------- views
def public_state():
    preds = S["predicted_labels"]
    return {
        "classes": S["classes"],
        "attributes": pipeline.ATTRIBUTES,
        "models": ROLE_MODELS,
        "images": [{"id": i["id"], "gt": i["gt"], "pred": preds.get(i["id"]), "url": url(i["file"])} for i in S["images"]],
        "patches": [{"id": p["id"], "image": p["image"], "gt": p["gt"], "pred": preds.get(p["image"]),
                     "box": p["box"], "url": url(p["file"]), "xy": S["layout"][k] if S["layout"] else None,
                     "emb": S["embeddings"][k] if S["embeddings"] else None}
                    for k, p in enumerate(S["patches"])],
        "model_metrics": S["model_metrics"],
        "concepts": {n: concept_view(n) for n in S["concepts"]},
        "job": JOB,
    }


def concept_view(name):
    c = S["concepts"][name]
    return {k: c.get(k) for k in ("name", "labels", "rounds", "judgments", "analysis", "comparison", "diagnosis", "candidates")}


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store" if ctype == "application/json" else "max-age=3600")
        self.end_headers()
        self.wfile.write(data)

    def static(self, path):
        full = os.path.realpath(os.path.join(ROOT, path))
        allowed = (os.path.join(ROOT, "web"), os.path.join(ROOT, "data"))
        if not full.startswith(allowed) or not os.path.isfile(full):
            return self.send(404, {"error": "not found"})
        ext = os.path.splitext(full)[1]
        ctype = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png"}.get(ext, "application/octet-stream")
        self.send(200, open(full, "rb").read(), ctype)

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path == "/":
            return self.static("web/index.html")
        if path.startswith("/web/"):
            return self.static(path[1:])
        if path.startswith("/files/"):
            return self.static(path[len("/files/"):])
        if path == "/api/state":
            with LOCK:
                return self.send(200, public_state())
        if path == "/api/job":
            return self.send(200, JOB)
        self.send(404, {"error": "not found"})

    def do_POST(self):
        path = unquote(urlparse(self.path).path)
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        try:
            self.send(200, self.route(path, body))
        except (KeyError, ValueError, RuntimeError) as e:
            self.send(400, {"error": str(e)})

    def route(self, path, b):
        parts = path.strip("/").split("/")
        if path == "/api/run":                      # process 1 (+2)
            run_job("process 1", process_1)
            return {"ok": True}
        if path == "/api/filter":                   # P3 [tool_2 select]
            return {"filtered_patches": analysis.filter_patches(S["patches"], S["layout"], S["predicted_labels"], b["patch_filter"])}
        if path == "/api/concept/assign":           # P3 [human assign] -> P4
            name = b["concept_name"].strip()
            labels = {p: l for p, l in b["concept_labels"].items() if l in ("positive", "negative")}
            if not name:
                raise ValueError("concept name is required")
            if not any(v == "positive" for v in labels.values()) or not any(v == "negative" for v in labels.values()):
                raise ValueError("label at least one positive and one negative example")
            if name in S["concepts"]:
                raise ValueError(f"concept '{name}' already exists")
            S["concepts"][name] = {"name": name, "labels": labels, "rounds": [], "judgments": [], "diagnosis": ""}
            run_job(f"train '{name}'", process_4, name)
            return {"ok": True}
        if parts[:2] == ["api", "concept"] and len(parts) == 4:
            name, action = parts[2], parts[3]
            c = S["concepts"][name]
            if action == "candidates":              # P4 [human specify] + [tool_2 select]
                scores = c["rounds"][-1]["scores"]
                c["candidates"] = {"confidence_filter": b["confidence_filter"],
                                   "ids": concepts.candidates([p["id"] for p in S["patches"]], scores, c["labels"], b["confidence_filter"])}
                save()
                return c["candidates"]
            if action == "judge":                   # P4 [human evaluate] + [human assign] -> loop
                verdicts = {p: v for p, v in b["verdicts"].items() if v in ("positive", "negative")}
                c["judgments"].append({"round": len(c["rounds"]), "concept_judgment": b.get("concept_judgment", ""),
                                       "verdicts": verdicts})
                c["labels"].update(verdicts)
                c.pop("candidates", None)
                run_job(f"retrain '{name}'", process_4, name)
                return {"ok": True}
            if action == "train":                   # retry P4 after a failed round
                run_job(f"train '{name}'", process_4, name)
                return {"ok": True}
            if action == "analyze":                 # P5 tools
                process_5(name, float(b.get("threshold", 0.5)))
                return {"ok": True}
            if action == "diagnosis":               # P5 [human evaluate]
                c["diagnosis"] = b["diagnosis"]
                save()
                return {"ok": True}
            if action == "compare":                 # P6 [human specify] -> model_3 ...
                model = b["comparison_model"].get("model", "").strip()
                if not model:
                    raise ValueError("choose a comparison model")
                if "analysis" not in c:
                    raise ValueError("run the concept analysis first")
                run_job(f"compare '{name}'", process_6, name, {"model": model})
                return {"ok": True}
            if action == "comparison_judgment":     # P6 [human evaluate]
                c["comparison"]["judgment"] = b["comparison_judgment"]
                save()
                return {"ok": True}
            if action == "delete":
                del S["concepts"][name]
                save()
                return {"ok": True}
        raise KeyError(f"unknown route {path}")


def main():
    load()
    if not os.path.isdir(pipeline.DATASET):
        sys.path.insert(0, os.path.join(ROOT, "scripts"))
        import make_dataset
        make_dataset.main(out=pipeline.DATASET)
    print(f"System X on http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
