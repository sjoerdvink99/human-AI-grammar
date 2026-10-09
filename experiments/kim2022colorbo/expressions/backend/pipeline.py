"""Process 2-4 orchestration: rounds, [model match], [tool_2 select] steps."""
from __future__ import annotations

import colorsys
import itertools
import json
import random
import uuid
from dataclasses import dataclass, field

import numpy as np

import image_tools as it
from color_embedding import ColorEmbedding, color_token, hex_to_rgb
from model_provider import ModelError, call_model_json

REQUEST_MODES = ("harmonious", "contrasting", "calm", "vivid")
MAX_PALETTES = 4


@dataclass
class Round:
    id: str
    request: str
    source: str
    processed: dict
    labels: np.ndarray
    pieces: list
    used_colors: list
    segments: list
    R: float
    suggested_colors: list = field(default_factory=list)
    ai_palettes: list = field(default_factory=list)
    completed: list = field(default_factory=list)  # [{palette, full, overlay}]
    match_source: str = ""
    match_note: str = ""


ROUNDS: dict[str, Round] = {}


# ---------- tool_2 modify -> extract -> compose ----------

def start_round(capture_data_url: str, request: str, source: str) -> Round:
    if request not in REQUEST_MODES:
        raise ValueError(f"request must be one of {REQUEST_MODES}")
    capture = it.decode_data_url(capture_data_url)
    processed = it.preprocess_capture(capture, source)            # [tool_2 modify]
    ex = it.extract_pieces_and_colors(processed)                   # [tool_2 extract]
    segments = it.compose_segments(ex["pieces"], ex["R"])          # [tool_2 compose]
    r = Round(uuid.uuid4().hex[:8], request, source, processed, ex["labels"], ex["pieces"],
              ex["used_colors"], segments, ex["R"])
    ROUNDS[r.id] = r
    return r


# ---------- [model match] ----------

def embedding_candidates(emb: ColorEmbedding, used_hex: list[str], k: int = 28) -> list[dict]:
    """Colour tokens seen in training, scored by embedding similarity to the used colours."""
    seen = [t for t, c in enumerate(emb.counts) if c > 0]
    used_vecs = [emb.vectors[color_token(hex_to_rgb(h))] for h in used_hex]
    scored = []
    for t in seen:
        sim = float(np.mean([emb.vectors[t] @ u for u in used_vecs])) if used_vecs else 0.0
        pop = emb.counts[t] / max(emb.counts)
        scored.append((sim + 0.15 * pop, t))
    scored.sort(reverse=True)
    top = [t for _, t in scored[: k - 6]]
    rest = [t for _, t in scored[k - 6:]]
    rng = random.Random(len(used_hex))
    top += rng.sample(rest, min(6, len(rest)))  # a few far-away tokens for contrast
    out = []
    for t in top:
        hexc = emb.centers[t]
        h, s, v = colorsys.rgb_to_hsv(*(c / 255 for c in hex_to_rgb(hexc)))
        sim = float(np.mean([emb.vectors[t] @ u for u in used_vecs])) if used_vecs else None
        out.append({"hex": hexc, "similarity": None if sim is None else round(sim, 3),
                    "hue": round(h * 360), "saturation": round(s, 2), "value": round(v, 2)})
    return out


MATCH_SYSTEM = (
    "You are the colour-matching component of a mandala colouring assistant. You only choose colours "
    "from the candidate list you are given and you answer with JSON only."
)


def match_prompt(used_colors: list, segments: list, request: str, candidates: list, n: int) -> str:
    seg_summary = [
        {"segment": s["id"], "ring_from_center": s["ring"], "pieces": s["count"], "colour": s["color"] or "uncoloured"}
        for s in segments
    ]
    return f"""A person is colouring a mandala. Match colours to what they have used so far.

Request mode: {request}
  harmonious = colours that sit comfortably with the used colours
  contrasting = colours that make the used colours stand out
  calm = soft, low-saturation colours that fit the used colours
  vivid = saturated, energetic colours that still fit the used colours

Colours already used (hex, number of pieces): {json.dumps(used_colors)}
Segments of the mandala (ring_from_center 0 = centre, 1 = outer edge): {json.dumps(seg_summary)}

Candidate colours from a colour embedding trained on designer palettes. "similarity" is how often the
colour co-occurs with the used colours in the training palettes (higher = more compatible):
{json.dumps(candidates)}

Pick exactly {n} distinct colours from the candidate list (copy the hex values exactly). For each give the
used colour it matches best (or null if nothing is used yet) and a short reason.
Reply with JSON only:
{{"suggested_colors": [{{"hex": "#rrggbb", "matches": "#rrggbb or null", "reason": "..."}}]}}"""


