"""HTTP API + static frontend.

Run: .venv/bin/uvicorn server.app:app --port 8000
"""
from __future__ import annotations

import shutil
import tempfile
import threading
import time
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import evidence, pipeline, recommend, store

ROOT = Path(__file__).resolve().parent.parent
app = FastAPI(title="System X")

PUBLIC_KEYS = ["id", "name", "status", "stage", "progress", "error", "warnings", "scan",
               "criteria", "mitosis_scores", "recommendations", "active_version",
               "verbal_explanations", "judgments"]


def _load(case_id: str) -> dict:
    try:
        return store.load(case_id)
    except KeyError:
        raise HTTPException(404, "case not found")


def _start(case_id: str) -> None:
    threading.Thread(target=lambda: _safe_run(case_id), daemon=True).start()


def _safe_run(case_id: str) -> None:
    try:
        pipeline.run_analysis(case_id)
    except Exception:
        pass  # error already recorded in state


@app.get("/api/cases")
def cases():
    return store.list_cases()


def _create_case(src: Path, name: str) -> dict:
    cid = store.new_case()
    store.save(cid, {"id": cid, "name": name, "status": "queued", "stage": "queued", "progress": 0,
                     "created": time.time(), "judgments": {}})
    try:
        scan = pipeline.save_scan(cid, src)
    except Exception as e:
        shutil.rmtree(store.case_dir(cid), ignore_errors=True)
        raise HTTPException(400, f"not a readable image: {e}")
    store.update(cid, scan=scan)
    _start(cid)
    return {"id": cid}


@app.post("/api/cases")
async def upload(file: UploadFile = File(...)):
    """scan_1 enters the system; process 1 starts immediately."""
    with tempfile.NamedTemporaryFile(delete=False, suffix=Path(file.filename or "x").suffix) as tmp:
        shutil.copyfileobj(file.file, tmp)
    try:
        return _create_case(Path(tmp.name), file.filename or "scan")
    finally:
        Path(tmp.name).unlink(missing_ok=True)


@app.post("/api/cases/sample")
def sample():
    p = ROOT / "samples" / "sample_scan.png"
    if not p.exists():
        raise HTTPException(404, "run scripts/make_sample.py first")
    return _create_case(p, "synthetic sample")


@app.get("/api/cases/{case_id}")
def get_case(case_id: str):
    s = _load(case_id)
    return {k: s.get(k) for k in PUBLIC_KEYS}


@app.post("/api/cases/{case_id}/rerun")
def rerun(case_id: str):
    s = _load(case_id)
    if s.get("status") == "running":
        raise HTTPException(409, "already running")
    store.update(case_id, status="queued", error=None, progress=0)
    _start(case_id)
    return {"ok": True}


@app.get("/api/cases/{case_id}/scan.png")
def scan_png(case_id: str):
    _load(case_id)
    return FileResponse(store.case_dir(case_id) / "scan.png")


# ---- process 3: [human evaluate] -> mitosis_judgment ---------------------------
class Judgment(BaseModel):
    cell_id: str
    judgment: str | None  # mitotic | not_mitotic | unsure | None (clear)


@app.post("/api/cases/{case_id}/judgments")
def judge(case_id: str, j: Judgment):
    if j.judgment not in ("mitotic", "not_mitotic", "unsure", None):
        raise HTTPException(400, "judgment must be mitotic, not_mitotic or unsure")
    s = _load(case_id)
    if not any(m["cell_id"] == j.cell_id for m in s.get("mitosis_scores") or []):
        raise HTTPException(404, "unknown cell")
    judgments = s.get("judgments", {})
    if j.judgment is None:
        judgments.pop(j.cell_id, None)
    else:
        judgments[j.cell_id] = {"judgment": j.judgment, "at": time.time()}
    store.update(case_id, judgments=judgments)
    return judgments


# ---- process 4: [tool compose] -> evidence_card --------------------------------
@app.get("/api/cases/{case_id}/evidence")
def get_evidence(case_id: str, cell_id: str, request: str):
    _load(case_id)
    try:
        return evidence.compose_evidence(case_id, cell_id, request)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except KeyError:
        raise HTTPException(404, "unknown cell")


# ---- process 5: [human specify] -> [tool select] -> [tool rank] ----------------
@app.post("/api/cases/{case_id}/settings")
def apply_settings(case_id: str, body: dict):
    s = _load(case_id)
    if s.get("status") != "done":
        raise HTTPException(409, "analysis not finished")
    try:
        settings = recommend.Settings.from_dict(body)
    except (ValueError, TypeError) as e:
        raise HTTPException(400, str(e))
    recs = s["recommendations"]
    if settings.to_dict() == recs["1"]["settings"]:
        version = "1"  # identical to defaults: reuse v1 unchanged
    else:
        version = "2"  # v1 (defaults) is kept for comparison / reset; v2 is the user's settings
        recs[version] = pipeline.recommend_version(s["criteria"], s["mitosis_scores"], settings)
    store.update(case_id, recommendations=recs, active_version=version)
    return {"active_version": version}


@app.get("/api/defaults")
def defaults():
    return {"settings": recommend.Settings().to_dict(), "evidence_requests": evidence.EVIDENCE_REQUESTS}


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")
