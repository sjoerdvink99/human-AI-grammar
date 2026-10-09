"""System X backend: tool_1 (pandas summarizer) and all model operations."""
from __future__ import annotations

import math
import random
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

import prompts
from llm import ModelError, call_model, extract_json
from summarizer import extract_summary, parse_table

app = FastAPI(title="System X")


# ---------- dataset import ----------

@app.post("/api/dataset/parse")
async def dataset_parse(file: UploadFile = File(...)):
    try:
        rows = parse_table(await file.read(), file.filename or "data.csv")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Could not parse file: {e}")
    return {"name": Path(file.filename or "dataset").stem, "rows": rows}


def _sample_stocks() -> list[dict]:
    rng = random.Random(7)
    out = []
    params = {"AAPL": (10, 0.025), "MSFT": (30, 0.008), "AMZN": (40, 0.018), "GOOG": (200, 0.012), "IBM": (90, 0.006)}
    for sym, (start, drift) in params.items():
        price = start
        d = date(2000, 1, 1)
        while d <= date(2010, 3, 1):
            if sym == "GOOG" and d < date(2004, 8, 1):
                d = (d.replace(day=28) + timedelta(days=4)).replace(day=1)
                continue
            out.append({"symbol": sym, "date": d.isoformat(), "price": round(price, 2)})
            price = max(1.0, price * (1 + drift + rng.gauss(0, 0.08)))
            d = (d.replace(day=28) + timedelta(days=4)).replace(day=1)
    return out


def _sample_weather() -> list[dict]:
    rng = random.Random(3)
    out = []
    cities = {"Seattle": (11, 7, 0.45), "New York": (13, 11, 0.3), "Phoenix": (24, 9, 0.08)}
    d = date(2023, 1, 1)
    while d < date(2024, 1, 1):
        for city, (mean, amp, p_rain) in cities.items():
            season = -math.cos((d.timetuple().tm_yday - 15) / 365 * 2 * math.pi)
            t = mean + amp * season + rng.gauss(0, 3)
            rain = round(rng.expovariate(1 / 6), 1) if rng.random() < p_rain else 0.0
            weather = "rain" if rain > 0 else rng.choice(["sun", "sun", "cloudy", "fog"])
            out.append({"date": d.isoformat(), "city": city, "temp_max": round(t + 4, 1),
                        "temp_min": round(t - 4, 1), "precipitation": rain, "weather": weather})
        d += timedelta(days=3)
    return out


SAMPLES = {"stocks": _sample_stocks, "weather": _sample_weather}


@app.get("/api/samples/{name}")
def sample(name: str):
    if name not in SAMPLES:
        raise HTTPException(404, "unknown sample")
    return {"name": name, "rows": SAMPLES[name]()}


# ---------- process 1: summarize dataset ----------

class ExtractReq(BaseModel):
    rows: list[dict[str, Any]]
    name: str = "dataset"


@app.post("/api/summary/extract")
def summary_extract(req: ExtractReq):
    """[tool_1 extract] dataset_1 -> data_summary_1"""
    if not req.rows:
        raise HTTPException(400, "dataset is empty")
    return extract_summary(req.rows, req.name)


class ExpandReq(BaseModel):
    summary: dict[str, Any]


class FieldEnrichment(BaseModel):
    name: str
    description: str
    semantic_type: str


class Enrichment(BaseModel):
    dataset_description: str
    fields: list[FieldEnrichment]


def _model_call(prompt: str, system: str, session_id: str | None = None):
    try:
        return call_model(prompt, system, session_id)
    except ModelError as e:
        raise HTTPException(502, str(e))


