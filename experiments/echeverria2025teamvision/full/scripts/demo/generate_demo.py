#!/usr/bin/env python3
"""Synthetic demo simulation for System X.

No sensors are available in this build, so this script fabricates the raw inputs of a
deteriorating-patient nursing simulation with four students:

  audio/<student>.wav      individual microphone recordings (macOS `say` TTS + cross-talk + noise)
  audio/<student>.ref.json reference transcript of what was synthesised (ASR fallback only)
  positions.csv            tracked positions (m) and body orientation (deg) at 2 Hz
  video.mp4                top-down "ceiling camera" video (PIL frames → Swift AVFoundation encoder)
  meta.json                students, ward layout, duration, optional example educator tags

Usage: generate_demo.py <session_dir> [--seed-tags]
"""
import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.abspath(sys.argv[1])
SEED_TAGS = '--seed-tags' in sys.argv
HERE = os.path.dirname(os.path.abspath(__file__))
SR = 16000
POS_HZ = 2
VIDEO_FPS = 4
random.seed(7)
np.random.seed(7)

STUDENTS = [
    {"id": "alex", "name": "Alex", "role": "Team leader", "color": "#d9480f", "voice": "Samantha", "rate": 185},
    {"id": "bea", "name": "Bea", "role": "Nurse 2", "color": "#1971c2", "voice": "Karen", "rate": 180},
    {"id": "chris", "name": "Chris", "role": "Nurse 3", "color": "#2f9e44", "voice": "Daniel", "rate": 180},
    {"id": "dana", "name": "Dana", "role": "Nurse 4", "color": "#9c36b5", "voice": "Moira", "rate": 180},
]
LAYOUT = {
    "width": 12, "height": 8,
    "zones": [
        {"id": "bed1", "label": "Bed 1 — Mr Jones (primary)", "task": "primary", "x": 0.4, "y": 4.2, "w": 3.6, "h": 3.4},
        {"id": "bed2", "label": "Bed 2 — Mrs Patel (secondary)", "task": "secondary", "x": 8.0, "y": 4.2, "w": 3.6, "h": 3.4},
        {"id": "station", "label": "Nurses' station", "x": 4.6, "y": 0.3, "w": 2.8, "h": 1.5},
        {"id": "trolley", "label": "Medication trolley", "x": 0.4, "y": 0.3, "w": 1.6, "h": 1.2},
        {"id": "door", "label": "Door", "x": 10.4, "y": 0.0, "w": 1.4, "h": 0.4},
    ],
}
SPOTS = {
    "st_a": (5.0, 2.5), "st_b": (6.0, 3.4), "st_c": (7.0, 2.5), "st_d": (6.0, 2.0),
    "b1_l": (1.0, 4.7), "b1_r": (3.5, 5.3), "b1_f": (2.2, 4.5), "b1_h": (3.6, 6.9),
    "b2_l": (8.5, 5.0), "b2_f": (9.8, 4.5),
    "trolley": (1.5, 1.9), "phone": (5.4, 2.0),
}
POINTS = {"station": (6.0, 2.7), "bed1": (2.2, 6.4), "bed2": (9.8, 6.4), "trolley": (1.2, 0.9), "phone": (5.4, 1.2)}

