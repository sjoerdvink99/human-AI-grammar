"""model_1 — vision-language model.

Every model_1 step goes through `complete()`. The default provider shells out to the
locally installed Claude Code CLI (`claude -p --output-format json`) with the CLAUDECODE
environment variable removed. Swap providers by setting LLM_PROVIDER or replacing
`_PROVIDERS`.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path


class LLMError(RuntimeError):
    pass


def _claude_cli(prompt: str, images: list[Path], timeout: int) -> str:
    exe = os.environ.get("CLAUDE_BIN") or shutil.which("claude")
    if not exe:
        raise LLMError("claude CLI not found on PATH")
    env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
    full_prompt = prompt
    args = [exe, "-p", "--output-format", "json"]
    if images:
        listing = "\n".join(f"- {p.resolve()}" for p in images)
        full_prompt = (
            "First use the Read tool to look at these image files:\n"
            f"{listing}\n\n{prompt}\n\n"
            "Reply with only the requested text, nothing else."
        )
        dirs = sorted({str(p.resolve().parent) for p in images})
        args += ["--allowedTools", "Read"]
        for d in dirs:
            args += ["--add-dir", d]
    if os.environ.get("CLAUDE_MODEL"):
        args += ["--model", os.environ["CLAUDE_MODEL"]]
    try:
        proc = subprocess.run(
            args, input=full_prompt, capture_output=True, text=True, timeout=timeout, env=env
        )
    except subprocess.TimeoutExpired as e:
        raise LLMError(f"claude CLI timed out after {timeout}s") from e
    if proc.returncode != 0:
        raise LLMError(f"claude CLI failed: {proc.stderr.strip() or proc.stdout.strip()}")
    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise LLMError(f"unparseable CLI output: {proc.stdout[:300]}") from e
    if data.get("is_error"):
        raise LLMError(f"claude returned an error: {data.get('result')}")
    return str(data.get("result", "")).strip()


def _mock(prompt: str, images: list[Path], timeout: int) -> str:
    """Offline provider for tests and demos without the CLI."""
    task = next((l for l in prompt.splitlines() if l.startswith("Task:")), "").lower()
    if "wrap up" in task:
        return "Thank you for sharing those memories with me. Let's look at the next photograph together."
    if "supportively" in task:
        return "That sounds lovely. What do you remember most about that time?"
    if "question" in task:
        return "You spent some time looking at the people in the middle. Does it remind you of anyone you knew?"
    return "Here we see an old photograph of a quiet street, with a few people and buildings from long ago."


_PROVIDERS = {"claude-cli": _claude_cli, "mock": _mock}


def complete(prompt: str, images: list[Path] | None = None, timeout: int = 180) -> str:
    """Run one model_1 generation. Returns plain text."""
    provider = _PROVIDERS[os.environ.get("LLM_PROVIDER", "claude-cli")]
    return provider(prompt, list(images or []), timeout)
