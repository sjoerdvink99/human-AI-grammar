"""Single entry point for every model step: call_model().

Provider is chosen with LLM_PROVIDER:
  claude_cli (default) – runs the local Claude Code CLI (`claude -p --output-format json`)
  fake                 – deterministic stub used by the tests (see FAKE_HANDLERS)

Model roles from the design:
  model_1 – reasoning / generation model  (env MODEL_1, default "sonnet")
  model_2 – matching / ranking model       (env MODEL_2, default "haiku")
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from typing import Any, Callable

ROLE_MODELS = {
    "model_1": os.environ.get("MODEL_1", "sonnet"),
    "model_2": os.environ.get("MODEL_2", "haiku"),
}
TIMEOUT = int(os.environ.get("LLM_TIMEOUT", "240"))

ROLE_SYSTEM = {
    "model_1": (
        "You are model_1, the analyst model of a data question-answering system that keeps a "
        "knowledge base about a SQLite database. Be precise, ground every statement in the "
        "provided schema profiles and knowledge, and answer only with the requested JSON."
    ),
    "model_2": (
        "You are model_2, a fast relevance matcher. Given a request and a list of candidate "
        "items, judge which items are relevant. Answer only with the requested JSON."
    ),
}


class ModelError(RuntimeError):
    pass


# Tests register handlers here: op_name -> fn(prompt, schema) -> dict
FAKE_HANDLERS: dict[str, Callable[[str, dict], Any]] = {}


def call_model(role: str, op: str, prompt: str, schema: dict) -> Any:
    """Run one model operation and return JSON validated against the top-level schema keys."""
    provider = os.environ.get("LLM_PROVIDER", "claude_cli")
    if provider == "fake":
        if op not in FAKE_HANDLERS:
            raise ModelError(f"no fake handler for {op}")
        out = FAKE_HANDLERS[op](prompt, schema)
    elif provider == "claude_cli":
        out = _claude_cli(role, prompt, schema)
    else:
        raise ModelError(f"unknown LLM_PROVIDER {provider}")
    _check_required(out, schema)
    return out


def _claude_cli(role: str, prompt: str, schema: dict) -> Any:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [
        "claude", "-p",
        "--output-format", "json",
        "--model", ROLE_MODELS.get(role, ROLE_MODELS["model_1"]),
        "--tools", "",
        "--system-prompt", ROLE_SYSTEM.get(role, ROLE_SYSTEM["model_1"]),
        "--json-schema", json.dumps(schema),
    ]
    try:
        proc = subprocess.run(
            cmd, input=prompt, capture_output=True, text=True, env=env,
            timeout=TIMEOUT, cwd=os.path.dirname(os.path.abspath(__file__)),
        )
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"model call timed out after {TIMEOUT}s") from e
    if proc.returncode != 0 and not proc.stdout.strip():
        raise ModelError(f"claude CLI failed: {proc.stderr.strip()[:500]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"unparseable CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"model error: {str(envelope.get('result'))[:500]}")
    if envelope.get("structured_output") is not None:
        return envelope["structured_output"]
    return _parse_json_text(envelope.get("result", ""))


def _parse_json_text(text: str) -> Any:
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
    if start < 0:
        raise ModelError(f"no JSON in model output: {text[:300]}")
    try:
        return json.loads(text[start:])
    except json.JSONDecodeError:
        end = max(text.rfind("}"), text.rfind("]"))
        try:
            return json.loads(text[start:end + 1])
        except json.JSONDecodeError as e:
            raise ModelError(f"invalid JSON from model: {text[:300]}") from e


def _check_required(out: Any, schema: dict) -> None:
    if schema.get("type") == "object":
        if not isinstance(out, dict):
            raise ModelError("model output is not an object")
        missing = [k for k in schema.get("required", []) if k not in out]
        if missing:
            raise ModelError(f"model output missing fields: {missing}")
