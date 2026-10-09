# NOTES — decisions the design did not determine

The design gives the processes, representations, actors and a few parameters: six communication codes, up to three visualisations, a 20-second excerpt, and four visualisations. Everything below is my choice.

## Infrastructure and libraries
| Topic | Choice |
|---|---|
| Stack | Node 20 + Express 5 + TypeScript (run with `tsx`); Vite + React 19 + react-router; no UI or chart library (all visualisations are hand-written SVG). |
| Persistence | Plain files in `data/sessions/<id>/`: `session.json` (tags, notes, status), `positions.csv`, `audio/*.wav`, `speech_activity.json`, `transcripts.json` (utterances with their codes), `video.mp4`. No database. |
| Live updates | Server-sent events per session carry the session plus the projector's share state. The share state is held in memory (resets on server restart). |
| Tests | vitest for VAD and the analytics functions; `tsc --noEmit`; a manual end-to-end walk-through with Playwright screenshots. |
| Uploads | multer; WAV file name = student id. |

## Model steps
| Step | Choice |
|---|---|
| Provider function | `server/llm.ts` `callModel({system, prompt})` spawns `claude -p <prompt> --output-format json --model sonnet --system-prompt <role> --tools ""`, with `CLAUDECODE` removed from the environment, and reads `.result`. `DEBRIEF_MODEL` overrides the model. |
| model_2 (classification) | One system prompt that defines the six codes with examples. Utterances go in batches of 40 as JSON `{id, speaker "Name (Role)", text}`, in time order. The model returns a JSON array `{id, code}`. Codes are **validated against the closed set in code**; missing or invalid ids are retried once and any left are stored as `null` and shown as "uncoded". |
| Six codes | `information_sharing`, `task_allocation`, `questioning`, `acknowledgement`, `escalation`, `patient_communication`. The design said "six" but did not name them. |
| model_1 (speech recognition) | **The Claude CLI cannot take audio, and no ASR was installed** (I also tried macOS `SFSpeechRecognizer` from a Swift CLI, but it crashes without an app bundle and the privacy permission). `server/asr.ts` `transcribe()` uses the `whisper` CLI when it is on PATH (implemented, not exercised here). Otherwise it uses a **reference-transcript sidecar** (`<student>.ref.json`, the text the demo generator synthesised), keeping only text that overlaps that student's own detected speech. The UI shows a warning banner whenever this fallback is active. So in this build, process 7's model_1 step is a stand-in, not real recognition. |

## Data and algorithms (tool_1, tool_2)
| Topic | Choice |
|---|---|
| Synthetic data | No sensors are available, so `scripts/demo/generate_demo.py` scripts a 50-line, ~4-minute deteriorating-patient scenario: 4 students (Alex team leader, Bea, Chris, Dana) and 2 patients (Bed 1 Mr Jones = primary, Bed 2 Mrs Patel = secondary). Voices come from macOS `say` (one voice per student) and are mixed into per-student mic tracks with 3.5 % cross-talk and a noise floor. Positions are 2 Hz waypoint walking at 1.2 m/s with Gaussian noise; orientation faces a target point or person. The video is a top-down "ceiling camera" rendering (PIL frames → Swift AVFoundation H.264 encoder, 4 fps). |
| Demo tags | The demo seeds example educator tags (phases and actions at script points), marked "example" in the UI, so the debrief timeline works at once. It seeds no notes. |
| position_data format | CSV `t,student,x,y,orientation`: seconds, metres (origin bottom-left, y up), degrees (0 = +x, counter-clockwise). |
| ward_layout format | JSON `{width, height, zones[{id,label,task?,x,y,w,h}], image?}`. Zones with `task: primary/secondary` drive the priority chart. The floor plan is rendered as SVG. |
| VAD (tool_1) | Energy-based, 30 ms frames. Threshold = max(noise floor (10th percentile) + 15 dB, −45 dBFS, 99.5th-percentile level − 20 dB); the last term rejects teammates' cross-talk. Gaps < 400 ms are bridged, segments < 250 ms are dropped, and 60 ms of padding is added. On the demo it found every scripted utterance with no false positives. |
| Priority behaviours | Per position sample: 1 student in a task zone = "individually", 2+ = "together"; seconds are summed per task. Shown as stacked horizontal bars with % of the interval. |
| Ward map | Every position sample (downsampled to ≤4000 points) drawn on the floor plan. A sample counts as speaking when it overlaps a speech segment; speaking samples are larger, ringed dots. |
| Speaking interactions | While A speaks, B is an addressee if B is within **2.5 m** and within **±60°** of A's body orientation. Seconds are accumulated per directed pair. The sociogram uses a circular layout, node area ∝ speaking time, and curved directed edges with width ∝ seconds. |
| Code co-occurrence | Two codes co-occur when both appear in the same fixed **30-second window**. The network places the 6 codes on a circle, node size ∝ count, edge width ∝ co-occurrence count. |
| Intervals | Phase = from its phase tag to the next phase tag (or the end). Action = tag time ±10 s. Timeframe = a dragged range (≥3 s). |
| Video excerpt | Action → tag time −10 s…+10 s. Phase/timeframe → the first 20 s of the interval. Clamped to the video. Playback is clipped in the browser (seek to start, pause at end). |
| Versions *_1 vs *_2 | *_1 = whole-simulation analytics, fetched once and cached. *_2 = recomputed on the server for the selected interval. "Back to whole simulation" returns to *_1. |

