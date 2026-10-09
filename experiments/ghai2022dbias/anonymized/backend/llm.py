"""Single model-provider wrapper.

The design (design.json) contains no [model ...] steps, so nothing in the application calls
this function. It is kept as the one place where a model provider would be plugged in:
it calls the locally installed Claude Code CLI (`claude -p --output-format json`) with the
CLAUDECODE environment variable removed. Swap the body to change provider.
"""
from __future__ import annotations

import json
import os
import subprocess


def call_model(prompt: str, system: str | None = None, timeout: int = 180) -> str:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = ["claude", "-p", prompt, "--output-format", "json"]
    if system:
        cmd += ["--append-system-prompt", system]
    proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=timeout)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or "claude CLI failed")
    data = json.loads(proc.stdout)
    if data.get("is_error"):
        raise RuntimeError(str(data.get("result")))
    return data.get("result", "")
