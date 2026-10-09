"""Swappable model provider.

The design (design.json) contains no [model ...] steps: every transformation is performed
by a human or a deterministic tool. This function exists only so that a model provider can be
plugged in later behind one interface; nothing in the application calls it.

Implementation: the locally installed Claude Code CLI (`claude -p --output-format json`),
started with the CLAUDECODE environment variable removed.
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
        raise RuntimeError(f"claude CLI failed: {proc.stderr.strip()[:500]}")
    payload = json.loads(proc.stdout)
    if payload.get("is_error"):
        raise RuntimeError(f"claude CLI error: {payload.get('result')}")
    return payload.get("result", "")
