"""The single model entry point. Swap the provider by reimplementing `call_model`.

Current provider: the locally installed Claude Code CLI, called as
`claude -p <prompt> --output-format json` with CLAUDECODE removed from the environment.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from typing import Any

CLAUDE_BIN = os.environ.get("HAI_CLAUDE_BIN", "claude")
MODEL_TIMEOUT = int(os.environ.get("HAI_MODEL_TIMEOUT", "300"))


class ModelError(RuntimeError):
    pass


def _extract_json(text: str) -> Any:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    # fall back to the outermost {...} or [...]
    for open_c, close_c in (("{", "}"), ("[", "]")):
        start, end = text.find(open_c), text.rfind(close_c)
        if start != -1 and end > start:
            try:
                return json.loads(text[start : end + 1])
            except json.JSONDecodeError:
                continue
    raise ModelError(f"Model did not return valid JSON:\n{text[:800]}")


def call_model(prompt: str, *, images: list[str] | None = None, system: str | None = None,
               expect_json: bool = True) -> Any:
    """Run one model call. Returns parsed JSON (default) or raw text.

    `images` are absolute file paths the model may look at (read with its Read tool).
    """
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    full = prompt
    if images:
        full += "\n\nImages (open each file with the Read tool and look at it before answering):\n"
        full += "\n".join(f"- {p}" for p in images)
    if expect_json:
        full += "\n\nRespond with ONLY the JSON value, no prose, no markdown fences."
    cmd = [CLAUDE_BIN, "-p", full, "--output-format", "json"]
    if system:
        cmd += ["--append-system-prompt", system]
    if images:
        cmd += ["--allowedTools", "Read"]
        dirs = sorted({os.path.dirname(p) for p in images})
        for d in dirs:
            cmd += ["--add-dir", d]
    else:
        cmd += ["--tools", ""]  # pure text completion, no tool use
    try:
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=MODEL_TIMEOUT,
                              stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired as e:
        raise ModelError("Model call timed out") from e
    if proc.returncode != 0 and not proc.stdout.strip():
        raise ModelError(f"claude CLI failed ({proc.returncode}): {proc.stderr[:800]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"Unexpected CLI output: {proc.stdout[:800]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"Model error: {envelope.get('result')}")
    result = envelope.get("result", "")
    return _extract_json(result) if expect_json else result
