"""model_3 — the large language model.

Every language-model call in the system goes through `complete()`. The default
provider runs the locally installed Claude Code CLI (`claude -p --output-format json`)
with the CLAUDECODE environment variable removed. Swap the provider by setting
LLM_PROVIDER or by replacing `complete()`.
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile


class LLMError(RuntimeError):
    pass


def _claude_cli(prompt: str, timeout: float) -> str:
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    cmd = [os.environ.get("CLAUDE_BIN", "claude"), "-p", prompt, "--output-format", "json"]
    if os.environ.get("LLM_MODEL"):
        cmd += ["--model", os.environ["LLM_MODEL"]]
    try:
        proc = subprocess.run(
            cmd,
            env=env,
            cwd=tempfile.gettempdir(),  # keep the CLI away from project files
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except FileNotFoundError as e:
        raise LLMError("Claude CLI not found; set CLAUDE_BIN") from e
    except subprocess.TimeoutExpired as e:
        raise LLMError(f"LLM call timed out after {timeout}s") from e
    if proc.returncode != 0 and not proc.stdout.strip():
        raise LLMError(f"Claude CLI failed: {proc.stderr.strip()[:500]}")
    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise LLMError(f"Unparseable CLI output: {proc.stdout[:300]}") from e
    if data.get("is_error") or "result" not in data:
        raise LLMError(f"Claude CLI error: {str(data.get('result') or data)[:300]}")
    return str(data["result"])


def _fake(prompt: str, timeout: float) -> str:
    """Offline stand-in used for tests (LLM_PROVIDER=fake)."""
    return json.dumps([f"visual feature {i}" for i in range(1, 11)])


PROVIDERS = {"claude_cli": _claude_cli, "fake": _fake}


def complete(prompt: str, timeout: float = 180.0) -> str:
    provider = PROVIDERS[os.environ.get("LLM_PROVIDER", "claude_cli")]
    return provider(prompt, timeout)
