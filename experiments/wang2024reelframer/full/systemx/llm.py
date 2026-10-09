"""The single entry point for every model step.

All three model roles in the design (model_1 LLM, model_2 semantic matcher,
model_3 text-to-image) are served by `call_model`. Swap the provider by
replacing `_claude_cli` with another backend that has the same signature.
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile

# Separate configurations per model role in the design.
MODEL_ROLES = {
    "model_1": {"model": os.environ.get("SYSTEMX_MODEL_1", "sonnet"), "timeout": 300},
    "model_2": {"model": os.environ.get("SYSTEMX_MODEL_2", "haiku"), "timeout": 180},
    "model_3": {"model": os.environ.get("SYSTEMX_MODEL_3", "sonnet"), "timeout": 300},
}


class ModelError(RuntimeError):
    pass


def call_model(role: str, system: str, prompt: str, schema: dict | None = None):
    """Run one model call. Returns parsed JSON (dict) if `schema` given, else text."""
    cfg = MODEL_ROLES[role]
    return _claude_cli(cfg["model"], system, prompt, schema, cfg["timeout"])


def _claude_cli(model, system, prompt, schema, timeout):
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [
        "claude", "-p",
        "--output-format", "json",
        "--model", model,
        "--tools", "",
        "--no-session-persistence",
        "--system-prompt", system,
    ]
    if schema is not None:
        cmd += ["--json-schema", json.dumps(schema)]
    # Run from an empty directory so the CLI does not pick up project context.
    with tempfile.TemporaryDirectory() as cwd:
        try:
            proc = subprocess.run(cmd, input=prompt, capture_output=True, text=True,
                                  env=env, cwd=cwd, timeout=timeout)
        except subprocess.TimeoutExpired as e:
            raise ModelError(f"model call timed out after {timeout}s") from e
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"CLI returned non-JSON output: {proc.stdout[:300]} {proc.stderr[:300]}") from e
    if out.get("is_error"):
        raise ModelError(f"model error: {out.get('result') or out.get('subtype')}")
    if schema is not None:
        data = out.get("structured_output")
        if data is None:
            try:
                data = json.loads(out.get("result", ""))
            except json.JSONDecodeError as e:
                raise ModelError("model did not return structured output") from e
        return data
    return out.get("result", "")