@app.post("/api/summary/expand")
async def summary_expand(req: ExpandReq):
    """[model expand]~ data_summary_1 -> data_summary_2"""
    summary = req.summary
    names = {f["name"] for f in summary["fields"]}
    last_err = ""
    for _ in range(2):
        reply = await run_in_threadpool(_model_call, prompts.expand_summary_prompt(summary), prompts.SUMMARY_SYSTEM)
        try:
            enr = Enrichment.model_validate(extract_json(reply.text))
        except (ModelError, ValidationError) as e:
            last_err = str(e)
            continue
        by_name = {f.name: f for f in enr.fields if f.name in names}  # drop invented fields
        fields = []
        for f in summary["fields"]:
            e = by_name.get(f["name"])
            fields.append({**f, "description": e.description if e else "",
                           "semantic_type": e.semantic_type if e else f.get("dtype", "")})
        return {**summary, "dataset_description": enr.dataset_description, "fields": fields}
    raise HTTPException(502, f"model returned an invalid summary enrichment: {last_err}")


# ---------- processes 2, 4, 6, 7: chart specification ----------

_FENCE = re.compile(r"```(?:json)?\s*\n(.*?)```", re.S)


def _spec_text(text: str) -> str:
    """Strip code fences; JSON parsing itself is left to tool_2 so parse errors can be repaired."""
    m = _FENCE.search(text)
    return (m.group(1) if m else text).strip()


class GenerateReq(BaseModel):
    summary: dict[str, Any]
    chart_prompt: str = Field(min_length=1)


@app.post("/api/chart/generate")
async def chart_generate(req: GenerateReq):
    """[model generate]~ data_summary_2 + chart_prompt_1 -> chart_spec_1 (also used by process 7 retry)"""
    reply = await run_in_threadpool(_model_call, prompts.generate_chart_prompt(req.summary, req.chart_prompt),
                                    prompts.CHART_SYSTEM)
    return {"spec_text": _spec_text(reply.text), "session_id": reply.session_id}


class ModifyReq(BaseModel):
    summary: dict[str, Any]
    spec: dict[str, Any]
    context: dict[str, Any]
    edit_prompt: str = Field(min_length=1)


@app.post("/api/chart/modify")
async def chart_modify(req: ModifyReq):
    """[model modify]~ chart_spec_1 + chart_context_1 + edit_prompt_1 -> chart_spec_2"""
    reply = await run_in_threadpool(
        _model_call, prompts.modify_chart_prompt(req.summary, req.spec, req.context, req.edit_prompt),
        prompts.CHART_SYSTEM)
    return {"spec_text": _spec_text(reply.text), "session_id": reply.session_id}


class RepairReq(BaseModel):
    session_id: str
    error: str


@app.post("/api/chart/repair")
async def chart_repair(req: RepairReq):
    """Process 6 [model modify]~ chart_error_1 -> repaired_chart_spec_1, in the same conversation context."""
    reply = await run_in_threadpool(_model_call, prompts.repair_prompt(req.error), prompts.CHART_SYSTEM,
                                    req.session_id)
    return {"spec_text": _spec_text(reply.text), "session_id": reply.session_id}


# ---------- processes 4, 5: widget synthesis ----------

class WidgetReq(BaseModel):
    mode: Literal["edit", "request"]
    summary: dict[str, Any]
    spec: dict[str, Any]
    context: dict[str, Any]
    prompt: str = Field(min_length=1)


class WidgetOut(BaseModel):
    title: str
    html: str = Field(min_length=1)
    callback: str = Field(min_length=1)
    initial_inputs: dict[str, Any] = {}
    kind: Literal["spec", "data"] = "spec"


@app.post("/api/widget/generate")
async def widget_generate(req: WidgetReq):
    """[model generate]~ -> widget_html_1 + widget_callback_1 (mode=edit, process 4)
    or requested_widget_html_1 + requested_widget_callback_1 (mode=request, process 5)."""
    if req.mode == "edit":
        p = prompts.edit_widget_prompt(req.summary, req.context, req.spec, req.prompt)
    else:
        p = prompts.requested_widget_prompt(req.summary, req.spec, req.context, req.prompt)
    last_err = ""
    for _ in range(2):
        reply = await run_in_threadpool(_model_call, p, prompts.WIDGET_SYSTEM)
        try:
            return WidgetOut.model_validate(extract_json(reply.text)).model_dump()
        except (ModelError, ValidationError) as e:
            last_err = str(e)
    raise HTTPException(502, f"model returned an invalid widget: {last_err}")


# ---------- static frontend (production build) ----------

_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _dist.exists():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="frontend")
