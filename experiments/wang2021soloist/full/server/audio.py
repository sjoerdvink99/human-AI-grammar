"""tool_1 audio helpers: extraction with ffmpeg, WAV I/O, framing."""
from __future__ import annotations

import subprocess
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from scipy.io import wavfile

SR = 22050  # analysis sample rate for every track


def ffmpeg_exe() -> str:
    return imageio_ffmpeg.get_ffmpeg_exe()


def extract_audio(src: Path, dst: Path, sr: int = SR) -> None:
    """[tool_1 extract] video_1 -> audio_1 (mono WAV). Also used to decode browser recordings."""
    cmd = [ffmpeg_exe(), "-y", "-loglevel", "error", "-i", str(src), "-vn", "-ac", "1",
           "-ar", str(sr), "-f", "wav", str(dst)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {proc.stderr.strip()[:500]}")


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    sr, data = wavfile.read(str(path))
    if data.dtype == np.int16:
        x = data.astype(np.float32) / 32768.0
    elif data.dtype == np.int32:
        x = data.astype(np.float32) / 2147483648.0
    else:
        x = data.astype(np.float32)
    if x.ndim > 1:
        x = x.mean(axis=1)
    return x, sr


def write_wav(path: Path, x: np.ndarray, sr: int = SR) -> None:
    y = np.clip(x, -1.0, 1.0)
    wavfile.write(str(path), sr, (y * 32767).astype(np.int16))


def frame_signal(x: np.ndarray, frame: int, hop: int) -> np.ndarray:
    if len(x) < frame:
        x = np.pad(x, (0, frame - len(x)))
    n = 1 + (len(x) - frame) // hop
    idx = np.arange(frame)[None, :] + hop * np.arange(n)[:, None]
    return x[idx]


def rms_db(frames: np.ndarray) -> np.ndarray:
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-9)


def peaks(x: np.ndarray, sr: int, n: int = 1200) -> list[float]:
    """Downsampled min/max envelope so the browser can draw a waveform without decoding."""
    if len(x) == 0:
        return []
    chunk = max(1, len(x) // n)
    m = len(x) // chunk
    blocks = np.abs(x[: m * chunk].reshape(m, chunk)).max(axis=1)
    return [round(float(v), 4) for v in blocks]
