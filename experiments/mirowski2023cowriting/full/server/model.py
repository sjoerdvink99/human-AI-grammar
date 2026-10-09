"""The single model-provider boundary.

Every model step in the design ([model generate]~ / [model expand]~) goes through
`call_model`. To swap providers, replace the body of this function.
"""
import json
import os
import subprocess

CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL")  # e.g. "haiku", "sonnet"; None = CLI default
TIMEOUT_S = int(os.environ.get("MODEL_TIMEOUT", "240"))


class ModelError(RuntimeError):
    pass


def call_model(prompt: str, system: str) -> str:
    """Send one prompt to the language model and return its text completion."""
    cmd = [
        CLAUDE_BIN, "-p",
        "--output-format", "json",
        "--system-prompt", system,
        "--tools", "",
        "--no-session-persistence",
    ]
    if CLAUDE_MODEL:
        cmd += ["--model", CLAUDE_MODEL]
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    try:
        proc = subprocess.run(
            cmd, input=prompt, capture_output=True, text=True,
            timeout=TIMEOUT_S, env=env, cwd="/tmp",
        )
    except subprocess.TimeoutExpired as e:
        raise ModelError(f"model call timed out after {TIMEOUT_S}s") from e
    if proc.returncode != 0 and not proc.stdout.strip():
        raise ModelError(f"claude CLI failed: {proc.stderr.strip()[:500]}")
    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise ModelError(f"unparseable CLI output: {proc.stdout[:300]}") from e
    if data.get("is_error"):
        raise ModelError(f"model error: {str(data.get('result'))[:500]}")
    result = data.get("result")
    if not isinstance(result, str):
        raise ModelError("model returned no text")
    return result.strip()
