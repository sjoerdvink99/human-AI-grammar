"""Model provider. Every model step goes through `call_model`, so the provider can be swapped here.

The current implementation shells out to the locally installed Claude Code CLI
(`claude -p --output-format json`) with the CLAUDECODE environment variable removed.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass

MODEL = os.environ.get("SYSTEMX_MODEL", "sonnet")
CLAUDE_BIN = os.environ.get("SYSTEMX_CLAUDE_BIN", "claude")
TIMEOUT_S = int(os.environ.get("SYSTEMX_MODEL_TIMEOUT", "180"))
# Run the CLI from an empty directory so that no project CLAUDE.md or files leak into the context.
_WORKDIR = tempfile.mkdtemp(prefix="systemx-llm-")


class ModelError(RuntimeError):
    pass


@dataclass
class ModelReply:
    text: str
    session_id: str | None


def call_model(prompt: str, system: str, session_id: str | None = None) -> ModelReply:
    """Send one prompt to the model.

    `session_id` continues an earlier conversation; repair uses this to stay in the same context.
    """
    cmd = [
        CLAUDE_BIN, "-p", prompt,
        "--output-format", "json",
        "--model", MODEL,
        "--tools", "",
        "--strict-mcp-config",
        "--system-prompt", system,
    ]
    if session_id:
        cmd += ["--resume", session_id]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, env=env,
                              cwd=_WORKDIR, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"model call timed out after {TIMEOUT_S}s") from e
    except FileNotFoundError as e:
        raise ModelError(f"Claude CLI not found: {CLAUDE_BIN}") from e
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"CLI returned non-JSON output (exit {proc.returncode}): "
                         f"{(proc.stderr or proc.stdout)[:500]}") from e
    if out.get("is_error"):
        raise ModelError(f"model error: {out.get('result') or out.get('subtype')}")
    return ModelReply(text=out.get("result", ""), session_id=out.get("session_id"))


_FENCE = re.compile(r"```(?:json|javascript|js|html)?\s*\n(.*?)```", re.S)


def extract_json(text: str):
    """Parse the first JSON object in a model reply (tolerates code fences and surrounding prose)."""
    candidates = [m.group(1) for m in _FENCE.finditer(text)] + [text]
    for c in candidates:
        c = c.strip()
        try:
            return json.loads(c)
        except json.JSONDecodeError:
            pass
        start, end = c.find("{"), c.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(c[start:end + 1])
            except json.JSONDecodeError:
                pass
    raise ModelError("model reply did not contain valid JSON")
