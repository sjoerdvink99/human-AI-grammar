"""model_2 — text-to-speech.

`synthesize(text, out_path)` writes a WAV file and returns True, or returns False when no
server-side voice is available (the browser then speaks the text with speechSynthesis).
Default provider: macOS `say`. Swap via TTS_PROVIDER.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path


def _macos_say(text: str, out_path: Path) -> bool:
    exe = shutil.which("say")
    if not exe:
        return False
    voice = os.environ.get("TTS_VOICE")
    rate = os.environ.get("TTS_RATE", "165")  # a little slower than default, for older listeners
    args = [exe, "-r", rate, "-o", str(out_path), "--data-format=LEI16@22050"]
    if voice:
        args += ["-v", voice]
    proc = subprocess.run(args, input=text, capture_output=True, text=True, timeout=60)
    return proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0


def _none(text: str, out_path: Path) -> bool:
    return False


_PROVIDERS = {"say": _macos_say, "browser": _none}


def synthesize(text: str, out_path: Path) -> bool:
    return _PROVIDERS[os.environ.get("TTS_PROVIDER", "say")](text, out_path)
