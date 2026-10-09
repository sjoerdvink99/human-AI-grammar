# PLAN — System X (gaze-guided photo reminiscence)

Design validated with `design design.json` (3 processes, all parse). No references, no images.
Process 1 → 2 → 3 → back to 1 (via `photos_1`) for each photograph in the fixed sequence.

## Stack (empty repo → proposed default, taken without waiting)

- **Backend**: Python 3 + FastAPI (`server/`). The design calls tool_2 a "Python-based gaze-processing and
  dialogue-control program", so gaze processing (ROIs, heatmap) and dialogue control live in Python.
- **Frontend**: one static page, plain HTML/CSS/JS, no build step (`web/`), served by FastAPI.
- **model_1 (VLM)**: local Claude Code CLI `claude -p --output-format json` with `CLAUDECODE` removed, given the photo
  and heatmap image paths and the Read tool; behind `server/llm.py: complete(prompt, images)`.
- **model_2 (TTS)**: macOS `say` → WAV file, behind `server/tts.py: synthesize(text)`; browser speechSynthesis
  as fallback when `say` is unavailable.
- **model_3 (ASR)**: browser Web Speech API (`web/asr.js: transcribe()`), with recorded audio (MediaRecorder)
  kept as `user_speech`; a typed fallback if speech recognition is unavailable.
- **tool_1 (glasses eye tracker)**: no hardware available. `web/tracker.js` defines a tracker interface
  (`raw eye position stream`). Default implementation: a *simulated* tracker that turns the mouse pointer into
  distorted, noisy "raw eye coordinates" (as an uncalibrated sensor would). Calibration then fits the
  mapping for real. A real tracker can replace it by pushing raw samples through the same interface.
- **Persistence**: in-memory session on the server; every session also writes a JSON log + audio + heatmaps to
  `sessions/<id>/`.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| photos | `Photo[]` (id, title, year, url, path) | fixed sequence from `photos/manifest.json` | server/photos.py |
| calibration_target | `{x,y}` normalized screen pos over time | moving dot (Lissajous-ish path through 9 points) | web/calibration.js |
| calibration_samples | `{t, eye_x, eye_y, target_x, target_y}[]` | raw eye positions while following dot | web/calibration.js |
| gaze_mapping | `{coef_x[3], coef_y[3], rmse}` | affine/quadratic least-squares eye→screen | server/gaze.py `train_mapping` |
| photo | `Photo` | current photograph | server/session.py |
| gaze_samples | `{t, x, y}[]` (photo-normalized 0..1) | mapped gaze while viewing | web/tracker.js |
| rois | `{x,y,w,h,weight}[]` (normalized) | top-k regions of highest gaze density | server/gaze.py `extract_rois` |
| heatmap | PNG | photo overlaid with gaze density colormap + ROI boxes | server/gaze.py `render_heatmap` |
| summary_prompt / question_prompt / followup_prompt / closing_prompt | `PromptRecord` {task, instructions, images, dialogue?} | instruction record | server/dialogue.py |
| summary, question, reply, closing | str (validated: non-empty, ≤ N words, question must end in "?") | model_1 text | server/dialogue.py |
| summary_audio, question_audio, reply_audio, closing_audio | WAV url | model_2 speech | server/tts.py |
| user_speech_1/2 | audio blob (webm) | participant recording | web/app.js |
| user_text_1/2 | str | transcript | web/asr.js → server |
| dialogue | `Turn[]` {speaker, text} | conversation so far for this photo | server/session.py |
| next_photo | `Photo` | next in sequence (or end) | server/session.py `advance` |

## Transformations

| # | actor op | implementation |
| --- | --- | --- |
| P1.1 | tool_1 extract | `Calibration.run()` collects raw eye samples while dot moves (web/calibration.js) |
| P1.2 | tool_1 train | `POST /api/calibration` → `gaze.train_mapping` |
| P1.3 | tool_2 select | `POST /api/photo/current` → `session.current_photo` |
| P1.4 | tool_1 extract | `Tracker.record()` applies mapping during viewing (web/tracker.js) |
| P1.5 | tool_2 extract | `POST /api/attention` → `gaze.extract_rois` |
| P1.6 | tool_2 translate | same request → `gaze.render_heatmap` |
| P2.1-2 | tool_2 compose, model_1 generate~ | `POST /api/dialogue/summary` → `dialogue.compose_summary_prompt`, `llm.complete` |
| P2.3 | model_2 translate | `tts.synthesize` |
| P2.4-6 | compose, generate~, translate | `POST /api/dialogue/question` |
| P2.7 | human generate | record button / auto-listen (web/app.js) |
| P2.8 | model_3 translate | `asr.transcribe` (web/asr.js) |
| P2.9 | tool_2 compose | `POST /api/dialogue/answer` → `session.add_turn` |
| P2.10-12 | compose, generate~, translate | `POST /api/dialogue/followup` |
| P2.13-15 | human generate, model_3 translate, tool_2 compose | same as 7–9 (turn 2) — limit of two participant turns |
| P3.1-3 | compose, generate~, translate | `POST /api/dialogue/closing` |
| P3.4 | tool_2 select | `POST /api/advance` → next photo, then back to P1 (recalibrate) |

## Open choices (defaults taken)

- Layout: full-screen, dark-neutral surround, photo centered; minimal chrome for older adults; large text captions.
- Viewing time 20 s per photo (configurable); 2 participant turns per photo (from the design).
- Calibration before each photo (the design's process 1 restarts with the calibration target each time).
- Sample photos: none can be bundled from the web here, so `scripts/make_sample_photos.py` draws sepia
  placeholder scenes; users drop real historical photos into `photos/` and edit `manifest.json`.
- Researcher panel (toggle with `D`) showing ROIs, prompts, and the dialogue log.