# (speaker, pause_before_s, text, {moves:[(student, spot, face)], phase, tags:[optionId]})
SCRIPT = [
    ("alex", 2.0, "Okay team, let's do handover. We have two patients this morning.", {"phase": "ph_handover"}),
    ("dana", 0.6, "Bed one is Mr Jones, sixty eight, day two after a bowel resection. Overnight his heart rate crept up to one hundred and ten.", {}),
    ("bea", 0.5, "What was his blood pressure overnight?", {}),
    ("dana", 0.4, "The last set was one hundred over sixty, and he was a bit drowsy at four a m.", {}),
    ("dana", 0.8, "Bed two is Mrs Patel, eighty two, admitted after a fall. She is on regular pain relief and is a high falls risk.", {}),
    ("chris", 0.5, "Is she due for her analgesia soon?", {}),
    ("dana", 0.4, "Yes, her paracetamol is due at nine.", {}),
    ("alex", 0.7, "Thanks Dana. Bea and I will take Mr Jones. Chris, can you look after Mrs Patel? Dana, please get the obs machine.", {}),
    ("chris", 0.4, "Okay, I'll go to Mrs Patel.", {"moves": [("chris", "b2_l", "bed2")]}),
    ("dana", 0.3, "Got it, getting the obs machine.", {"moves": [("dana", "trolley", "trolley"), ("alex", "b1_l", "bed1"), ("bea", "b1_r", "bed1")]}),
    ("alex", 5.0, "Good morning Mr Jones, my name is Alex, I'm one of the nurses looking after you today.", {"phase": "ph_assessment"}),
    ("bea", 0.8, "Mr Jones, I'm just going to check your pulse and your breathing.", {}),
    ("chris", 0.6, "Hello Mrs Patel, how is your pain this morning, out of ten?", {"tags": ["ac_secondary_check"]}),
    ("chris", 2.5, "Okay, a six. I'll get your paracetamol for you shortly.", {"moves": [("dana", "b1_f", "bed1")]}),
    ("dana", 3.0, "Here's the obs machine.", {}),
    ("bea", 4.0, "Respiratory rate is twenty eight, and his sats are eighty nine percent on room air.", {"tags": ["ac_vitals"]}),
    ("alex", 1.5, "Blood pressure is ninety over fifty. Heart rate one hundred and twenty two.", {}),
    ("alex", 0.8, "Bea, can you check his temperature?", {}),
    ("bea", 2.5, "Temperature is thirty eight point six.", {}),
    ("dana", 0.8, "He's more drowsy than at handover. He's only responding to voice.", {}),
    ("alex", 0.8, "His early warning score is high. This is a deterioration.", {}),
    ("alex", 0.6, "Dana, please call for help, we need the rapid response team now.", {"phase": "ph_deterioration", "tags": ["ac_call_help"]}),
    ("dana", 0.4, "Calling the rapid response team now.", {"moves": [("dana", "phone", "phone")]}),
    ("alex", 0.8, "Bea, put him on oxygen, four litres via nasal prongs.", {}),
    ("bea", 3.5, "Oxygen is on at four litres.", {"tags": ["ac_oxygen"]}),
    ("alex", 0.8, "Mr Jones, we're giving you some oxygen to help your breathing. You're doing well.", {}),
    ("dana", 1.0, "Hi, this is Dana, a nurse on ward four. I'm calling about Mr Jones in bed one.", {"tags": ["ac_isbar"]}),
    ("dana", 0.6, "He is sixty eight, day two after bowel surgery. He is tachycardic at one twenty two, hypotensive at ninety on fifty, febrile, and his sats are eighty nine percent.", {}),
    ("dana", 0.6, "I'm worried he may be septic. Can you please come and review him within ten minutes?", {}),
    ("chris", 0.5, "Mrs Patel, please stay in bed. I'll be back with your tablets in a moment.", {"moves": [("chris", "trolley", "trolley")]}),
    ("dana", 1.0, "Thank you. The doctor is on the way.", {}),
    ("chris", 3.0, "Alex, Mrs Patel's paracetamol is due. Should I give it now?", {"moves": [("chris", "b1_h", "alex")]}),
    ("alex", 0.4, "Yes please Chris, go ahead, and keep an eye on her while we manage Mr Jones.", {}),
    ("chris", 0.4, "Okay, giving her paracetamol now.", {"moves": [("chris", "b2_l", "bed2"), ("dana", "b1_f", "bed1")]}),
    ("bea", 2.0, "Sats are coming up to ninety three percent.", {}),
    ("alex", 0.6, "Good. Let's sit him up and get I V access ready for the doctor.", {}),
    ("dana", 1.5, "The rapid response team is two minutes away.", {}),
    ("alex", 0.5, "Thanks Dana. Can you prepare a fluid bolus?", {}),
    ("dana", 0.4, "Yes, preparing five hundred mils of saline.", {"moves": [("dana", "trolley", "trolley")]}),
    ("chris", 1.0, "Mrs Patel, I've given you your paracetamol. Let me know if the pain gets worse.", {"tags": ["ac_medication"]}),
    ("bea", 2.0, "Blood pressure is now ninety eight over sixty.", {"phase": "ph_stabilisation"}),
    ("dana", 3.0, "The fluid bolus is ready, five hundred mils.", {"moves": [("dana", "b1_f", "bed1")]}),
    ("alex", 0.5, "Okay, please start the bolus.", {}),
    ("dana", 1.5, "Bolus started at nine fifteen.", {}),
    ("chris", 1.0, "Mrs Patel is settled, her pain is down to four.", {"moves": [("chris", "b1_h", "alex")]}),
    ("alex", 0.5, "Thanks Chris. Can you document her obs and the paracetamol?", {}),
    ("chris", 0.4, "Will do.", {"moves": [("chris", "st_c", "station")]}),
    ("bea", 1.0, "Mr Jones, how are you feeling now?", {}),
    ("alex", 1.5, "Great work everyone. Bea, keep doing obs every fifteen minutes.", {}),
    ("bea", 0.4, "Okay, every fifteen minutes.", {}),
]
START_SPOTS = {"alex": ("st_a", "station"), "bea": ("st_b", "station"), "chris": ("st_c", "station"), "dana": ("st_d", "station")}


