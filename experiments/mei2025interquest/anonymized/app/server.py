"""HTTP server: JSON API + static single-page UI.  Run:  python3 -m app.server  [--port 8765]"""
from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from . import jobs, pipeline, seed, store, tools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
MAX_UPLOAD = 200 * 1024 * 1024


def public_state() -> dict:
    st = store.state
    return {
        "source": st["source"], "selected": st["selected"], "profiles": st["profiles"],
        "profiles_version": st["profiles_version"], "kb": st["kb"], "usage": st["usage"],
        "kb_versions": [{k: v[k] for k in ("version", "step", "note", "at")} | {"size": len(v["entries"])}
                        for v in st["kb_versions"]],
        "runs": sorted(({"id": r["id"], "at": r["at"], "r5": r["r5"], "verdict": (r.get("r21") or {}).get("verdict")}
                        for r in st["runs"].values()), key=lambda r: -r["at"]),
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        if "/api/jobs/" not in (args[0] if args else ""):
            super().log_message(fmt, *args)

    # ---------------------------------------------------------------- helpers
    def _json(self, obj, code=200):
        body = json.dumps(obj, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    # ---------------------------------------------------------------- GET
    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/state":
                return self._json(public_state())
            if m := re.fullmatch(r"/api/jobs/(\w+)", path):
                job = jobs.get(m.group(1))
                return self._json(job.to_dict()) if job else self._json({"error": "no such job"}, 404)
            if m := re.fullmatch(r"/api/runs/(\w+)", path):
                run = store.state["runs"].get(m.group(1))
                return self._json(run) if run else self._json({"error": "no such run"}, 404)
            if m := re.fullmatch(r"/api/kb/versions/(\d+)", path):
                v = next((v for v in store.state["kb_versions"] if v["version"] == int(m.group(1))), None)
                return self._json(v) if v else self._json({"error": "no such version"}, 404)
        except Exception as e:
            return self._json({"error": str(e)}, 500)
        return super().do_GET()

    # ---------------------------------------------------------------- POST
    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/source/sample":
                p = os.path.join(store.DATA_DIR, "sample.db")
                if not os.path.exists(p):
                    seed.build(p)
                return self._set_source(p, "sample retail shop (sample.db)")
            if path == "/api/source/upload":
                n = int(self.headers.get("Content-Length") or 0)
                if n <= 0 or n > MAX_UPLOAD:
                    return self._json({"error": "empty or too large upload"}, 400)
                name = re.sub(r"[^\w.\-]", "_", self.headers.get("X-Filename", "upload.db"))[:80]
                p = os.path.join(store.DATA_DIR, "uploads", name)
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "wb") as f:
                    f.write(self.rfile.read(n))
                return self._set_source(p, name)
            body = self._body()
            if path == "/api/p1":
                return self._json(pipeline.run_p1(body.get("tables", [])).to_dict())
            if path == "/api/p2":
                return self._json(pipeline.run_p2(body.get("question", "")).to_dict())
            if path == "/api/p3/start":
                return self._json(pipeline.run_p3_start(body["run_id"]).to_dict())
            if path == "/api/p3/finish":
                return self._json(pipeline.run_p3_finish(body["entry"]).to_dict())
            if path == "/api/p4/start":
                return self._json(pipeline.run_p4_start(body["run_id"]).to_dict())
            if path == "/api/p4/finish":
                return self._json(pipeline.run_p4_finish(body["entry"]).to_dict())
            if path == "/api/p5":
                return self._json(pipeline.run_p5(body["run_id"], body.get("feedback", {})).to_dict())
            if path == "/api/kb/revert":
                store.revert_kb(int(body["version"]))
                return self._json(public_state())
            if path == "/api/reset":
                store.reset()
                return self._json(public_state())
        except (ValueError, KeyError, sqlite3.Error) as e:
            return self._json({"error": str(e)}, 400)
        except Exception as e:
            return self._json({"error": str(e)}, 500)
        return self._json({"error": "not found"}, 404)

    def _set_source(self, path: str, name: str):
        try:
            src = tools.open_source(path, name)
        except (sqlite3.Error, ValueError) as e:
            return self._json({"error": f"not a usable SQLite database: {e}"}, 400)
        with store.lock:
            store.state.update(source=src, selected=[], profiles=[], profiles_version=0,
                               kb=[], kb_versions=[], usage={}, runs={})
            store.save()
        return self._json(public_state())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8765)))
    args = ap.parse_args()
    store.load()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"System X running on http://127.0.0.1:{args.port}  (LLM_PROVIDER={os.environ.get('LLM_PROVIDER', 'claude_cli')})")
    srv.serve_forever()


if __name__ == "__main__":
    main()
