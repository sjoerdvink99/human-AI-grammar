"""Single entry point for every LLM call, so the provider can be swapped.

Default provider: the locally installed Claude Code CLI (`claude -p ... --output-format json`),
started with the CLAUDECODE environment variable removed.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from typing import Any

CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL")  # e.g. "haiku"; None = CLI default
TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT_S", "180"))


class ModelError(RuntimeError):
    pass


def call_model(prompt: str, system: str | None = None) -> str:
    """Send a prompt to the model and return its text reply."""
    cmd = [CLAUDE_BIN, "-p", prompt, "--output-format", "json"]
    if system:
        cmd += ["--append-system-prompt", system]
    if CLAUDE_MODEL:
        cmd += ["--model", CLAUDE_MODEL]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=TIMEOUT_S, env=env,
                              stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise ModelError(f"model call failed: {e}") from e
    if proc.returncode != 0:
        raise ModelError(f"claude exited {proc.returncode}: {proc.stderr.strip()[:400]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"unparseable CLI output: {proc.stdout[:400]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"model error: {envelope.get('result')}")
    return str(envelope.get("result", ""))


def call_model_json(prompt: str, system: str | None = None) -> Any:
    """Call the model and parse the first JSON object in its reply."""
    text = call_model(prompt, system)
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    candidate = fenced.group(1) if fenced else text[text.find("{"): text.rfind("}") + 1]
    try:
        return json.loads(candidate)
    except json.JSONDecodeError as e:
        raise ModelError(f"model reply is not JSON: {text[:400]}") from e
