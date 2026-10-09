"""Single entry point for every model step (model_1, model_2, model_3).

Swap the provider by replacing `run_model` (or setting `set_provider`).
The default provider calls the locally installed Claude Code CLI:
    claude -p <prompt> --output-format json
started with the CLAUDECODE environment variable removed.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path
from typing import Callable, Sequence

# Optional per-role model override, e.g. MODEL_1=claude-sonnet-5-5
ROLE_ENV = {"model_1": "MODEL_1", "model_2": "MODEL_2", "model_3": "MODEL_3"}
TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT", "300"))


class ModelError(RuntimeError):
    pass


def _claude_cli(role: str, prompt: str, images: Sequence[Path]) -> str:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    full_prompt = prompt
    cmd = ["claude", "-p"]
    if images:
        dirs = sorted({str(Path(p).resolve().parent) for p in images})
        listing = "\n".join(f"- {Path(p).resolve()}" for p in images)
        full_prompt = (
            "Use the Read tool to look at these image file(s) first:\n"
            f"{listing}\n\n{prompt}"
        )
        cmd += ["--allowedTools", "Read"]
        for d in dirs:
            cmd += ["--add-dir", d]
    model = os.environ.get(ROLE_ENV.get(role, ""), "")
    if model:
        cmd += ["--model", model]
    cmd += ["--output-format", "json", full_prompt]
    try:
        proc = subprocess.run(
            cmd, env=env, capture_output=True, text=True, timeout=TIMEOUT_S, stdin=subprocess.DEVNULL
        )
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"{role}: model call timed out") from e
    if proc.returncode != 0:
        raise ModelError(f"{role}: claude exited {proc.returncode}: {proc.stderr[-500:]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"{role}: unparseable CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"{role}: {envelope.get('result')}")
    return str(envelope.get("result", ""))


Provider = Callable[[str, str, Sequence[Path]], str]
_provider: Provider = _claude_cli


def set_provider(p: Provider) -> None:
    global _provider
    _provider = p


def run_model(role: str, prompt: str, images: Sequence[Path] = (), expect_json: bool = True, retries: int = 1):
    """Run one model step. Returns parsed JSON (expect_json) or raw text."""
    last: Exception | None = None
    for _ in range(retries + 1):
        text = _provider(role, prompt, list(images))
        if not expect_json:
            return text
        try:
            return extract_json(text)
        except ValueError as e:
            last = e
    raise ModelError(f"{role}: model did not return valid JSON ({last})")


def extract_json(text: str):
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    for open_c, close_c in (("{", "}"), ("[", "]")):
        s, e = text.find(open_c), text.rfind(close_c)
        if s != -1 and e > s:
            try:
                return json.loads(text[s : e + 1])
            except json.JSONDecodeError:
                continue
    raise ValueError(f"no JSON in: {text[:200]}")
