# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
From the expressions alone, System X is a **gaze-driven photo conversation**: a webcam eye
tracker is calibrated, the user looks at a photo, the system turns the gaze into regions of
interest and a heatmap, then a model talks with the user (by voice) about what they looked at,
closes the conversation and moves on to the next photo.

Plan confirmed by default (experiment instruction: take the recommended default and continue).

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React + TypeScript (`src/`) |
| Backend | Express + TypeScript run with `tsx` (`server/`) |
| model_1 (generate) | Claude Code CLI `claude -p --output-format json`, CLAUDECODE removed from env, behind `callModel()` in `server/model.ts` |
| model_2 (text → speech) | Browser Web Speech `speechSynthesis`, behind `speak()` in `src/speech.ts` (Claude cannot produce audio) |
| model_3 (speech → text) | Browser Web Speech `SpeechRecognition`, behind `transcribe()` in `src/speech.ts`, with typed-text fallback |
| tool_1 (gaze tracker) | MediaPipe Face Landmarker (iris landmarks) for feature extraction + own ridge regression |
| tool_2 (app logic) | deterministic TypeScript: photo selection, ROI clustering, heatmap rendering, prompt composition |
| Persistence | in-memory session state in the browser; uploaded photos kept in memory as data URLs |
| Tests | vitest for ridge regression, ROI extraction, prompt composition, dialogue composition |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| photos | `Photo[]` (artifact visual)* | uploaded images (id, name, dataUrl) | `src/types.ts`, `src/App.tsx` |
| calibration_target | `CalibrationTarget` (artifact spatial) | 9 normalized screen points shown one at a time | `src/gaze/calibration.ts` |
| calibration_samples | `CalibrationSample[]` | eye feature vector + target point | `src/gaze/features.ts` |
| gaze_mapping | `GazeMapping` record | ridge weights for x and y, feature normalization, training error | `src/gaze/ridge.ts` |
| photo | `Photo` | currently viewed photo | `src/App.tsx` |
| gaze_samples | `GazeSample[]` | t, x, y in photo-normalized coords | `src/gaze/tracker.ts` |
| rois | `Roi[]` (selection spatial)* | clustered regions: box, centroid, dwell ms, share | `src/gaze/rois.ts` |
| heatmap | PNG data URL (artifact visual) | gaussian density overlay on the photo | `src/gaze/heatmap.ts` |
| summary_prompt, question_prompt, followup_prompt, closing_prompt | `PromptRecord` (instruction record) | task, images, dialogue, constraints | `server/prompts.ts` |
| summary, question, reply, closing | string (artifact language) | model text, validated non-empty and length-limited | `server/routes` |
| summary_audio, question_audio, reply_audio, closing_audio | spoken output (artifact audio) | speechSynthesis utterance | `src/speech.ts` |
| user_speech | recorded audio Blob (artifact audio) | MediaRecorder recording, replayable | `src/speech.ts` |
| user_text | string | transcript (editable before sending) | `src/components/Conversation.tsx` |
| dialogue | `Turn[]` (artifact language) | ordered transcript of speaker/text | `src/dialogue.ts` |
| next_photo | `Photo` | next photo in the list | `src/App.tsx` |

## Transformations

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | tool_1 extract → calibration_samples | `Calibration.tsx` + `extractFeatures()` |
| 1 | tool_1 train → gaze_mapping | `trainGazeMapping()` in `src/gaze/ridge.ts` |
| 1 | tool_2 select → photo | `selectPhoto()` in `src/flow.ts` |
| 1 | tool_1 extract → gaze_samples | `GazeViewer.tsx` (timed viewing, default 10 s) |
| 1 | tool_2 extract → rois | `extractRois()` in `src/gaze/rois.ts` |
| 1 | tool_2 translate → heatmap | `renderHeatmap()` in `src/gaze/heatmap.ts` |
| 2 | tool_2 compose → summary_prompt | `composeSummaryPrompt()` server/prompts.ts |
| 2 | model_1 generate → summary | `POST /api/generate` → `callModel()` |
| 2 | model_2 translate → summary_audio | `speak()` |
| 2 | tool_2 compose → question_prompt | `composeQuestionPrompt()` |
| 2 | model_1 generate → question | `callModel()` |
| 2 | model_2 translate → question_audio | `speak()` |
| 2 | human generate → user_speech | push-to-talk record button |
| 2 | model_3 translate → user_text | `transcribe()` |
| 2 | tool_2 compose → dialogue | `appendTurn()` src/dialogue.ts |
| 2 | tool_2 compose → followup_prompt | `composeFollowupPrompt()` |
| 2 | model_1 generate → reply ; model_2 → reply_audio ; human → user_speech_2 ; model_3 → user_text_2 ; compose → dialogue (loop) | same functions |
| 3 | tool_2 compose → closing_prompt | `composeClosingPrompt()` |
| 3 | model_1 generate → closing ; model_2 → closing_audio | `callModel()`, `speak()` |
| 3 | tool_2 select → next_photo | `selectNextPhoto()`; then process 1 restarts on it |

## Open choices and defaults

- Loop stop (process 2): ends when the user presses "Finish this photo" or after a max of 4 user turns (configurable).
- Process 1 re-entry from process 3: the existing gaze_mapping is reused for the next photo; "Recalibrate" is available.
- Mouse fallback for gaze (no webcam / testing): a toggle uses mouse position as gaze sample source.
- Images in model context: photo and heatmap are written to a temp dir and the CLI is allowed to `Read` them.
