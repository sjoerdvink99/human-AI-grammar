"""Single entry point for every model step.

All model operations in the design ([model_1 extract], [model_2 translate]) go through
`call_model`. Swap the provider by replacing the body of this function.
The default provider shells out to the locally installed Claude Code CLI.
"""
from __future__ import annotations

import json
import os
import re
import subprocess

CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL", "sonnet")
TIMEOUT_S = int(os.environ.get("CLAUDE_TIMEOUT", "240"))


class ModelError(RuntimeError):
    pass


def _extract_json(text: str):
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
    if start < 0:
        raise ModelError(f"no JSON in model output: {text[:200]}")
    for end in range(len(text), start, -1):
        try:
            return json.loads(text[start:end])
        except json.JSONDecodeError:
            continue
    raise ModelError(f"unparseable JSON in model output: {text[:200]}")


def call_model(system: str, prompt: str, images: list[str] | None = None, role: str = "model") -> dict:
    """Run one model operation and return its parsed JSON output.

    system  – role instructions (each design model role has its own)
    prompt  – the task, built only from the representations of the preceding state
    images  – absolute paths of images the model must look at
    """
    images = images or []
    full = system.strip() + "\n\n"
    if images:
        full += "First use the Read tool to look at these image files, in order:\n"
        full += "\n".join(f"- {p}" for p in images) + "\n\n"
    full += prompt.strip() + "\n\nRespond with ONLY the JSON object, no prose, no code fences."

    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [CLAUDE_BIN, "-p", full, "--output-format", "json", "--model", CLAUDE_MODEL]
    cmd += ["--tools", "Read", "--allowedTools", "Read"] if images else ["--tools", ""]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=TIMEOUT_S,
                              cwd="/tmp")
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"{role}: model call timed out") from e
    if proc.returncode != 0 and not proc.stdout:
        raise ModelError(f"{role}: claude exited {proc.returncode}: {proc.stderr[:300]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"{role}: bad CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"{role}: {envelope.get('result')}")
    return _extract_json(envelope.get("result", ""))
