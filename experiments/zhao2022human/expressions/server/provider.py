"""The single model-provider function. Every generative/learned call to model_1 and model_3 goes
through `call_model`; swap the body to use another provider (an API SDK, a local VLM, ...).

The default provider shells out to the locally installed Claude Code CLI:
    claude -p <prompt> --output-format json --allowedTools Read --model <model>
with the CLAUDECODE environment variable removed so it can be started from inside a Claude session.
Images are passed as file paths that the CLI reads with its Read tool.
"""
import json
import os
import re
import subprocess

CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
TIMEOUT = int(os.environ.get("MODEL_TIMEOUT", "300"))

# Model roles from the design. model_2 is trained locally (see concepts.py), so it is not here.
ROLE_MODELS = {
    "model_1": os.environ.get("MODEL_1", "sonnet"),  # classifier under analysis
    "model_3": os.environ.get("MODEL_3", "haiku"),   # comparison classifier (default; user can change)
}


class ModelError(RuntimeError):
    pass


def _extract_json(text):
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    start = min([i for i in (text.find("{"), text.find("[")) if i >= 0], default=-1)
    if start < 0:
        raise ModelError(f"no JSON in model output: {text[:200]}")
    obj, _ = json.JSONDecoder().raw_decode(text[start:])
    return obj


def call_model(role, prompt, images=(), model=None, system=None):
    """Run one model call and return the parsed JSON object it answered with.

    role   -- design actor ("model_1", "model_3"); picks the default model
    prompt -- task text; must ask for JSON only
    images -- absolute paths of PNG files the model must look at
    model  -- optional override (e.g. from comparison_model record)
    """
    model = model or ROLE_MODELS.get(role, "sonnet")
    full = prompt
    if images:
        full += "\n\nUse the Read tool to view these image files before answering:\n" + "\n".join(images)
    full += "\n\nAnswer with a single JSON object only, no prose."
    cmd = [CLAUDE_BIN, "-p", full, "--output-format", "json", "--allowedTools", "Read", "--model", model]
    if system:
        cmd += ["--append-system-prompt", system]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=TIMEOUT, env=env,
                              cwd=os.path.dirname(images[0]) if images else None)
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"{role} timed out") from e
    if proc.returncode != 0:
        raise ModelError(f"{role} failed: {proc.stderr[:400] or proc.stdout[:400]}")
    try:
        envelope = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"bad CLI output: {proc.stdout[:300]}") from e
    if envelope.get("is_error"):
        raise ModelError(f"{role} error: {envelope.get('result', '')[:300]}")
    return _extract_json(envelope.get("result", ""))
