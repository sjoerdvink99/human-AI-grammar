# System X — smart-glasses travel writing assistant (browser prototype)

![Screenshot of the rebuilt app](screenshot.webp)

Implements `design.json` (Human-AI grammar). The glasses are simulated in the browser: webcam = first-person video,
mouse pointer over the view = gaze, microphone = speech + ambient sound, the overlay = glasses display,
the **Capture / Dismiss** buttons (keys `C` / `Esc`) = ring mouse.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # deterministic tool tests
```

Requirements: Node 20+, the `claude` CLI logged in (all model steps call `claude -p --output-format json`).
Use Chrome for speech recognition (Web Speech API); in other browsers type into the "Speak…" field.
Optional env: `MODEL_FAST` (default `haiku`, used by model_1/2/3/5 and tool_2), `MODEL_SMART` (default `sonnet`, model_6/7), `DATA_DIR`.

Use: **1 · Before the trip** (interests + styles) → **2 · On the trip** (start glasses, look around, talk; press C to capture manually)
→ **3 · After the trip** (request blog, choose moments, revise by voice, accept, export .docx).

## Design → code map

The single model function is `callModel()` in `server/model.js` (swap the provider there).

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_7 generate]~` travel_preferences → interest_questions* | `generateInterestQuestions` — server/processes/setup.js |
| 1 | `[human specify]` interest_answers | questionnaire form — public/js/setup.js `renderQuestions` |
| 1 | `[model_7 generate]~` → interest_options* (validated against `OBJECT_CLASSES`/`SOUND_CLASSES`) | `generateInterestOptions` — setup.js, server/vocab.js |
| 1 | `[human select]` → interest_categories* | chips — setup.js `renderOptions`; `POST /api/interests/categories` |
| 2 | `[model_7 generate]~` → writing_examples* | `generateWritingExamples` |
| 2 | `[human select]` → writing_choice | example cards — setup.js `chooseWriting` |
| 2 | `[model_7 translate]~` → writing_style | `translateWritingChoice` |
| 2 | `[model_7 generate]~` → question_examples* | `generateQuestionExamples` |
| 2 | `[human select]` → question_choice | setup.js `chooseQuestion` |
| 2 | `[model_7 translate]~` → question_style | `translateQuestionChoice` |
| 3 | `[model_1 extract]` fpv → detected_objects* | `detectObjects` — server/processes/capture.js |
| 3 | `[model_2 assign]` speech → speech_emotion | `classifySpeechEmotion` (features from public/js/audio.js `speechFeatures`) |
| 3 | `[model_3 assign]` ambient_audio → audio_types* | `classifyAudioTypes` (features from audio.js `ambientFeatures`) |
| 3 | `[tool_3 extract]` → scene_transition | `compareFrames` — server/tools/frames.js |
| 3 | `[tool_1 evaluate]` → interest | `evaluateInterest` — capture.js |
| 3 | `[tool_1 execute]` → photo + comment_invitation | `POST /api/analyze` keeps the frame; glasses.js `invite` (fades after 9 s) |
| 3/4 | `[human specify]` → voice_comment | speech.js `listen` inside glasses.js `invite` |
| 4 | `[human specify]` → capture_command | ring mouse — glasses.js `manualCapture` |
| 4 | `[tool_1 execute]` → photo + comment_invitation | `POST /api/photos` + `invite` (retake replaces the photo) |
| 5 | `[model_4 translate]` voice_comment → voice_transcript | Web Speech API — public/js/speech.js |
| 5 | `[tool_2 extract]` → photo_labels*, ocr_text | `labelAndOcr` — server/processes/moments.js |
| 5 | `[model_5 generate]~` → photo_caption | `captionPhoto` |
| 5 | `[model_3 assign]` → ambient_category | `classifyAmbientCategory` — capture.js |
| 5 | `[tool_1 compose]` → moment_context | `composeMomentContext` |
| 5 | `[model_6 generate]~` → moment_summary + question | `summarizeMoment` |
| 5 | `[tool_1 expand]` → moment_records_2 | `analyzeAndSaveMoment` (push record) |
| 6 | `[human specify]` answer_audio → `[model_4 translate]` answer | glasses.js `dialogue` + speech.js |
| 6 | `[model_6 modify]~` → moment_summary_2 + question_2 | `enrichMoment` (max 2 questions, `MAX_QUESTIONS`) |
| 6 | `[tool_1 modify]` → back to moment_records_2 | `enrichMoment` writes summary back, keeps `summaryHistory` |
| 7 | `[model_6 extract]~` → moment_options* | `listMomentOptions` — server/processes/blog.js |
| 7 | `[human select]` → selected_moments* | checkboxes — public/js/blog.js `renderOptions` |
| 7 | `[model_6 generate]~` → blog | `draftBlog` |
| 8 | `[human specify]` revision_audio → `[model_4 translate]` revision | blog.js "Speak a change" |
| 8 | `[model_6 modify]~` → blog (loop until Accept) | `reviseBlog`; versions kept, `revertBlog` |
| 9 | `[tool_1 compose]` → travel_document | `exportDocx` — server/tools/export.js; `GET /api/blog/export` |
