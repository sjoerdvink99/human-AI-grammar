# System X — continuous situated assistance

![Screenshot of the rebuilt app](screenshot.webp)

A web prototype of the AR assistant described in `design.json`. The webcam is the first-person view, the mouse pointer stands in for gaze, and pressing and holding on an object stands in for handling it. A canvas over the video plays the role of the AR display. Every model step calls the local Claude Code CLI through one function, `server/llm.js#callModel`.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # tool and schema tests
npm run check        # syntax check of all modules
```

Requirements: Node 20+ and the `claude` CLI, logged in. Use Chrome, Edge or Safari for speech recognition; in other browsers, type into the "…or type what you say" field. Without a camera, use **Use image** to load a photo as the first-person view.

Environment: `MODEL` (default `sonnet`), plus `MODEL_1` … `MODEL_4` to give each model role its own model. Also `MODEL_TIMEOUT_MS` and `MEMORY_FILE` (default `data/object_cards.json`).

## How to use

1. Press **Start session** and allow the camera and microphone. The assistant segments the view every 10 s; press **Rescan objects** to segment now.
2. Rest the pointer on an object for 1.5 s (*look*), press and hold on it for 0.6 s (*handle*), or speak while pointing at it (*speech*). Any of these starts an assistance cycle, shown step by step in the right-hand panel.
3. The guidance is drawn on the object and/or spoken. A 10 s reaction window opens: keep working, speak, or use **That helped / Not helpful / Correct**.
4. The assistant evaluates the outcome and creates or revises an object memory card, then goes back to watching. Press **Task complete** to stop.

## Design → code

| # | Transformation | Implementation |
|---|---|---|
| 1 | `[model_1 extract]` video_stream → object_detections* | `segmentObjects` in `server/steps.js`, POST `/api/segment`, called from `segment()` in `public/app.js` |
| 2 | `[tool_1 translate]` audio_stream → user_instruction | `startSpeechToText` / `onUtterance` in `public/app.js` (Web Speech API) |
| 3 | `[tool_2 select]` gaze_points* + object_detections* + user_instruction → attention_event | `detectAttentionEvent` in `shared/tools.js` (run at 30 Hz in `public/app.js`) |
| 4 | `[model_2 extract]~` → current_state | `extractCurrentState` in `server/steps.js` |
| 5 | `[model_3 translate]` → object_embedding | `embedObject` in `server/steps.js` (24 named dimensions, `EMBEDDING_DIMS`) |
| 6 | `[tool_3 match]` → memory_match | `matchMemory` / `cosineSimilarity` in `shared/tools.js` |
| 7 | `[model_2 compose]~` → contextual_state | `composeContext` in `server/steps.js` |
| 8 | `[model_2 select]` → feedback_strategy | `selectStrategy` in `server/steps.js` |
| 9 | `[model_2 generate]~` → feedback_text | `generateFeedback` in `server/steps.js` |
| 10 | `[model_4 translate]` → speech_feedback | `translateToSpeech` in `server/steps.js`, played by `speak` in `public/ar.js` |
| 11 | `[tool_4 translate]` → ar_feedback | `drawOverlay` / `renderAR` in `public/ar.js` |
| 12 | `[human act]` → user_reaction | `startReaction` / `finishReaction` in `public/app.js` |
| 13 | `[model_2 evaluate]~` → outcome | `evaluateOutcome` in `server/steps.js`, POST `/api/reflect` |
| 14 | `[model_2 modify]~` → object_cards* (loop) | `updateMemory` in `server/steps.js` and `upsertCard` in `server/memory.js` |

Steps 4–10 stream from POST `/api/cycle` as NDJSON, one line per finished step. Output schemas live in `server/schemas.js`, and there is one system prompt per operation in `server/prompts.js`.
