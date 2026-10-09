# System X — gaze-guided photo reminiscence

![Screenshot of the rebuilt app](screenshot.webp)

Older adults look at historical photographs; the system tracks where they look, then a
vision-language model introduces the scene and asks spoken questions about the most-looked-at
details. The participant answers by voice for two turns, the model wraps up, and the app moves on
to the next photo. Built from `design.json` (Human-AI grammar design).

## Run

```sh
./run.sh            # creates .venv, draws sample photos if needed, serves http://127.0.0.1:8765
```

Open the page in Chrome (needed for speech recognition), allow the microphone, press **Start**.
Press **D** at any time for the researcher view (live gaze dot, gaze mapping error, ROIs, heatmap,
prompt records, dialogue).

Requirements: Python 3.11+, the `claude` CLI logged in (model_1), macOS `say` for server-side speech
(otherwise the browser speaks). Environment switches:

| var | default | meaning |
| --- | --- | --- |
| `LLM_PROVIDER` | `claude-cli` | `mock` gives canned replies for offline demos/tests |
| `CLAUDE_MODEL` | CLI default | passed to `claude --model` |
| `TTS_PROVIDER` | `say` | `browser` = speechSynthesis in the page |
| `TTS_VOICE`, `TTS_RATE` | system, 165 | `say` voice and words per minute |

**Photos**: `photos/` ships with drawn sepia placeholders. Put real historical photographs there and
list them, in viewing order, in `photos/manifest.json` (`[{id, file, title, year}]`).

**Eye tracker**: there is no glasses tracker in this build. `web/tracker.js` contains a
`SimulatedTracker` that uses the mouse pointer as gaze and emits it as distorted raw eye
coordinates, so calibration really has to fit the mapping. A real tracker plugs in by implementing
`start / stop / onRaw(cb)` with raw `{t, eye_x, eye_y}` samples.

Sessions are logged to `sessions/<id>/` (session.json with all rounds, heatmaps, TTS audio, and
recorded participant speech).

## Tests

```sh
.venv/bin/python -m pytest -q          # gaze mapping, ROI extraction, full API loop (mock model)
LLM_PROVIDER=mock ./run.sh &  python scripts/e2e_walkthrough.py   # browser walkthrough (needs playwright)
```

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Visual exploration | `(photos + calibration_target) [tool_1 extract] calibration_samples` | `web/calibration.js` `runCalibration` |
| | `[tool_1 train] gaze_mapping` | `POST /api/session/{id}/calibration` → `server/gaze.py` `train_mapping` |
| | `[tool_2 select] photo` | `POST …/select` → `server/app.py` `select_photo` |
| | `[tool_1 extract] gaze_samples` | `web/tracker.js` `recordGaze` (applies `applyMapping`) |
| | `[tool_2 extract] rois` | `POST …/attention` → `gaze.extract_rois` |
| | `[tool_2 translate] heatmap` | same request → `gaze.render_heatmap` |
| 2 Reminiscence conversation | `[tool_2 compose] summary_prompt` | `server/dialogue.py` `compose_summary_prompt` |
| | `[model_1 generate]~ summary` | `POST …/summary` → `dialogue.generate` → `server/llm.py` `complete` |
| | `[model_2 translate] summary_audio` | `server/tts.py` `synthesize` (via `app._speak`); played by `web/app.js` `speak` |
| | `compose question_prompt → generate question → translate question_audio` | `POST …/question`, `compose_question_prompt` |
| | `[human generate] user_speech` | `web/asr.js` `listen` (MediaRecorder) |
| | `[model_3 translate] user_text` | `web/asr.js` (Web Speech API), typed fallback in `web/app.js` `typedAnswer` |
| | `[tool_2 compose] dialogue` | `POST …/answer` → `app.answer` |
| | `compose followup_prompt → generate reply → translate reply_audio` | `POST …/followup`, `compose_followup_prompt` |
| | second `human generate → model_3 translate → compose dialogue` | `web/app.js` `converse` loop; `MAX_TURNS = 2` in `server/session.py` |
| 3 Conclude and advance | `compose closing_prompt → generate closing → translate closing_audio` | `POST …/closing`, `compose_closing_prompt` |
| | `[tool_2 select] next_photo` | `POST …/advance` → back to process 1 (`web/app.js` `run`) |
