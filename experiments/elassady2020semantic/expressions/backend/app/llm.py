"""Model provider. Every model step that needs a language model goes through `call_model`.

The default provider runs the locally installed Claude Code CLI:
    claude -p <prompt> --output-format json
with the CLAUDECODE environment variable removed (so it can start from inside another
Claude Code session). Swap the provider by setting LLM_PROVIDER or replacing `_PROVIDERS`.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from typing import Callable


class ModelError(RuntimeError):
    pass


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            try:
                return json.loads(text[start : end + 1])
            except json.JSONDecodeError as e:
                raise ModelError(f"Model output was not valid JSON: {e}") from e
        raise ModelError("Model output contained no JSON object")


def _claude_cli(prompt: str, timeout: int) -> dict:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = ["claude", "-p", prompt, "--output-format", "json"]
    model = os.environ.get("CLAUDE_MODEL")
    if model:
        cmd += ["--model", model]
    try:
        # Run in an empty temp dir so no project context is picked up.
        with tempfile.TemporaryDirectory() as cwd:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env, cwd=cwd)
    except FileNotFoundError as e:
        raise ModelError("The `claude` CLI was not found on PATH") from e
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"The model call timed out after {timeout}s") from e
    if proc.returncode != 0 and not proc.stdout:
        raise ModelError(f"claude exited with {proc.returncode}: {proc.stderr[-500:]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"Unexpected CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"Model error: {envelope.get('result')}")
    return _extract_json(str(envelope.get("result", "")))


_PROVIDERS: dict[str, Callable[[str, int], dict]] = {"claude-cli": _claude_cli}


def call_model(prompt: str, timeout: int = 300) -> dict:
    """Send one prompt to the configured model and return its JSON answer as a dict."""
    provider = _PROVIDERS[os.environ.get("LLM_PROVIDER", "claude-cli")]
    return provider(prompt, timeout)
