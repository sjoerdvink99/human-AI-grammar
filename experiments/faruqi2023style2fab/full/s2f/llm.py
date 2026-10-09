"""The single model-provider boundary. Swap call_model() to change provider.

Default provider: the locally installed Claude Code CLI in print mode with JSON output,
started with the CLAUDECODE environment variable removed and all built-in tools disabled."""
from __future__ import annotations

import json
import os
import re
import subprocess

MODEL_TIMEOUT_S = int(os.environ.get("S2F_MODEL_TIMEOUT", "240"))


class ModelError(RuntimeError):
    pass


def call_model(prompt: str, system: str | None = None, timeout: int = MODEL_TIMEOUT_S) -> str:
    """Send one prompt, return the model's text reply."""
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = ["claude", "-p", prompt, "--output-format", "json", "--tools", ""]
    if system:
        cmd += ["--system-prompt", system]
    if os.environ.get("S2F_MODEL"):
        cmd += ["--model", os.environ["S2F_MODEL"]]
    try:
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=timeout,
                              stdin=subprocess.DEVNULL, cwd=os.path.dirname(__file__))
    except FileNotFoundError as e:
        raise ModelError("claude CLI not found on PATH") from e
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"model call timed out after {timeout}s") from e
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"unparseable CLI output: {proc.stdout[:300]} {proc.stderr[:300]}") from e
    if out.get("is_error"):
        raise ModelError(f"model error: {out.get('result')}")
    return out.get("result", "")


def extract_json(text: str) -> dict:
    """Pull the first JSON object out of a reply (tolerates code fences and prose)."""
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    candidate = m.group(1) if m else text[text.find("{"): text.rfind("}") + 1]
    if not candidate:
        raise ModelError("reply contained no JSON object")
    try:
        return json.loads(candidate)
    except json.JSONDecodeError as e:
        raise ModelError(f"invalid JSON in reply: {e}") from e
