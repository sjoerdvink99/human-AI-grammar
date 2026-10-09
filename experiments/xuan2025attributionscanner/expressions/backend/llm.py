"""Generic LLM provider via the local Claude Code CLI.

The design contains no generative step, so nothing in the pipeline calls this;
it is the provider to plug into `model_provider.run_model` if a model step is
ever meant to be performed by a language model.
"""
from __future__ import annotations

import json
import os
import subprocess


def call_llm(prompt: str, timeout: int = 180) -> str:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    out = subprocess.run(
        ["claude", "-p", prompt, "--output-format", "json"],
        capture_output=True, text=True, env=env, timeout=timeout, check=True,
    )
    data = json.loads(out.stdout)
    if data.get("is_error"):
        raise RuntimeError(data.get("result"))
    return data["result"]