## Layout and interaction
| Topic | Choice |
|---|---|
| Pages | `/` sessions; `/tag/:id` observer (mobile-first); `/debrief/:id` dashboard; `/projector/:id` shared screen in its own window or device. |
| Tagging | Large two-column buttons: phases (the current phase is highlighted) and actions. Time base is *Live clock* (Start/Stop simulation) or *Recorded feed* (video playhead), because a pre-recorded demo can't be tagged live. After an **action** tag, a bottom sheet asks for an optional note (Save / Skip). Any action can get more notes later from the tag log. Tags and notes can be deleted. |
| Debrief | A full-width timeline (phase bands, action diamonds whose tooltips show notes, per-student speech-activity strips, drag to brush), then a selection bar (scope badge, label, range, share button), then a 2×2 grid of the four visualisations with a "Project" checkbox each (a 4th can't be checked while 3 are chosen). The right column holds projector status and Clear, the video excerpt with "Show clip on projector", notes for a selected action, and the coded utterances for the interval. |
| Overview vs filtered selection | Separate selections are kept for process 9 (overview) and process 10 (filtered); which one applies depends on whether an interval is selected. |
| Projector | Dark full-screen: a heading with the interval, then 1–3 panels side by side, or the clip autoplaying (muted). It shows the last thing shared. |
| Styling | Neutral light UI, system font. Fixed student colours (orange, blue, green, purple) and code colours. Primary task = orange tones, secondary = blue tones. |

## Steps not in the design (infrastructure only, no new grammar steps)
Session creation, sensor-data upload, "Retry analysis", "Clear projector", and deleting tags, notes and sessions. None of these produces a design representation.

## Did the design remind me of a published system?
Yes. It closely matches the multimodal teamwork-analytics work on nursing team simulations from Monash University's Centre for Learning Analytics (Martinez-Maldonado, Echeverria, Fernandez-Nieto, Gašević and colleagues). The closest match I know of is the teacher-facing debrief dashboard described as **TeamSlides** (Echeverria et al., roughly LAK 2024). That line of work combines indoor positioning, individual microphones with VAD, educator tagging on a tablet, and a set of visualisations (prioritisation chart, ward map, sociogram, coded-communication network) that the teacher selects and projects during the debrief. I did not look it up; this is from memory and may be inaccurate in detail.

Choices that came from that recollection rather than from the design:
- **Scenario**: a deteriorating post-operative patient as the *primary* task and a second patient as the *secondary* task, a 4-student team with a team leader, and a phone call / ISBAR escalation to a doctor. The design only said "primary and secondary patient-care tasks".
- **The six codes**: my set (escalation, task allocation, information sharing, questioning, acknowledgement, patient communication) is shaped by what I remember of their coding schemes for nursing team communication. I'm not reproducing their exact scheme.
- **Interaction inference**: using proximity plus body orientation is from the design, but the specific thresholds (2.5 m, ±60°) are my own.
- **Educator tagging on a personal device during the simulation**, with phases as segments and actions as point events, matches how I remember their observation tool. The design said "personal device" and "phases and actions" but not the segment/point semantics.
- **Projector as a separate shared screen** and the cap of three views come from the design. Presenting them as side-by-side "slides" is coloured by the TeamSlides idea.

These choices are mine: the synthetic data generator, the VAD algorithm, the 30-second co-occurrence windows, the excerpt placement, the visual layouts, and the whole UI.
