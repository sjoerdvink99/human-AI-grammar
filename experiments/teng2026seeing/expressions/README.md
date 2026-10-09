# System X — gaze-aware assistant with object memory

![Screenshot of the rebuilt app](screenshot.webp)

A browser simulation of a wearable, proactive assistant, built from the Human-AI grammar design in `design.json`. In each cycle it:

1. sees what you see (webcam or video file);
2. notices what you attend to (pointer dwell as a gaze proxy, or naming an object in speech);
3. recalls what it remembers about that object (object cards);
4. gives spoken and AR-overlay feedback;
5. watches your reaction;
6. updates its memory, then starts again.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for tools and memory
npm run check        # syntax check of all modules
```

Requirements:
- Node 20+.
- The `claude` CLI must be installed and logged in. Every Claude model step runs through `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- Chrome is recommended, because it supports the Web Speech API. Other browsers can use the "type what you would say" field instead.

Environment variables:
- `MODEL` (default `haiku`)
- `MODEL_TIMEOUT_MS`
- `PORT`
- `CARDS_FILE` (default `data/object_cards.json`)

To use the app:
1. Click **Start camera + mic** or **Use video file**.
2. Click **Run one cycle**, or tick **Continuous**.
3. After the dashed detection boxes appear, rest the pointer on an object for about 0.7 s, or say or type a question that names an object.

The **Pipeline** panel shows every step's output. Click a step to see its JSON. Click a cycle in **Cycle history** to look at earlier rounds again.

## Design → code map

| # | Transformation | Implementation |
|---|---|---|
| 1 | `[model_1 extract]` video_stream → object_detections* | `model1Extract` in `server/steps.js` (`POST /api/model_1/extract`) |
| 2 | `[tool_1 translate]` audio_stream → user_instruction | `Sensors.startSpeech` + `tool1Transcribe` in `public/js/sensors.js` |
| 3 | `[tool_2 select]` gaze_points* + object_detections* + user_instruction → attention_event | `tool2SelectAttention` in `public/js/tools.js` |
| 4 | `[model_2 extract]~` → current_state | `model2Extract` in `server/steps.js` |
| 5 | `[model_3 translate]` current_state → object_embedding | `model3Embed` in `server/steps.js` |
| 6 | `[tool_3 match]` object_embedding + object_cards* → memory_match | `tool3Match` in `server/tools.js` |
| 7 | `[model_2 compose]~` → contextual_state | `model2Compose` in `server/steps.js` |
| 8 | `[model_2 select]` → feedback_strategy | `model2SelectStrategy` in `server/steps.js` |
| 9 | `[model_2 generate]~` → feedback_text | `model2Generate` in `server/steps.js` |
| 10 | `[model_4 translate]` feedback_text → speech_feedback | `model4Speak` in `public/js/feedback.js` (browser speech synthesis) |
| 11 | `[tool_4 translate]` → ar_feedback | `tool4RenderAR` + `drawAR` in `public/js/feedback.js` |
| 12 | `[human act]` → user_reaction | `reactionWindow` in `public/js/app.js` |
| 13 | `[model_2 evaluate]~` → outcome | `model2Evaluate` in `server/steps.js` |
| 14 | `[model_2 modify]~` → object_cards* (loop) | `model2ModifyCards` in `server/steps.js` + `applyCardChange` in `server/memory.js` |

The cycle orchestration, in process order, is in `runCycle()` in `public/js/app.js`. The model provider can be swapped by changing `callModel()` in `server/llm.js`.
