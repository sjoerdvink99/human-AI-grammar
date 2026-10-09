"""Synthesize a small 'guitar lesson' video for trying the app without a real lesson.

Alternates speech-like segments (gliding-pitch formant voice) with plucked-string
phrases (Karplus-Strong). Phrase A appears three times (once transposed), phrase B once.

usage: .venv/bin/python scripts/make_demo_video.py [out.mp4]
"""
from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter

SR = 22050
rng = np.random.default_rng(7)


def midi_hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def pluck(hz, dur, amp=0.5):
    n = int(dur * SR)
    period = int(SR / hz)
    buf = rng.uniform(-1, 1, period)
    out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % period]
        buf[i % period] = 0.996 * 0.5 * (buf[i % period] + buf[(i + 1) % period])
    return amp * out


def phrase(midis, note_dur=0.5):
    return np.concatenate([pluck(midi_hz(m), note_dur) for m in midis])


def resonator(x, f, bw):
    r = np.exp(-np.pi * bw / SR)
    a = [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r]
    return lfilter([1 - r], a, x)


def speech(dur):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = 130 + 35 * np.sin(2 * np.pi * 1.3 * t) + 20 * np.sin(2 * np.pi * 3.1 * t + 1)
    phase = np.cumsum(f0 / SR)
    src = 2 * (phase % 1) - 1
    noise = rng.normal(0, 0.3, n)
    syll = (np.sin(2 * np.pi * 4 * t) > -0.2).astype(float)
    fric = (np.sin(2 * np.pi * 1.7 * t + 0.5) > 0.85).astype(float)
    voiced = resonator(src, 600, 120) + 0.6 * resonator(src, 1400, 160) + 0.3 * resonator(src, 2500, 200)
    unv = resonator(noise, 4000, 1500)
    y = voiced * syll * (1 - fric) + unv * fric
    return 0.25 * y / (np.abs(y).max() + 1e-9)


def silence(d):
    return np.zeros(int(d * SR))


A = [64, 67, 69, 71, 69, 67, 64, 62]       # E G A B A G E D
B = [60, 64, 67, 72, 67, 64, 60, 59]       # C E G C G E C B


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "demo_lesson.mp4")
    parts = [speech(4), silence(0.6), phrase(A), silence(0.8), speech(3), silence(0.6), phrase(A),
             silence(0.8), speech(3), silence(0.6), phrase(B), silence(0.8), speech(2.5), silence(0.6),
             phrase([m + 2 for m in A]), silence(1)]
    audio = np.concatenate(parts)
    audio = 0.8 * audio / np.abs(audio).max()
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "a.wav"
        wavfile.write(wav, SR, (audio * 32767).astype(np.int16))
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error",
               "-f", "lavfi", "-i", "testsrc2=s=640x360:r=15", "-i", str(wav), "-shortest",
               "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", str(out)]
        subprocess.run(cmd, check=True)
    print(f"wrote {out} ({len(audio) / SR:.1f}s)")


if __name__ == "__main__":
    main()
