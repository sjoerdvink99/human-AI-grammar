"""HTTP server: static UI + JSON API. Run: python3 server.py [port]"""
from __future__ import annotations

import json
import mimetypes
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

from hai import pipeline as P

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
SAMPLES = os.path.join(ROOT, "sample_data")


def _body_list(body, key):
    items = body.get(key)
    if not isinstance(items, list):
        raise ValueError(f"{key} must be a list")
    items = [str(x).strip() for x in items if str(x).strip()]
    if not items:
        raise ValueError(f"{key} is empty")
    return items


def _text(body, key):
    v = str(body.get(key, "")).strip()
    if not v:
        raise ValueError(f"{key} is empty")
    return v


ROUTES = {
    "/api/dataset": lambda b: P.set_dataset(b.get("name", "dataset.csv"), b["csv"]),
    "/api/sample": lambda b: P.set_dataset(b["name"], open(os.path.join(SAMPLES, os.path.basename(b["name"]))).read()),
    "/api/graph": lambda b: P.human_set_graph(b["graph"], b.get("requirements")),          # P1 / P6 human
    "/api/generate": lambda b: P.p2_generate_pipeline(),                                    # P2 (+P3)
    "/api/run": lambda b: P.execute_and_repair(),                                           # tool_1 (+P3)
    "/api/ask": lambda b: P.p4_ask(_text(b, "question")),                                   # P4
    "/api/edit": lambda b: P.p5_edit(_text(b, "edit_request")),                             # P5
    "/api/sync": lambda b: P.p6_sync(),                                                     # P6
    "/api/checks": lambda b: P.p7_checks(_body_list(b, "checks")),                          # P7
    "/api/checks/fix": lambda b: P.p7_fix(_text(b, "fix_request")),                         # P7
    "/api/tests": lambda b: P.p8_tests(_body_list(b, "test_cases")),                        # P8
    "/api/visual": lambda b: P.p9_visual(_text(b, "visual_check")),                         # P9
    "/api/reset": lambda b: P.STATE.update(P.empty_state()),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("%s\n" % (fmt % args))

    def _send(self, code, payload, ctype="application/json"):
        data = payload if isinstance(payload, bytes) else json.dumps(payload, default=str).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _file(self, base, rel):
        path = os.path.realpath(os.path.join(base, rel))
        if not path.startswith(os.path.realpath(base)) or not os.path.isfile(path):
            return self._send(404, {"error": "not found"})
        with open(path, "rb") as fh:
            self._send(200, fh.read(), mimetypes.guess_type(path)[0] or "application/octet-stream")

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path == "/api/state":
            return self._send(200, P.STATE)
        if path == "/api/samples":
            return self._send(200, sorted(f for f in os.listdir(SAMPLES) if f.endswith(".csv")))
        if path.startswith("/files/"):
            return self._file(P.DATA_DIR, path[len("/files/"):])
        return self._file(STATIC, "index.html" if path == "/" else path.lstrip("/"))

    def do_POST(self):
        path = urlparse(self.path).path
        fn = ROUTES.get(path)
        if not fn:
            return self._send(404, {"error": "unknown route"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
            with P.LOCK:
                result = fn(body)
                P.save()
                self._send(200, {"ok": True, "result": result if path not in ("/api/graph", "/api/reset") else None,
                                 "state": P.STATE})
        except Exception as e:
            traceback.print_exc()
            with P.LOCK:
                P.log("error", str(e)[:300])
                P.save()
            self._send(400, {"ok": False, "error": str(e), "state": P.STATE})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT", "8765"))
    P.load()
    print(f"System X running on http://localhost:{port}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
