"""The single language-model provider function.

Every language-model step (model_1, model_2, model_4) goes through `call_model`.
Swap the provider by replacing `_claude_cli` (or setting CI_PROVIDER=fake for tests).
"""
from __future__ import annotations

import json
import os
import subprocess
from typing import Any, Callable

ModelFn = Callable[[str, str, dict, str], dict]


class ModelError(RuntimeError):
    pass


def _claude_cli(system: str, prompt: str, schema: dict, model: str) -> dict:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [
        "claude", "-p", prompt,
        "--output-format", "json",
        "--system-prompt", system,
        "--json-schema", json.dumps(schema),
        "--tools", "",
        "--no-session-persistence",
    ]
    if model:
        cmd += ["--model", model]
    try:
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired as e:
        raise ModelError("model call timed out") from e
    if proc.returncode != 0:
        raise ModelError(f"claude CLI failed ({proc.returncode}): {proc.stderr[-500:] or proc.stdout[-500:]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"could not parse CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"model error: {envelope.get('result')}")
    out = envelope.get("structured_output")
    if out is None:
        text = (envelope.get("result") or "").strip()
        if text.startswith("```"):
            text = text.strip("`").split("\n", 1)[-1]
        try:
            out = json.loads(text)
        except json.JSONDecodeError as e:
            raise ModelError(f"model did not return JSON: {text[:300]}") from e
    if not isinstance(out, dict):
        raise ModelError("model output is not a JSON object")
    return out


_provider: ModelFn = _claude_cli


def set_provider(fn: ModelFn) -> None:
    """Replace the provider (used by tests and to swap in another API)."""
    global _provider
    _provider = fn


def call_model(system: str, prompt: str, schema: dict, model: str = "", retries: int = 1) -> dict[str, Any]:
    """Call a language model and return a JSON object that matches `schema` (validated by callers)."""
    last: Exception | None = None
    for _ in range(retries + 1):
        try:
            return _provider(system, prompt, schema, model)
        except ModelError as e:
            last = e
    raise last  # type: ignore[misc]
