# Wayfarer — a travel journal built from "System X" (`design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

A first-person camera watches your trip. It photographs moments that match your interests, or takes a photo when you tell it to. It asks you about each moment by voice, then writes a travel blog in your own style that you can revise by voice and export.

The wearable is simulated in the browser:

- **first-person view:** webcam, or a video file
- **gaze:** the pointer over the viewfinder
- **ambient sound and speech:** microphone
- **location:** browser geolocation

## Run

```bash
npm install
npm run dev          # http://localhost:5173 (Vite) + API on :5174
# or
npm run build && npm start   # everything on http://localhost:5174
```

Requirements:

- Node 20+.
- The `claude` CLI installed and logged in. Every model step calls `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Use Chrome for speech recognition. Other browsers fall back to typing.

You can override the model for each role with environment variables: `MODEL_MODEL_6=opus`, or `MODEL_ALL=sonnet` for all of them. `DATA_DIR` sets where the journal is stored (default `./data`).

```bash
npm run typecheck && npm test
```

## Usage

1. **Setup** (processes 1 and 2): describe your trip, answer the follow-up questions, and choose interest categories. Then describe how you like to write, and pick a sample paragraph and a sample question.
2. **Capture** (processes 3 and 4): start the first-person view.
   - **Manual capture:** press 📸 or the space bar, or say "take a photo".
   - **Auto capture:** checks the scene every 20 s and captures when the scene is interesting.
   - **After each capture:** you're invited to record a spoken comment.
3. **Journal** (processes 5 and 6): each moment is processed (labels, caption, ambient sound, summary). Answer its questions by voice. Each answer rewrites the summary and brings the next question.
4. **Blog** (processes 7, 8 and 9): get suggested moments and tick the ones you want, then write the blog. Revise it by voice; every version is kept and can be restored. Open or download the travel document.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[model_7 generate]~` interest_questions | `model7GenerateInterestQuestions` — server/processes/onboarding.ts |
| 1 | `[human specify]` interest_answers | src/setup/SetupInterests.tsx |
| 1 | `[model_7 generate]~` interest_options | `model7GenerateInterestOptions` — onboarding.ts |
| 1 | `[human select]` interest_categories | chips in SetupInterests; checked against the options in `POST /api/p1/categories` |
| 2 | `[model_7 generate]~` writing_examples | `model7GenerateWritingExamples` — onboarding.ts |
| 2 | `[human select]` writing_choice | src/setup/SetupStyle.tsx |
| 2 | `[model_7 translate]~` writing_style | `model7TranslateWritingStyle` |
| 2 | `[model_7 generate]~` question_examples | `model7GenerateQuestionExamples` |
| 2 | `[human select]` question_choice | SetupStyle |
| 2 | `[model_7 translate]~` question_style | `model7TranslateQuestionStyle` |
| 3 | `[model_1 extract]` detected_objects | `model1ExtractObjects` — server/processes/sensing.ts |
| 3 | `[model_2 assign]` speech_emotion | `model2AssignEmotion` — sensing.ts |
| 3 | `[model_3 assign]` audio_types | `model3AssignAudioTypes` — sensing.ts |
| 3 | `[tool_3 extract]` scene_transition | `tool3ExtractSceneTransition` — shared/sceneTransition.ts (runs in the browser) |
| 3 | `[tool_1 evaluate]` interest | `tool1EvaluateInterest` — shared/interest.ts |
| 3, 4 | `[tool_1 execute]` photo + comment_invitation | `tool1ExecuteCapture` — src/capture/CaptureView.tsx |
| 3, 4 | `[human specify]` voice_comment | `VoiceInput` in the invitation overlay |
| 4 | `[human specify]` capture_command | 📸 button / space bar / voice "take a photo" in CaptureView |
| 5 | `[model_4 translate]` voice_transcript | `Model4Translate` — src/components/speech.ts (browser speech recognition) |
| 5 | `[tool_2 extract]` photo_labels + ocr_text | `tool2ExtractPhotoLabels` — server/processes/moments.ts |
| 5 | `[model_5 generate]~` photo_caption | `model5GenerateCaption` — moments.ts |
| 5 | `[model_3 assign]` ambient_category | `model3AssignAmbientCategory` — moments.ts |
| 5 | `[tool_1 compose]` moment_context | `tool1ComposeMomentContext` — shared/compose.ts |
| 5 | `[model_6 generate]~` moment_summary + question | `model6GenerateSummaryQuestion` — moments.ts |
| 5 | `[tool_1 expand]` moment_records_2 | `tool1ExpandRecords` — moments.ts |
| 6 | `[human specify]` answer_audio | `VoiceInput` on each moment — src/journal/JournalView.tsx |
| 6 | `[model_4 translate]` answer | `Model4Translate` |
| 6 | `[model_6 modify]~` summary_2 + question_2 | `model6ModifySummary` — moments.ts |
| 6 | `[tool_1 modify]` (loop) | `tool1ModifyRecord` — moments.ts |
| 7 | `[model_6 extract]~` moment_options | `model6ExtractMomentOptions` — server/processes/blog.ts |
| 7 | `[human select]` selected_moments | checkboxes — src/blog/BlogView.tsx |
| 7 | `[model_6 generate]~` blog | `model6GenerateBlog` — blog.ts |
| 8 | `[human specify]` revision_audio | `VoiceInput` in BlogView |
| 8 | `[model_4 translate]` revision | `Model4Translate` |
| 8 | `[model_6 modify]~` blog (loop) | `model6ModifyBlog` — blog.ts |
| 9 | `[tool_1 compose]` travel_document | `tool1ComposeTravelDocument` — blog.ts, `GET /api/travel-document` |

All model calls go through `callModel()` in `server/llm.ts`.
