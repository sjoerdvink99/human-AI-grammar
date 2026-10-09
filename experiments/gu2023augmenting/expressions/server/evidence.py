"""Process 4: selected_cell + scan + mitosis_scores + evidence_request -> [tool compose] -> evidence_card.

An evidence card is multimodal: image crops, numbers and a short text, composed
deterministically from what the pipeline already produced (no model call).
"""
from __future__ import annotations

import base64
import io
from functools import lru_cache

from PIL import Image, ImageDraw

from . import store

EVIDENCE_REQUESTS = {
    "confidence": "Model confidence",
    "context": "Surrounding tissue",
    "comparison": "Compare with other candidates",
    "field": "Field criteria",
}


@lru_cache(maxsize=4)
def _scan(case_id: str) -> Image.Image:
    return Image.open(store.case_dir(case_id) / "scan.png").convert("RGB")


def _crop(case_id: str, x: int, y: int, half: int, out: int, marks=()) -> str:
    img = _scan(case_id)
    box = (x - half, y - half, x + half, y + half)
    c = Image.new("RGB", (2 * half, 2 * half), (240, 240, 240))
    c.paste(img.crop(box), (0, 0))
    c = c.resize((out, out), Image.LANCZOS)
    d = ImageDraw.Draw(c)
    f = out / (2 * half)
    for mx, my, color in marks:
        cx, cy = (mx - x + half) * f, (my - y + half) * f
        r = max(6, 14 * f)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=2)
    buf = io.BytesIO()
    c.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def compose_evidence(case_id: str, cell_id: str, request: str) -> dict:
    if request not in EVIDENCE_REQUESTS:
        raise ValueError(f"unknown evidence request {request!r}")
    state = store.load(case_id)
    scores = state.get("mitosis_scores") or []
    cell = next((m for m in scores if m["cell_id"] == cell_id), None)
    if cell is None:
        raise KeyError(cell_id)
    judgments = state.get("judgments", {})
    card = {"request": request, "title": EVIDENCE_REQUESTS[request], "cell_id": cell_id,
            "images": [], "facts": [], "histogram": None, "text": ""}
    all_s = [m["score"] for m in scores]
    pct = round(100 * sum(1 for s in all_s if s < cell["score"]) / max(len(all_s), 1))

    if request == "confidence":
        bins = [0] * 10
        for s in all_s:
            bins[min(9, int(s * 10))] += 1
        card["histogram"] = {"bins": bins, "marked": min(9, int(cell["score"] * 10))}
        card["images"].append({"src": _crop(case_id, cell["x"], cell["y"], 40, 200), "caption": "candidate"})
        card["facts"] = [{"label": "mitosis score (model_3)", "value": f"{cell['score']:.2f}"},
                         {"label": "percentile among all candidates", "value": f"{pct}%"},
                         {"label": "candidates in scan", "value": str(len(all_s))}]
        card["text"] = (f"model_3 scored this figure {cell['score']:.2f}; {pct}% of all "
                        f"{len(all_s)} candidates in the scan scored lower.")
    elif request == "context":
        near = [m for m in scores if m["cell_id"] != cell_id
                and abs(m["x"] - cell["x"]) < 200 and abs(m["y"] - cell["y"]) < 200]
        marks = [(m["x"], m["y"], (255, 170, 0)) for m in near] + [(cell["x"], cell["y"], (0, 200, 255))]
        card["images"].append({"src": _crop(case_id, cell["x"], cell["y"], 200, 360, marks),
                               "caption": "400 px neighbourhood (blue = this candidate, orange = others)"})
        card["facts"] = [{"label": "other candidates within 200 px", "value": str(len(near))},
                         {"label": "their scores", "value": ", ".join(f"{m['score']:.2f}" for m in near[:8]) or "—"}]
        card["text"] = "Wider view of the tissue around the candidate, with nearby candidates marked."
    elif request == "comparison":
        others = sorted((m for m in scores if m["cell_id"] != cell_id),
                        key=lambda m: abs(m["score"] - cell["score"]))[:4]
        confirmed = [m for m in scores if judgments.get(m["cell_id"], {}).get("judgment") == "mitotic"
                     and m["cell_id"] != cell_id][:4]
        card["images"].append({"src": _crop(case_id, cell["x"], cell["y"], 40, 120), "caption": f"this · {cell['score']:.2f}"})
        for m in confirmed:
            card["images"].append({"src": _crop(case_id, m["x"], m["y"], 40, 120),
                                   "caption": f"you judged mitotic · {m['score']:.2f}"})
        for m in others:
            j = judgments.get(m["cell_id"], {}).get("judgment")
            card["images"].append({"src": _crop(case_id, m["x"], m["y"], 40, 120),
                                   "caption": f"similar score · {m['score']:.2f}" + (f" · {j}" if j else "")})
        card["text"] = ("Candidates with the closest model scores" +
                        (", and figures you already confirmed as mitotic." if confirmed else "."))
    else:  # field
        row = next((r for r in state["criteria"]["rows"] if r["tile_id"] == cell["tile_id"]), {})
        ver = state["recommendations"][state.get("active_version", "1")]
        rank = next((r for r in ver["ranks"] if r["level"] == "hpf" and r["id"] == cell["tile_id"]), None)
        card["facts"] = [{"label": k, "value": "—" if v is None else str(v)} for k, v in row.items()
                         if k not in ("x", "y", "w", "h", "row", "col")]
        card["facts"].append({"label": "field rank", "value": f"#{rank['rank']} of {rank['of']}" if rank else "not recommended"})
        card["text"] = f"Criteria of field {cell['tile_id']}, which contains this candidate."
    return card
