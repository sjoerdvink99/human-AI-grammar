# System X — look, then talk

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). The user adds photos. A webcam eye tracker
is calibrated, and the user looks at each photo for a few seconds. The app turns the gaze into regions
of interest and a heatmap. Then a model talks with the user by voice about what they looked at, says
goodbye to that photo, and moves on to the next one.

## Run

```bash
npm install
npm run dev        # Express API on :8787 + Vite on http://localhost:5173
npm test           # vitest
npm run build      # type check + production bundle; then `npm start` serves dist on :8787
```

Requirements:
- Node 20+.
- The Claude Code CLI (`claude`) on PATH and logged in.
- Chrome or Edge, for speech recognition. In other browsers you type your answers instead.
- Webcam tracking downloads the MediaPipe face model from Google's CDN the first time it runs.

You can choose "Mouse (no camera)" on the setup screen. The mouse pointer then stands in for gaze.

Environment variables:

| Variable | Effect |
| --- | --- |
| `MODEL_PROVIDER` | `claude-cli` (default) or `mock` |
| `CLAUDE_MODEL` | passed to `claude --model` |
| `CLAUDE_BIN` | path to the CLI |
| `PORT` | API port |

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `photos_1* + calibration_target_1 → [tool_1 extract] → calibration_samples_1*` | `makeCalibrationTarget`, `Calibration.collect` (`src/components/Calibration.tsx`), `extractEyeFeatures` (`src/gaze/features.ts`), `GazeTracker` (`src/gaze/tracker.ts`) |
| 1 | `[tool_1 train] → gaze_mapping_1` | `trainGazeMapping` (`src/gaze/ridge.ts`) |
| 1 | `[tool_2 select] → photo_1` | `selectPhoto` (`src/flow.ts`), called in `App.calibrated` |
| 1 | `[tool_1 extract] → gaze_samples_1*` | `GazeViewer` viewing effect + `predictGaze` |
| 1 | `[tool_2 extract] → rois_1*` | `extractRois` / `detectFixations` (`src/gaze/rois.ts`) |
| 1 | `[tool_2 translate] → heatmap_1` | `renderHeatmap` / `densityGrid` (`src/gaze/heatmap.ts`) |
| 2 | `[tool_2 compose] → summary_prompt_1` | `composeSummaryPrompt` (`server/prompts.ts`) |
| 2 | `[model_1 generate]~ → summary_1` | `POST /api/generate` (`server/index.ts`) → `callModel` (`server/model.ts`), `validateOutput` |
| 2 | `[model_2 translate] → summary_audio_1` | `speak` (`src/speech.ts`) via `Conversation.say` |
| 2 | `[tool_2 compose] → question_prompt_1`, `[model_1 generate]~ → question_1`, `[model_2 translate] → question_audio_1` | `composeQuestionPrompt`, `callModel`, `speak` (`Conversation.opening`) |
| 2 | `[human generate] → user_speech_n` | microphone button → `startRecording` (MediaRecorder) |
| 2 | `[model_3 translate] → user_text_n` | `startRecording` (SpeechRecognition transcript); typed fallback |
| 2 | `[tool_2 compose] → dialogue_1` | `composeDialogue` (`src/dialogue.ts`) in `Conversation.answer` |
| 2 | `[tool_2 compose] → followup_prompt_1`, `[model_1 generate]~ → reply_1`, `[model_2 translate] → reply_audio_1` (loop) | `composeFollowupPrompt`, `Conversation.followup` |
| 3 | `[tool_2 compose] → closing_prompt_1`, `[model_1 generate]~ → closing_1`, `[model_2 translate] → closing_audio_1` | `composeClosingPrompt`, `Conversation.close` |
| 3 | `[tool_2 select] → next_photo_1`, which continues into process 1 | `selectNextPhoto` (`src/flow.ts`) in `App.closed` |

`model_1` runs on the Claude Code CLI behind the single function `callModel`. `model_2` (TTS) and
`model_3` (STT) are the browser's Web Speech models behind `speak` and `startRecording`.
