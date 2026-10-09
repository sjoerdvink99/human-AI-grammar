"""Model provider: the single function through which every model step runs.

Swap `call_model` to change provider. The default implementation runs the locally
installed Claude Code CLI (`claude -p --output-format json`) with CLAUDECODE removed
from the environment. Image inputs are passed as file paths; the CLI may use only the
Read tool, so it can open them.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "data" / "cache"
DEFAULT_MODEL = os.environ.get("HAI_MODEL", "haiku")
TIMEOUT = int(os.environ.get("HAI_TIMEOUT", "300"))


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
        if text[end - 1] in "}]":
            try:
                return json.loads(text[start:end])
            except json.JSONDecodeError:
                continue
    raise ModelError(f"unparseable JSON in model output: {text[:200]}")


def call_model(prompt: str, *, model: str | None = None, files: list[str] | None = None,
               system: str | None = None, use_cache: bool = True):
    """Send `prompt` (plus optional image file paths) to the model and return parsed JSON."""
    model = model or DEFAULT_MODEL
    files = files or []
    full_prompt = prompt
    if files:
        full_prompt += "\n\nImage files (open each with the Read tool):\n" + "\n".join(files)
    key = hashlib.sha256(json.dumps([model, system, full_prompt]).encode()).hexdigest()
    cache_file = CACHE_DIR / f"{key}.json"
    if use_cache and cache_file.exists():
        return json.loads(cache_file.read_text())

    cmd = ["claude", "-p", full_prompt, "--output-format", "json", "--model", model]
    if files:
        cmd += ["--allowedTools", "Read"]
    else:
        cmd += ["--disallowedTools", "Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,Task"]
    if system:
        cmd += ["--append-system-prompt", system]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, env=env,
                              timeout=TIMEOUT, cwd=str(ROOT / "data"))
    except subprocess.TimeoutExpired as e:
        raise ModelError("model call timed out") from e
    if proc.returncode != 0 and not proc.stdout:
        raise ModelError(f"claude CLI failed: {proc.stderr[:500]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"bad CLI envelope: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"model error: {envelope.get('result')}")
    result = _extract_json(envelope.get("result", ""))
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(json.dumps(result))
    return result
