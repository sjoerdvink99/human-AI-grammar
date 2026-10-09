"""Single entry point for every model call, so the provider can be swapped.

Provider is chosen with the MODEL_PROVIDER env var:
  * "claude" (default): the locally installed Claude Code CLI, `claude -p --output-format json`,
    started with CLAUDECODE removed from the environment.
  * "mock": deterministic offline stand-in used by the tests only.
"""
from __future__ import annotations

import json
import os
import subprocess
from typing import Callable, Sequence

MockFn = Callable[[str, Sequence[str]], str]
_mock_fn: MockFn | None = None


def set_mock(fn: MockFn | None) -> None:
    global _mock_fn
    _mock_fn = fn


def call_model(prompt: str, image_paths: Sequence[str] = (), timeout: int = 300) -> str:
    """Send a prompt (and optionally image files) to the model; return its text reply."""
    provider = os.environ.get("MODEL_PROVIDER", "claude")
    if provider == "mock":
        if _mock_fn is None:
            raise RuntimeError("mock provider selected but no mock function set")
        return _mock_fn(prompt, image_paths)
    if provider == "claude":
        return _call_claude_cli(prompt, image_paths, timeout)
    raise ValueError(f"unknown MODEL_PROVIDER {provider!r}")


def _call_claude_cli(prompt: str, image_paths: Sequence[str], timeout: int) -> str:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = ["claude", "-p", prompt, "--output-format", "json"]
    if image_paths:
        dirs = sorted({os.path.dirname(os.path.abspath(p)) for p in image_paths})
        cmd += ["--allowedTools", "Read", "--add-dir", *dirs]
    proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=timeout)
    if proc.returncode != 0:
        raise RuntimeError(f"claude CLI failed ({proc.returncode}): {proc.stderr[-500:]}")
    payload = json.loads(proc.stdout)
    if payload.get("is_error"):
        raise RuntimeError(f"claude CLI error: {payload.get('result')}")
    return payload.get("result", "")
