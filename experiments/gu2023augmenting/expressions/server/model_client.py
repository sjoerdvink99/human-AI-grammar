"""The single entry point for every model step.

call_model(role, prompt, images) -> dict

Providers:
  claude (default) – runs the local Claude Code CLI: `claude -p --output-format json`
                     with CLAUDECODE removed from the environment. Images are passed as
                     file paths that the CLI reads with its Read tool.
  mock             – deterministic pixel heuristics (tests / offline demos).
Swap providers with MODEL_PROVIDER=<name>; set CLAUDE_MODEL to pick a model.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path
from typing import Callable

TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT", "300"))


class ModelError(RuntimeError):
    pass


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end < 0:
        raise ModelError(f"no JSON object in model output: {text[:200]!r}")
    try:
        return json.loads(text[start : end + 1])
    except json.JSONDecodeError as e:
        raise ModelError(f"invalid JSON from model: {e}: {text[:200]!r}") from e


def _claude(role: str, prompt: str, images: list[Path]) -> dict:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    files = "\n".join(f"- {p}" for p in images)
    full = (
        f"{prompt}\n\nImage files (open each with the Read tool):\n{files}\n\n"
        "Respond with ONLY the JSON object, no prose, no code fences."
    )
    cmd = ["claude", "-p", full, "--output-format", "json", "--allowedTools", "Read"]
    dirs = sorted({str(p.parent) for p in images})
    for d in dirs:
        cmd += ["--add-dir", d]
    if os.environ.get("CLAUDE_MODEL"):
        cmd += ["--model", os.environ["CLAUDE_MODEL"]]
    try:
        proc = subprocess.run(
            cmd, env=env, capture_output=True, text=True, timeout=TIMEOUT_S,
            stdin=subprocess.DEVNULL, cwd=dirs[0] if dirs else None,
        )
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"{role}: claude CLI timed out") from e
    if proc.returncode != 0:
        raise ModelError(f"{role}: claude CLI failed: {proc.stderr[:400] or proc.stdout[:400]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"{role}: unreadable CLI output: {proc.stdout[:200]!r}") from e
    if envelope.get("is_error"):
        raise ModelError(f"{role}: {envelope.get('result')}")
    return _extract_json(envelope.get("result", ""))


def _mock(role: str, prompt: str, images: list[Path]) -> dict:
    from . import mock_models

    return mock_models.run(role, prompt, images)


PROVIDERS: dict[str, Callable[[str, str, list[Path]], dict]] = {
    "claude": _claude,
    "mock": _mock,
}


def call_model(role: str, prompt: str, images: list[Path] | None = None) -> dict:
    """Run one model operation. `role` names the design actor (model_1, model_2, model_3)."""
    provider = os.environ.get("MODEL_PROVIDER", "claude")
    return PROVIDERS[provider](role, prompt, list(images or []))