def synth(text, voice, rate, tmp, i):
    aiff = os.path.join(tmp, f"u{i}.aiff")
    wav = os.path.join(tmp, f"u{i}.wav")
    subprocess.run(["say", "-v", voice, "-r", str(rate), "-o", aiff, text], check=True)
    subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", "-c", "1", aiff, wav], check=True)
    with wave.open(wav) as w:
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    # trim leading/trailing silence so timings are tight
    idx = np.where(np.abs(data) > 0.01)[0]
    return data[idx[0]: idx[-1] + 1] if len(idx) else data


def main():
    os.makedirs(os.path.join(OUT, "audio"), exist_ok=True)
    tmp = tempfile.mkdtemp()
    sid = {s["id"]: s for s in STUDENTS}

    # 1) speech: synthesise and schedule utterances
    utts = []
    t = 0.0
    for i, (spk, pause, text, extra) in enumerate(SCRIPT):
        audio = synth(text, sid[spk]["voice"], sid[spk]["rate"], tmp, i)
        start = t + pause
        end = start + len(audio) / SR
        utts.append({"i": i, "student": spk, "start": round(start, 2), "end": round(end, 2), "text": text, "audio": audio, **extra})
        t = end
    duration = math.ceil(t + 8)

    # 2) microphone tracks: own voice + attenuated cross-talk + noise
    n = int(duration * SR)
    tracks = {s["id"]: np.random.normal(0, 0.0015, n).astype(np.float32) for s in STUDENTS}
    for u in utts:
        a = int(u["start"] * SR)
        seg = u["audio"][: n - a]
        for s in STUDENTS:
            gain = 0.9 if s["id"] == u["student"] else 0.035
            tracks[s["id"]][a: a + len(seg)] += seg * gain
    for s in STUDENTS:
        pcm = (np.clip(tracks[s["id"]], -1, 1) * 32767).astype(np.int16)
        with wave.open(os.path.join(OUT, "audio", f"{s['id']}.wav"), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        ref = [{"start": u["start"], "end": u["end"], "text": u["text"]} for u in utts if u["student"] == s["id"]]
        with open(os.path.join(OUT, "audio", f"{s['id']}.ref.json"), "w") as f:
            json.dump(ref, f, indent=1)

    # 3) positions: waypoint walking at 1.2 m/s, facing a point or a person
    plan = {s: [(0.0, SPOTS[sp], face)] for s, (sp, face) in START_SPOTS.items()}
    for u in utts:
        for (who, spot, face) in u.get("moves", []):
            plan[who].append((u["start"], SPOTS[spot], face))

    def pose_at(who, tt, cache):
        segs = plan[who]
        k = max(j for j, s in enumerate(segs) if s[0] <= tt)
        t0, dest, face = segs[k]
        prev = segs[k - 1][1] if k > 0 else dest
        dist = math.dist(prev, dest)
        walk = dist / 1.2
        if k > 0 and tt < t0 + walk:
            f = (tt - t0) / walk
            x = prev[0] + (dest[0] - prev[0]) * f
            y = prev[1] + (dest[1] - prev[1]) * f
            ori = math.degrees(math.atan2(dest[1] - prev[1], dest[0] - prev[0]))
            return x, y, ori, None
        return dest[0], dest[1], None, face

    rows = []
    frames_pose = {}
    steps = int(duration * POS_HZ)
    for k in range(steps + 1):
        tt = k / POS_HZ
        base = {}
        for s in STUDENTS:
            base[s["id"]] = pose_at(s["id"], tt, None)
        out = {}
        for s in STUDENTS:
            x, y, ori, face = base[s["id"]]
            if ori is None:
                tx, ty = (base[face][0], base[face][1]) if face in base else POINTS[face]
                ori = math.degrees(math.atan2(ty - y, tx - x))
            # sensor noise
            x += random.gauss(0, 0.05)
            y += random.gauss(0, 0.05)
            ori += random.gauss(0, 6)
            out[s["id"]] = (x, y, ori)
            rows.append(f"{tt:.1f},{s['id']},{x:.2f},{y:.2f},{ori:.0f}")
        frames_pose[tt] = out
    with open(os.path.join(OUT, "positions.csv"), "w") as f:
        f.write("t,student,x,y,orientation\n" + "\n".join(rows) + "\n")

    # 4) video
    try:
        render_video(utts, frames_pose, duration, tmp)
    except Exception as e:  # video is optional; the debrief works without it
        print("video generation failed:", e, file=sys.stderr)

    # 5) meta (+ optional example educator tags so the demo debrief has a timeline)
    tags = []
    if SEED_TAGS:
        for u in utts:
            if "phase" in u:
                tags.append({"optionId": u["phase"], "t": round(max(0, u["start"] - 1.0), 1)})
            for tg in u.get("tags", []):
                tags.append({"optionId": tg, "t": round(u["start"] + 1.5, 1)})
    meta = {
        "students": [{k: s[k] for k in ("id", "name", "role", "color")} for s in STUDENTS],
        "layout": LAYOUT,
        "duration": duration,
        "tags": tags,
    }
    with open(os.path.join(OUT, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"ok": True, "duration": duration, "utterances": len(utts)}))


