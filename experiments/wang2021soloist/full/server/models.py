"""The single entry point for every model step (model_1 decompose, model_2 extract).

`run_model(task, payload)` dispatches to a provider:
  - "claude" (default): local Claude Code CLI, `claude -p --output-format json --json-schema ...`,
    started with CLAUDECODE removed from the environment.
  - "dsp": a deterministic signal-processing stand-in implemented by each task.
Select with the MODEL_PROVIDER environment variable. If the Claude provider fails (CLI
missing, timeout, invalid output) and MODEL_FALLBACK is not "0", the dsp provider is used
and the returned provider name says so, so the UI can show it.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from typing import Any, Callable

PROVIDER = os.environ.get("MODEL_PROVIDER", "claude")
FALLBACK = os.environ.get("MODEL_FALLBACK", "1") != "0"
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL")  # optional, e.g. "sonnet"
TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT", "300"))


class ModelError(RuntimeError):
    pass


@dataclass
class ModelTask:
    """One model operation: typed input -> typed output."""
    name: str                                  # e.g. "model_2 extract (pitch estimation)"
    system: str                                # role prompt for this model
    build_prompt: Callable[[Any], str]         # payload -> user prompt
    schema: dict                               # JSON schema of the structured output
    validate: Callable[[Any, Any], Any]        # (raw output, payload) -> validated result
    local: Callable[[Any], Any]                # payload -> result (dsp provider)


def _claude(task: ModelTask, payload: Any) -> Any:
    exe = shutil.which(CLAUDE_BIN)
    if not exe:
        raise ModelError(f"Claude CLI '{CLAUDE_BIN}' not found on PATH")
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [exe, "-p", "--output-format", "json", "--tools", "",
           "--system-prompt", task.system, "--json-schema", json.dumps(task.schema)]
    if CLAUDE_MODEL:
        cmd += ["--model", CLAUDE_MODEL]
    prompt = task.build_prompt(payload)
    with tempfile.TemporaryDirectory() as cwd:  # neutral cwd: no project context leaks in
        try:
            proc = subprocess.run(cmd, input=prompt, capture_output=True, text=True,
                                  env=env, cwd=cwd, timeout=TIMEOUT_S)
        except subprocess.TimeoutExpired as e:
            raise ModelError(f"{task.name}: Claude CLI timed out after {TIMEOUT_S}s") from e
    if proc.returncode != 0:
        raise ModelError(f"{task.name}: Claude CLI exited {proc.returncode}: {proc.stderr[:400]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"{task.name}: unreadable CLI output") from e
    if envelope.get("is_error"):
        raise ModelError(f"{task.name}: {envelope.get('result')}")
    out = envelope.get("structured_output")
    if out is None:  # fall back to parsing the text result
        text = (envelope.get("result") or "").strip().removeprefix("```json").strip("`\n ")
        try:
            out = json.loads(text)
        except json.JSONDecodeError as e:
            raise ModelError(f"{task.name}: result was not JSON") from e
    return task.validate(out, payload)


def run_model(task: ModelTask, payload: Any) -> tuple[Any, str]:
    """Run one model step. Returns (validated result, provider label)."""
    if PROVIDER == "dsp":
        return task.local(payload), "dsp"
    try:
        return _claude(task, payload), "claude"
    except Exception as e:  # noqa: BLE001 - any provider failure
        if not FALLBACK:
            raise
        print(f"[models] {e} -> falling back to dsp")
        return task.local(payload), "dsp (fallback)"
