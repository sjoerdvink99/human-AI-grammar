"""Single entry point for every model step.

`call_model(prompt, images, schema)` returns a dict that matches `schema`. The default provider
runs the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`),
started without the CLAUDECODE environment variable. To use another provider, add a branch on
MODEL_PROVIDER here; nothing else in the code base talks to a model.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from pathlib import Path

MODEL_PROVIDER = os.environ.get("MODEL_PROVIDER", "claude_cli")
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL", "")  # empty = CLI default
TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT_S", "240"))


class ModelError(RuntimeError):
    pass


def call_model(prompt: str, images: list[str | Path] | None = None, schema: dict | None = None,
               system: str | None = None) -> dict:
    """Run one model operation. `images` are local files the model must look at."""
    if MODEL_PROVIDER == "claude_cli":
        return _claude_cli(prompt, [Path(p).resolve() for p in images or []], schema, system)
    raise ModelError(f"unknown MODEL_PROVIDER {MODEL_PROVIDER!r}")


def _claude_cli(prompt: str, images: list[Path], schema: dict | None, system: str | None) -> dict:
    if shutil.which(CLAUDE_BIN) is None:
        raise ModelError("Claude Code CLI not found on PATH")
    full = prompt
    if images:
        listing = "\n".join(f"- {p}" for p in images)
        full = (f"First use the Read tool to look at each of these image files (in this order):\n{listing}\n\n"
                + prompt + "\n\nDo not modify any files. Answer only with the structured result.")
    cmd = [CLAUDE_BIN, "-p", full, "--output-format", "json", "--no-session-persistence",
           "--tools", "Read", "--allowedTools", "Read"]
    for d in sorted({str(p.parent) for p in images}):
        cmd += ["--add-dir", d]
    if schema:
        cmd += ["--json-schema", json.dumps(schema)]
    if system:
        cmd += ["--append-system-prompt", system]
    if CLAUDE_MODEL:
        cmd += ["--model", CLAUDE_MODEL]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    last_err = None
    for attempt in range(2):
        t0 = time.time()
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=TIMEOUT_S,
                                  cwd=str(images[0].parent) if images else None)
        except subprocess.TimeoutExpired:
            last_err = f"model call timed out after {TIMEOUT_S}s"
            continue
        try:
            out = json.loads(proc.stdout)
        except json.JSONDecodeError:
            last_err = f"CLI returned non-JSON (exit {proc.returncode}): {proc.stderr[-400:] or proc.stdout[-400:]}"
            continue
        if out.get("is_error"):
            last_err = f"CLI error: {str(out.get('result'))[:400]}"
            continue
        data = out.get("structured_output")
        if data is None:
            data = _parse_json_text(out.get("result", ""))
        if data is None:
            last_err = "model did not return JSON"
            continue
        data["_meta"] = {"seconds": round(time.time() - t0, 1), "cost_usd": out.get("total_cost_usd")}
        return data
    raise ModelError(last_err or "model call failed")


def _parse_json_text(text: str):
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text[text.find("\n") + 1:]
    s, e = text.find("{"), text.rfind("}")
    if s < 0 or e < 0:
        return None
    try:
        return json.loads(text[s:e + 1])
    except json.JSONDecodeError:
        return None