def render_video(utts, frames_pose, duration, tmp):
    PX = 60
    W, H = 720, 528
    TOP = 48
    fdir = os.path.join(tmp, "frames")
    os.makedirs(fdir)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 14)
        big = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 18)
    except Exception:
        font = big = ImageFont.load_default()

    def to_px(x, y):
        return x * PX, TOP + (8 - y) * PX

    bg = Image.new("RGB", (W, H), (236, 233, 226))
    d = ImageDraw.Draw(bg)
    d.rectangle([0, 0, W, TOP], fill=(30, 30, 34))
    for z in LAYOUT["zones"]:
        x0, y1 = to_px(z["x"], z["y"])
        x1, y0 = to_px(z["x"] + z["w"], z["y"] + z["h"])
        fill = (250, 224, 214) if z.get("task") == "primary" else (214, 230, 250) if z.get("task") == "secondary" else (222, 222, 222)
        d.rectangle([x0, y0, x1, y1], fill=fill, outline=(150, 150, 150))
        d.text((x0 + 4, y0 + 3), z["label"], fill=(60, 60, 60), font=font)
    for name, (px, py) in (("bed1", POINTS["bed1"]), ("bed2", POINTS["bed2"])):
        cx, cy = to_px(px, py)
        d.rounded_rectangle([cx - 28, cy - 44, cx + 28, cy + 44], 8, fill=(255, 255, 255), outline=(120, 120, 120))
        d.ellipse([cx - 12, cy - 40, cx + 12, cy - 16], fill=(240, 200, 170))

    n = int(duration * VIDEO_FPS)
    times = sorted(frames_pose)
    for k in range(n):
        tt = k / VIDEO_FPS
        near = times[min(len(times) - 1, int(tt * POS_HZ))]
        poses = frames_pose[near]
        im = bg.copy()
        d = ImageDraw.Draw(im)
        mm, ss = divmod(int(tt), 60)
        d.text((12, 13), f"CAM 1  •  Ward 4 simulation  •  {mm:02d}:{ss:02d}", fill=(240, 240, 240), font=big)
        speaking = {u["student"] for u in utts if u["start"] <= tt <= u["end"]}
        for s in STUDENTS:
            x, y, ori = poses[s["id"]]
            cx, cy = to_px(x, y)
            col = tuple(int(s["color"][i: i + 2], 16) for i in (1, 3, 5))
            a = math.radians(ori)
            d.polygon([(cx, cy), (cx + 34 * math.cos(a - 0.5), cy - 34 * math.sin(a - 0.5)), (cx + 34 * math.cos(a + 0.5), cy - 34 * math.sin(a + 0.5))], fill=tuple(min(255, c + 120) for c in col))
            if s["id"] in speaking:
                d.ellipse([cx - 20, cy - 20, cx + 20, cy + 20], outline=(20, 20, 20), width=3)
            d.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=col)
            d.text((cx - 5, cy - 8), s["name"][0], fill=(255, 255, 255), font=big)
        im.save(os.path.join(fdir, f"f{k:05d}.png"))

    enc = os.path.join(OUT, "..", "..", "bin", "encode_video")
    enc = os.path.abspath(enc)
    src = os.path.join(HERE, "encode_video.swift")
    if not os.path.exists(enc) or os.path.getmtime(enc) < os.path.getmtime(src):
        os.makedirs(os.path.dirname(enc), exist_ok=True)
        subprocess.run(["swiftc", "-O", src, "-o", enc], check=True)
    subprocess.run([enc, fdir, str(VIDEO_FPS), os.path.join(OUT, "video.mp4")], check=True)


if __name__ == "__main__":
    main()
