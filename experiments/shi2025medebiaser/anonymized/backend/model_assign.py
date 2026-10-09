"""[model assign]: the model labels images, conditioned on the trained numeric model r10.

Input state: the image set to label, r6 (config: task description) and r10 (priors + grids).
Output: r11 / r18, a label table with one row per image: label, confidence, evidence cells.
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

from .model_provider import call_model

BATCH = 6
WORKERS = 4
RETRIES = 1


def build_prompt(task: str, model: dict, batch: list[tuple[str, str]]) -> str:
    g = model["grid"]
    lines = [
        "You are the image classifier in an interactive model-refinement tool.",
        f"Task: {task}",
        f"Allowed labels (use exactly one of these strings): {json.dumps(model['classes'])}",
        f"Each image is divided into a {g}x{g} grid; row 0 is the top, column 0 is the left.",
        "",
        "Trained model parameters you must take into account:",
        "Class prior probabilities: " + ", ".join(f"{c}={p:.2f}" for c, p in model["priors"].items()),
        "Evidence-attention maps (0..1, higher = region where evidence for that class is located,",
        "learned from training images and from human region annotations; base your decision on",
        "the content inside high-attention regions and ignore content elsewhere):",
    ]
    for c in model["classes"]:
        lines.append(f"  {c}:")
        for row in model["grids"][c]:
            lines.append("    " + " ".join(f"{v:.2f}" for v in row))
    lines += [
        "",
        "Use the Read tool to look at each of these image files:",
        *[f"  - id {key}: {path}" for key, path in batch],
        "",
        "For each image give the label, your confidence (0..1), and the grid cells [row, col] that",
        "contain the evidence you used (1 to 8 cells).",
        'Reply with ONLY a JSON array, no prose: [{"id": "<id>", "label": "<label>", "confidence": 0.0, "cells": [[r, c]]}]',
    ]
    return "\n".join(lines)


def parse_reply(text: str, ids: list[str], classes: list[str], grid: int) -> dict[str, dict]:
    """Validate the model output: known ids, label from the class set, cells inside the grid."""
    m = re.search(r"\[.*\]", text, re.S)
    if not m:
        return {}
    try:
        items = json.loads(m.group(0))
    except json.JSONDecodeError:
        return {}
    lookup = {c.lower(): c for c in classes}
    out: dict[str, dict] = {}
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        key = str(it.get("id", ""))
        label = lookup.get(str(it.get("label", "")).strip().lower())
        if key not in ids or label is None:
            continue
        try:
            conf = min(1.0, max(0.0, float(it.get("confidence", 0.5))))
        except (TypeError, ValueError):
            conf = 0.5
        cells = []
        for cell in it.get("cells", []) or []:
            if isinstance(cell, (list, tuple)) and len(cell) == 2:
                try:
                    r, c = int(cell[0]), int(cell[1])
                except (TypeError, ValueError):
                    continue
                if 0 <= r < grid and 0 <= c < grid and [r, c] not in cells:
                    cells.append([r, c])
        out[key] = {"label": label, "confidence": round(conf, 3), "cells": cells[:12]}
    return out


def assign_labels(files: list[str], blind_path: Callable[[str], str], task: str, model: dict) -> list[dict]:
    """Label every file; batches run in parallel. Files whose output stays invalid get label '?'."""
    keyed = [(f"img{i}", f) for i, f in enumerate(files)]
    batches = [keyed[i : i + BATCH] for i in range(0, len(keyed), BATCH)]

    def run(batch: list[tuple[str, str]]) -> dict[str, dict]:
        ids = [k for k, _ in batch]
        got: dict[str, dict] = {}
        for _ in range(RETRIES + 1):
            todo = [(k, blind_path(f)) for k, f in batch if k not in got]
            if not todo:
                break
            try:
                reply = call_model(build_prompt(task, model, todo), [p for _, p in todo])
            except Exception as exc:  # noqa: BLE001 - surface as invalid rows, retry once
                print("model call failed:", exc)
                continue
            got.update(parse_reply(reply, ids, model["classes"], model["grid"]))
        return got

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        results: dict[str, dict] = {}
        for part in pool.map(run, batches):
            results.update(part)
    preds = []
    for key, f in keyed:
        r = results.get(key)
        if r is None:
            preds.append({"filename": f, "label": "?", "confidence": 0.0, "cells": [], "invalid": True})
        else:
            preds.append({"filename": f, **r, "invalid": False})
    return preds
