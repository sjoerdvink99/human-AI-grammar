"""Single entry point for every model call (model_1, model_2).

Swap the provider by replacing `complete_json`. The default provider runs the
locally installed Claude Code CLI: `claude -p --output-format json`, started
with the CLAUDECODE environment variable removed.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from typing import Any

CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL", "sonnet")
TIMEOUT_S = int(os.environ.get("CLAUDE_TIMEOUT", "300"))


class LLMError(RuntimeError):
    pass


def _extract_json(text: str) -> Any:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
        if start < 0:
            raise LLMError(f"model returned no JSON: {text[:200]!r}")
        end = max(text.rfind("}"), text.rfind("]"))
        return json.loads(text[start : end + 1])


def complete_json(prompt: str, *, system: str | None = None, retries: int = 2) -> Any:
    """Send `prompt` to the model and return the parsed JSON it answers with."""
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [CLAUDE_BIN, "-p", prompt, "--output-format", "json", "--model", CLAUDE_MODEL]
    if system:
        cmd += ["--system-prompt", system]
    last: Exception | None = None
    for _ in range(retries + 1):
        try:
            # neutral cwd so no project context is picked up
            with tempfile.TemporaryDirectory() as cwd:
                proc = subprocess.run(
                    cmd, env=env, cwd=cwd, capture_output=True, text=True, timeout=TIMEOUT_S
                )
            if proc.returncode != 0:
                raise LLMError(f"claude exited {proc.returncode}: {proc.stderr[:500] or proc.stdout[:500]}")
            envelope = json.loads(proc.stdout)
            if envelope.get("is_error"):
                raise LLMError(f"claude error: {envelope.get('result')}")
            return _extract_json(envelope["result"])
        except (LLMError, json.JSONDecodeError, subprocess.TimeoutExpired, KeyError) as e:
            last = e
    raise LLMError(str(last))
