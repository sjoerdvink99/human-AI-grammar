"""The single entry point for every model call (model_1 and model_2).

The provider is the locally installed Claude Code CLI, run as
`claude -p --output-format json --json-schema ...` with the CLAUDECODE environment
variable removed. Images are passed as file paths that the CLI may open with its
Read tool. To swap providers, replace `call_model` only.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any


class ModelError(RuntimeError):
    pass


CLAUDE_BIN = os.environ.get("CLAUDE_BIN") or shutil.which("claude") or "claude"
CLAUDE_MODEL = os.environ.get("SYSTEMX_MODEL")  # optional override, e.g. "sonnet"
TIMEOUT_S = int(os.environ.get("SYSTEMX_MODEL_TIMEOUT", "240"))


def call_model(
    *,
    system: str,
    prompt: str,
    images: list[Path],
    schema: dict[str, Any],
    retries: int = 1,
) -> dict[str, Any]:
    """Run one model call and return the JSON object that matches `schema`.

    `system` configures the model role (model_1 segmentation vs model_2 depth),
    `prompt` is built only from the representations of the preceding state,
    `images` are absolute paths the model must look at.
    """
    image_lines = "\n".join(f"- {p}" for p in images)
    full_prompt = (
        f"{prompt}\n\nUse the Read tool to open each of these image files before answering "
        f"(in this order):\n{image_lines}\n\nAnswer only with the structured output."
    )
    dirs = sorted({str(p.parent) for p in images})
    cmd = [
        CLAUDE_BIN, "-p", full_prompt,
        "--output-format", "json",
        "--json-schema", json.dumps(schema),
        "--append-system-prompt", system,
        "--tools", "Read",
        "--allowedTools", "Read",
        "--permission-mode", "default",
    ]
    for d in dirs:
        cmd += ["--add-dir", d]
    if CLAUDE_MODEL:
        cmd += ["--model", CLAUDE_MODEL]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}

    last_err: Exception | None = None
    for _ in range(retries + 1):
        try:
            proc = subprocess.run(
                cmd, capture_output=True, text=True, env=env, timeout=TIMEOUT_S,
                cwd=dirs[0] if dirs else None,
            )
        except subprocess.TimeoutExpired as e:
            last_err = ModelError(f"model call timed out after {TIMEOUT_S}s")
            continue
        if proc.returncode != 0 and not proc.stdout.strip():
            last_err = ModelError(f"claude exited {proc.returncode}: {proc.stderr[-500:]}")
            continue
        try:
            envelope = json.loads(proc.stdout)
        except json.JSONDecodeError:
            last_err = ModelError(f"unparseable CLI output: {proc.stdout[-300:]}")
            continue
        if envelope.get("is_error"):
            last_err = ModelError(f"model error: {envelope.get('result')}")
            continue
        out = envelope.get("structured_output")
        if out is None:
            try:
                out = json.loads(envelope.get("result") or "")
            except json.JSONDecodeError:
                last_err = ModelError("model returned no structured output")
                continue
        if isinstance(out, dict):
            return out
        last_err = ModelError("model output is not an object")
    raise last_err or ModelError("model call failed")
