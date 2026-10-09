# Moments — a journal that notices

![Screenshot of the rebuilt app](screenshot.webp)

A context-aware life-logging journal built from the Human-AI grammar design in `design.json` ("System X").
The camera, microphone and location are watched for moments that match triggers the user chose. When one matches, the app takes a photo and asks for a voice note. Each capture becomes a journal entry, and the user can deepen it by answering the app's questions. Memories can then be woven into illustrated stories.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit tests + end-to-end API walkthrough with mocked models
```

Requirements:

* Node 20+.
* The `claude` CLI must be installed and logged in.
* For live speech transcription, a Chromium-based browser with the Web Speech API. Without it, the user types the text instead.

Camera and microphone need `localhost` or HTTPS.

Environment variables:

* `MODEL_FAST` (default `haiku`): used by model_1, model_2 and model_3.
* `MODEL_MAIN` (default `sonnet`): used by model_5, model_6 and model_7.
* `DATA_DIR` (default `./data`).
* `MOCK_MODELS=1`: replaces model calls with placeholder output.

`scripts/ui-walkthrough.mjs` is an optional browser walkthrough. It drives a fake camera and microphone in Chromium and needs `playwright-core`, which is not a project dependency.

## Model provider

Every model step calls `callModel()` in `server/llm.js`. It runs `claude -p --output-format json --json-schema <schema>` with `CLAUDECODE` removed from the environment. Images are passed as file paths that the model reads with the Read tool. Swap the provider by replacing that one function.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `(r1) → [model_7 generate]~ → (r2)*` | `server/models.js` `model7_generateQuestions`; UI `renderP1` (`public/app.js`) |
| 1 | `[human specify] → (r3)` | interview answer fields, `renderP1` |
| 1 | `(r3) → [model_7 generate]~ → (r4)*` | `model7_generateTriggers` (+ `validateTriggers`) |
| 1 | `[human select] → (r5)*` | trigger chips + `PUT /api/p1/triggers` |
| 2 | `(r6) → [model_7 generate]~ → (r7)*` | `model7_generatePurposes`; UI `renderP2` |
| 2 | `[human select] → (r8)` | purpose option cards |
| 2 | `[model_7 translate]~ → (r9)` | `model7_translateGoal` |
| 2 | `[model_7 generate]~ → (r10)*` | `model7_generateStyleSamples` |
| 2 | `[human select] → (r11)` | style option cards |
| 2 | `[model_7 translate]~ → (r12)` | `model7_translateStyleGuide` |
| 3 | sensing `r13 r14 r15 r16` | `public/sensing.js` (`grabFrame`, `getLocation`, `sampleAmbient`, `speechSince`), loop `tick()` in `app.js` |
| 3 | `[model_1 extract] → (r17)*` | `model1_extractVisualLabels` (vision) |
| 3 | `[model_2 assign] → (r18)` | `model2_assignSpeechLabel` |
| 3 | `[model_3 assign] → (r19)*` | `model3_assignSoundLabels` |
| 3 | `[tool_3 extract] → (r20)` | `server/tools.js` `tool3_extractPlaceLabel` |
| 3 | `[tool_1 evaluate] → (r21)` | `tool1_evaluateTriggers`; endpoint `POST /api/p3/sense` |
| 3/4 | `[tool_1 execute] → (r22) + (r23)` | `sensing.js` `tool1_executeCapture`, `app.js` `captureMoment` / `showCue` |
| 3/4 | `[human specify] → (r24)` | `voiceInput` widget in `renderPending` |
| 4 | `[human specify] → (r25)` | capture mode (Now / 3 s timer) + Capture button |
| 5 | `[model_4 translate] → (r29)` | `model4_translateSpeech` (see NOTES.md) |
| 5 | `[tool_2 extract] → (r30)* + (r31)` | `tool2_extractContext` |
| 5 | `[model_5 generate]~ → (r32)` | `model5_generateCaption` (vision) |
| 5 | `[model_3 assign] → (r33)` | `model3_assignSoundLabels` |
| 5 | `[tool_1 compose] → (r34)` | `tool1_composeMoment` |
| 5 | `[model_6 generate]~ → (r35) + (r36)` | `model6_generateEntry` |
| 5 | `[tool_1 expand] → (r28_2)*` | `tool1_expandMemories`; endpoint `POST /api/p5/moments` |
| 6 | `[human specify] → (r37)` | follow-up `voiceInput` in `renderMemoryDetail` |
| 6 | `[model_4 translate] → (r38)` | `model4_translateSpeech` |
| 6 | `[model_6 modify]~ → (r35_2) + (r36_2)` | `model6_modifyEntry` |
| 6 | `[tool_1 modify] → loop` | `tool1_modifyMemory` (keeps versions; restore in UI); `POST /api/p6/memories/:id/reply` |
| 7 | `[model_6 extract]~ → (r39)*` | `model6_extractThemes`; `POST /api/p7/themes` |
| 7 | `[human select] → (r40)*` | theme option cards, `renderThemes` |
| 7 | `[model_6 generate]~ → (r41)` | `model6_generateStory`; `POST /api/p7/stories` |
| 8 | `[human specify] → (r42)` | "Edit by voice" widget |
| 8 | `[model_4 translate] → (r43)` | `model4_translateSpeech` |
| 8 | `[model_6 modify]~ → (r41)` | `model6_modifyStory`; `POST /api/p8/stories/:id/edit` |
| 9 | `[tool_1 compose] → (r44)` | `tool1_composeStoryPage`; `GET /api/p9/stories/:id/page` |
