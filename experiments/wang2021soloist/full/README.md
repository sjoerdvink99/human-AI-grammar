# System X — guitar lesson videos → interactive tutorials

![Screenshot of the rebuilt app](screenshot.webp)

Implements the Human-AI grammar design in [`design.json`](design.json) (plan in [`PLAN.md`](PLAN.md),
open decisions in [`NOTES.md`](NOTES.md)).

## Run

```bash
uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
(cd web && npm install && npm run build)
.venv/bin/uvicorn server.main:app --port 8000      # serves API + built UI at http://localhost:8000
```

Development UI with hot reload: `cd web && npm run dev` (proxies `/api` to port 8000).

Try it without a real lesson: `.venv/bin/python scripts/make_demo_video.py samples/demo_lesson.mp4`
creates a ~35 s synthetic lesson (talking + plucked phrases) to upload.

### Model provider

Both model steps go through `server/models.py::run_model`. Default provider: the local Claude Code CLI
(`claude -p --output-format json --json-schema … --tools ""`, with `CLAUDECODE` removed from the
environment). Environment variables:

| var | default | meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `claude` | `claude` or `dsp` (deterministic signal-processing stand-in) |
| `MODEL_FALLBACK` | `1` | fall back to `dsp` if the CLI fails (the UI shows the provider used) |
| `CLAUDE_MODEL` | CLI default | passed as `--model` |
| `MODEL_TIMEOUT` | `300` | seconds per CLI call |

Claude cannot hear audio, so tool_1 turns audio into numeric descriptors (per-window features for
separation; per-frame spectral peaks + a YIN candidate for pitch) and applies the model's structured
answer back to the audio. A real separation network / pitch CNN can replace a provider without touching
the callers.

### Tests

```bash
.venv/bin/python -m pytest tests      # deterministic tool_1 steps
(cd web && npm run build)             # tsc type check + bundle
```

## Design → code map

| process | transformation | code |
| --- | --- | --- |
| 1 Generate Interactive Tutorial | learner chooses `video_1` | `web/src/main.ts` upload form → `POST /api/tutorials` (`server/main.py::create_tutorial`) |
| | `[tool_1 extract]` video → `audio_1` | `server/audio.py::extract_audio` |
| | `[model_1 decompose]` → `voice_track_1` + `instrument_track_1` | `server/separation.py::label_windows` (model via `run_model(SEPARATE)`) + `apply_labels` |
| | `[tool_1 extract]` → `regions_1` | `server/segmentation.py::detect_regions` |
| | `[model_2 extract]` → `pitch_estimates_1` | `server/pitch.py::estimate_pitch` (`run_model(PITCH)`) |
| | `[tool_1 translate]` → `reference_notes_1` | `server/notes.py::pitches_to_notes` |
| | `[tool_2 compose]` → `tutorial_1` | `web/src/main.ts::composeTutorial`, `web/src/timeline.ts` |
| | (orchestration, progress) | `server/pipeline.py::generate_tutorial`, progress view in `main.ts::loadTutorial` |
| 2 Customize Practice Regions | `[human modify]` → `tutorial_2` + `regions_2` | `web/src/timeline.ts` (drag-select, drag, resize), ✕ / Delete key in `main.ts`; `PUT /regions` (`main.py::put_regions`) |
| 3 Find Similar Musical Regions | `[human select]` → `query_region_1` | "Similar" button, `main.ts::findSimilar` |
| | `[tool_1 match]` → `matched_regions_1` | `server/matching.py::find_similar` (`POST /match`) |
| | `[tool_2 translate]` → `matched_regions_view_1` | `timeline.ts::setHighlight` + list highlighting |
| 4 Rehearse and Receive Feedback | `[human select]` → `selected_region_1` | "Practice" button, `main.ts::selectRegion` |
| | `[tool_1 select]` → `target_notes_1` | `server/notes.py::notes_in` (`GET /regions/{id}/target_notes`) |
| | `[tool_2 execute]` → `reference_playback_1` | `web/src/practice.ts::playReference` |
| | `[human generate]` → `performance_audio_1` | learner plays; microphone stream in `practice.ts::recordAlong` |
| | `[tool_2 execute]` → `recording_1` | `practice.ts::recordAlong` (MediaRecorder synced to the video) |
| | `[model_2 extract]` → `detected_pitches_1` | `server/pitch.py::estimate_pitch` (in `main.py::create_attempt`) |
| | `[tool_1 translate]` → `performed_notes_1` | `server/notes.py::pitches_to_notes` |
| | `[tool_1 evaluate]` → `score_1` + `error_intervals_1` | `server/evaluate.py::evaluate_attempt` |
| | `[tool_2 compose]` → `feedback_1` | `web/src/feedback.ts::renderFeedback`, `main.ts::renderAttempt` |
| | `[tool_1 assign]` → `region_stages_1` | `server/evaluate.py::assign_stages` |
| | `[tool_2 translate]` → `progress_view_1` | `web/src/progress.ts::renderProgress` |
| 5 Override Performance Score | `[human modify]` → `score_2` | override form, `main.ts::applyOverride` → `PUT /attempts/{id}/score` |
| | `[tool_1 assign]` → `region_stages_2` | `server/evaluate.py::assign_stages` (Aced at 100 %) |
| | `[tool_2 translate]` → `progress_view_2` | `web/src/progress.ts::renderProgress` |
