"""The single boundary for every `[model …]` step.

`assign()` implements `[model assign]` (predictions_1, updated_predictions_1). The design's model is a CNN
classifier, so the default provider is the trained CNN. A `claude` provider (local Claude Code CLI) is
provided so the model can be swapped, selectable with MODEL_PROVIDER=claude; Grad-CAM heatmaps always come
from the CNN because they need its gradients.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import models

PROVIDER = os.environ.get("MODEL_PROVIDER", "cnn")


def call_claude(prompt: str, extra_args: list[str] | None = None, timeout: int = 180) -> str:
    """Run the local Claude Code CLI non-interactively and return the `result` text."""
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = ["claude", "-p", prompt, "--output-format", "json", *(extra_args or [])]
    out = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=timeout)
    if out.returncode != 0:
        raise RuntimeError(f"claude CLI failed: {out.stderr.strip()[:500]}")
    data = json.loads(out.stdout)
    if data.get("is_error"):
        raise RuntimeError(f"claude CLI error: {data.get('result')}")
    return data.get("result", "")


def _claude_assign_one(path: Path, label_names: list[str]) -> list[float]:
    prompt = (
        "You are a multi-label medical image classifier. Read the image file at "
        f"{path} and estimate, for each of these findings, the probability (0 to 1) that it is present: "
        f"{', '.join(label_names)}. Respond with only a JSON object mapping each finding name to a number, "
        "no other text."
    )
    text = call_claude(prompt, ["--allowedTools", "Read", "--add-dir", str(path.parent)])
    m = re.search(r"\{.*\}", text, re.S)
    obj = json.loads(m.group(0)) if m else {}
    # validate: one probability in [0,1] per known label
    return [float(min(1.0, max(0.0, float(obj.get(l, 0.0))))) for l in label_names]


def assign(model: "models.CamNet", cache: "models.ImageCache", ids: list[str], label_names: list[str]) -> np.ndarray:
    """[model assign]: predicted probability per image and label, shape (len(ids), len(label_names))."""
    if PROVIDER == "claude":
        with ThreadPoolExecutor(max_workers=4) as ex:
            rows = list(ex.map(lambda i: _claude_assign_one(cache.root / i, label_names), ids))
        return np.array(rows, dtype=np.float32)
    return models.predict_probs(model, cache, ids)