def match_colors(emb: ColorEmbedding, rnd: Round) -> None:
    """[model match]: used_colors + segments + color_embedding -> suggested_colors*."""
    used_hex = [u["hex"] for u in rnd.used_colors]
    candidates = embedding_candidates(emb, used_hex)
    cand_set = {c["hex"] for c in candidates}
    n_open = sum(1 for s in rnd.segments if not s["colored"])
    n = max(3, min(8, n_open + 1))
    suggested: list[dict] = []
    try:
        reply = call_model_json(match_prompt(rnd.used_colors, rnd.segments, rnd.request, candidates, n), MATCH_SYSTEM)
        for item in reply.get("suggested_colors", []):
            hexc = str(item.get("hex", "")).lower()
            if hexc in cand_set and hexc not in {s["hex"] for s in suggested}:  # enforce: only candidates
                suggested.append({"hex": hexc, "matches": item.get("matches"), "reason": str(item.get("reason", ""))[:200]})
        rnd.match_source = "model"
        rnd.match_note = ""
    except ModelError as e:
        rnd.match_source = "embedding fallback"
        rnd.match_note = str(e)[:300]
    for c in candidates:  # top up with embedding ranking if the model returned too few valid colours
        if len(suggested) >= n:
            break
        if c["hex"] not in {s["hex"] for s in suggested}:
            suggested.append({"hex": c["hex"], "matches": None, "reason": "embedding nearest neighbour"})
    rnd.suggested_colors = suggested[:n]


# ---------- [tool_2 select]: suggested_colors* -> ai_palettes* ----------

def _lum(hexc: str) -> float:
    r, g, b = hex_to_rgb(hexc)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def palette_score(emb: ColorEmbedding, used_hex: list[str], assignment: list[tuple[dict, str]]) -> float:
    colours = used_hex + [c for _, c in assignment]
    vecs = [emb.vectors[color_token(hex_to_rgb(c))] for c in colours]
    pair = [float(a @ b) for a, b in itertools.combinations(vecs, 2)] or [0.0]
    contrast = [abs(_lum(a) - _lum(b)) / 255 for (_, a), (_, b) in zip(assignment, assignment[1:])] or [0.0]
    variety = len({c for _, c in assignment}) / max(1, len(assignment))
    return float(np.mean(pair)) + 0.4 * float(np.mean(contrast)) + 0.25 * variety


def select_palettes(emb: ColorEmbedding, rnd: Round) -> None:
    open_segs = [s for s in rnd.segments if not s["colored"]]
    sugg = [s["hex"] for s in rnd.suggested_colors]
    used_hex = [u["hex"] for u in rnd.used_colors]
    rnd.ai_palettes = []
    if not open_segs or not sugg:
        return
    rng = random.Random(rnd.id)
    seen, cands = set(), []
    for _ in range(300):
        k = rng.randint(min(2, len(sugg)), min(len(sugg), 5))
        subset = rng.sample(sugg, k)
        assignment = []
        for i, seg in enumerate(open_segs):
            col = subset[i % k]
            if assignment and assignment[-1][1] == col and k > 1:
                col = subset[(i + 1) % k]
            assignment.append((seg, col))
        key = tuple(c for _, c in assignment)
        if key in seen:
            continue
        seen.add(key)
        cands.append((palette_score(emb, used_hex, assignment), assignment))
    cands.sort(key=lambda x: -x[0])
    chosen: list = []
    for score, a in cands:  # keep palettes that differ visibly
        cols = {c for _, c in a}
        if all(len(cols ^ {c for _, c in b}) >= 2 for _, b in chosen) or not chosen:
            chosen.append((score, a))
        if len(chosen) == MAX_PALETTES:
            break
    rnd.ai_palettes = [
        {"index": i, "score": round(s, 3), "assignment": {str(seg["id"]): c for seg, c in a},
         "colors": list(dict.fromkeys(c for _, c in a))}
        for i, (s, a) in enumerate(chosen)
    ]


# ---------- [tool_2 modify]: fill -> completed_mandalas* ----------

def palette_map(p: dict) -> dict[int, str]:
    return {int(k): v for k, v in p["assignment"].items()}


def complete_mandalas(rnd: Round) -> None:
    rnd.completed = []
    for p in rnd.ai_palettes:
        res = it.fill_segments(rnd.processed, rnd.labels, rnd.segments, palette_map(p))
        rnd.completed.append({"palette": p, **res})


# ---------- Process 3: [tool_2 select] completion ----------

def select_completion(rnd: Round, index: int) -> dict:
    if not 0 <= index < len(rnd.completed):
        raise ValueError("no such completion")
    return rnd.completed[index]


# ---------- Process 4: [tool_2 decompose] + [tool_2 select] layer ----------

def decompose_and_select_layer(rnd: Round, completion_index: int, x: float, y: float) -> dict:
    comp = select_completion(rnd, completion_index)
    pal = palette_map(comp["palette"])
    layers = it.decompose_layers(rnd.labels, rnd.segments, pal)   # [tool_2 decompose]
    pid = it.piece_at(rnd.labels, x, y)
    seg_id = next((s["id"] for s in rnd.segments if pid in s["piece_ids"]), None)
    selected = next((i for i, l in enumerate(layers) if l["segment_id"] == seg_id), None)  # [tool_2 select]
    return {"layers": layers, "selected_index": selected, "segment_id": seg_id}
