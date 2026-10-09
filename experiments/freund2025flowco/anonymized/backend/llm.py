"""The single model-provider boundary. Every [model op] in the design goes through call_model().

Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
started with CLAUDECODE removed from the environment. Swap this file to change provider.
"""
import json
import os
import re
import subprocess
from typing import Any

MODEL = os.environ.get("MODEL")  # e.g. "sonnet"; None = CLI default
TIMEOUT = int(os.environ.get("MODEL_TIMEOUT", "240"))


class ModelError(RuntimeError):
    pass


def call_model(system: str, prompt: str, *, image_paths: list[str] | None = None) -> str:
    """Send one prompt, return the model's text. image_paths lets the model read PNGs (vision)."""
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    args = ["claude", "-p", "--output-format", "json", "--append-system-prompt", system]
    if MODEL:
        args += ["--model", MODEL]
    if image_paths:
        dirs = sorted({os.path.dirname(os.path.abspath(p)) for p in image_paths})
        args += ["--tools", "Read", "--allowedTools", "Read"]
        for d in dirs:
            args += ["--add-dir", d]
        prompt += "\n\nUse the Read tool to view these image files before answering:\n" + "\n".join(
            os.path.abspath(p) for p in image_paths
        )
    else:
        args += ["--tools", ""]
    try:
        proc = subprocess.run(args, input=prompt, capture_output=True, text=True, timeout=TIMEOUT, env=env)
    except subprocess.TimeoutExpired as e:
        raise ModelError("model call timed out") from e
    if proc.returncode != 0:
        raise ModelError(f"claude CLI failed: {proc.stderr[-800:] or proc.stdout[-800:]}")
    try:
        payload = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"unparseable CLI output: {proc.stdout[:400]}") from e
    if payload.get("is_error"):
        raise ModelError(str(payload.get("result"))[:800])
    return payload.get("result", "")


def extract_json(text: str) -> Any:
    """Pull the first JSON object/array out of a model reply (tolerates ```json fences)."""
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    cand = m.group(1) if m else text
    for opener in ("{", "["):
        i = cand.find(opener)
        if i >= 0:
            try:
                return json.JSONDecoder().raw_decode(cand[i:])[0]
            except json.JSONDecodeError:
                continue
    raise ModelError(f"model did not return JSON: {text[:300]}")


def call_json(system: str, prompt: str, validate, *, retries: int = 1, image_paths=None):
    """call_model + JSON parsing + validation; re-asks once with the validation error."""
    last = None
    p = prompt
    for _ in range(retries + 1):
        text = call_model(system + "\nRespond with JSON only, no prose.", p, image_paths=image_paths)
        try:
            data = extract_json(text)
            return validate(data)
        except (ModelError, ValueError, KeyError, TypeError) as e:
            last = e
            p = prompt + f"\n\nYour previous reply was invalid ({e}). Reply again with valid JSON only."
    raise ModelError(f"invalid model output after retry: {last}")
