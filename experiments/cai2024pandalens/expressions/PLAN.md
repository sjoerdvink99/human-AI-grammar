# PLAN — "System X" (wearable travel journal → blog)

The design has no goal, description, representation descriptions, references or images. Reading the
identifiers (`fpv`, `gaze`, `ambient_audio`, `speech`, `location`, `moment_records`, `blog`,
`travel_document`), the system is a **travel journaling assistant**: a first-person camera passively
watches the trip, captures interesting moments (or the traveller commands a capture), asks about
each moment by voice, and finally writes a blog in the traveller's style.

Because this must be a web app, the wearable is simulated in the browser:
first-person view = webcam (or a video file), gaze = pointer position over the viewfinder,
ambient audio / speech = microphone, location = browser geolocation.

## Stack (repository was empty — recommended default taken)

- Backend: Node 20 + Express, TypeScript run with `tsx` (`server/`).
- Frontend: Vite + React + TypeScript (`src/`), shared pure logic in `shared/`.
- Persistence: JSON files + media files under `data/`.
- Models: every model step goes through **one function** `callModel()` in `server/llm.ts`,
  which spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed.
  Images are passed as files the CLI may `Read`.
- Tests: vitest for the deterministic tools; `tsc --noEmit` for types.

## Representations

| id | type | contents | file |
|---|---|---|---|
| travel_preferences | string | free text about the trip and the traveller | shared/types.ts `Profile.travelPreferences` |
| interest_questions | string[] | 3–5 follow-up questions | `Profile.interestQuestions` |
| interest_answers | string | answers, joined Q/A text | `Profile.interestAnswers` |
| interest_options | string[] | 8–12 candidate interest categories | `Profile.interestOptions` |
| interest_categories | string[] ⊆ interest_options | chosen categories | `Profile.interestCategories` |
| style_preferences | string | how the user likes to write | `Profile.stylePreferences` |
| writing_examples | {label,text}[] | 3 sample paragraphs in different styles | `Profile.writingExamples` |
| writing_choice | index | chosen example | `Profile.writingChoice` |
| writing_style | string | style guide derived from the choice | `Profile.writingStyle` |
| question_examples | {label,text}[] | 3 example questions in different styles | `Profile.questionExamples` |
| question_choice | index | chosen example | `Profile.questionChoice` |
| question_style | string | questioning-style guide | `Profile.questionStyle` |
| fpv | JPEG frame | viewfinder frame | src/capture/CaptureView.tsx |
| gaze | {x,y,dwellMs} | pointer over the viewfinder | src/capture/gaze.ts |
| ambient_audio | AudioFeatures | acoustic summary of the last window | src/capture/audioFeatures.ts |
| speech | string + loudness | speech heard in the last window | src/capture/speech.ts |
| detected_objects | {name,matchesInterest,atGaze}[] | model_1 output | shared/types.ts |
| speech_emotion | enum | model_2 output | shared/types.ts `EMOTIONS` |
| audio_types | enum[] | model_3 output | shared/types.ts `AUDIO_TYPES` |
| scene_transition | "new_scene" \| "same_scene" | tool_3 output | shared/sceneTransition.ts |
| interest | "interesting" \| "not_interesting" | tool_1 evaluate output | shared/interest.ts |
| capture_command | "capture" | button / space key / voice "take a photo" | CaptureView |
| photo | JPEG file | captured frame | data/photos |
| comment_invitation | overlay | visual mic prompt on the photo | CaptureView |
| voice_comment | webm audio + transcript | the traveller's comment | data/audio |
| location / timestamp | {lat,lon} / ms | geolocation, Date.now() | |
| voice_transcript | string | model_4 output | |
| photo_labels / ocr_text | {description,score}[] / string | tool_2 output | |
| photo_caption | string | model_5 output | |
| ambient_category | enum | model_3 output | |
| moment_context | record | composed from the above | shared/types.ts `MomentContext` |
| moment_summary / question | string / string | model_6 output, versions kept | `MomentRecord` |
| moment_records | MomentRecord[] | the journal | data/moments.json |
| answer_audio / answer | audio / string | answer to the question | |
| moment_options | {momentId,text}[] | blog-worthy candidates | data/blog.json |
| selected_moments | momentId[] | user's choice | data/blog.json |
| blog | markdown, versions kept | the blog post | data/blog.json |
| revision_audio / revision | audio / string | spoken revision request | |
| travel_document | standalone HTML | blog + photos + moments | GET /api/travel-document |

## Transformations

| process | actor op | function / component | file |
|---|---|---|---|
| P1 | model_7 generate → interest_questions | `model7GenerateInterestQuestions` | server/processes/onboarding.ts |
| P1 | human specify → interest_answers | `SetupInterests` answer fields | src/setup/SetupInterests.tsx |
| P1 | model_7 generate → interest_options | `model7GenerateInterestOptions` | onboarding.ts |
| P1 | human select → interest_categories | chips in `SetupInterests` | |
| P2 | model_7 generate → writing_examples | `model7GenerateWritingExamples` | onboarding.ts |
| P2 | human select → writing_choice | radio cards in `SetupStyle` | src/setup/SetupStyle.tsx |
| P2 | model_7 translate → writing_style | `model7TranslateWritingStyle` | onboarding.ts |
| P2 | model_7 generate → question_examples | `model7GenerateQuestionExamples` | onboarding.ts |
| P2 | human select → question_choice | radio cards | SetupStyle |
| P2 | model_7 translate → question_style | `model7TranslateQuestionStyle` | onboarding.ts |
| P3 | model_1 extract → detected_objects | `model1ExtractObjects` | server/processes/sensing.ts |
| P3 | model_2 assign → speech_emotion | `model2AssignEmotion` | sensing.ts |
| P3 | model_3 assign → audio_types | `model3AssignAudioTypes` | sensing.ts |
| P3 | tool_3 extract → scene_transition | `tool3ExtractSceneTransition` | shared/sceneTransition.ts (run in browser) |
| P3 | tool_1 evaluate → interest | `tool1EvaluateInterest` | shared/interest.ts |
| P3/P4 | tool_1 execute → photo + comment_invitation | `tool1ExecuteCapture` | src/capture/CaptureView.tsx |
| P3/P4 | human specify → voice_comment | `VoiceInput` in invitation overlay | src/components/VoiceInput.tsx |
| P4 | human specify → capture_command | Capture button / space / voice command | CaptureView |
| P5 | model_4 translate → voice_transcript | `model4Translate` (browser speech recognition) | src/components/speech.ts |
| P5 | tool_2 extract → photo_labels + ocr_text | `tool2ExtractPhotoLabels` | server/processes/moments.ts |
| P5 | model_5 generate → photo_caption | `model5GenerateCaption` | moments.ts |
| P5 | model_3 assign → ambient_category | `model3AssignAmbientCategory` | moments.ts |
| P5 | tool_1 compose → moment_context | `tool1ComposeMomentContext` | shared/compose.ts |
| P5 | model_6 generate → summary + question | `model6GenerateSummaryQuestion` | moments.ts |
| P5 | tool_1 expand → moment_records_2 | `tool1ExpandRecords` | moments.ts |
| P6 | human specify → answer_audio | `VoiceInput` on a moment card | src/journal/JournalView.tsx |
| P6 | model_4 translate → answer | `model4Translate` | speech.ts |
| P6 | model_6 modify → summary_2 + question_2 | `model6ModifySummary` | moments.ts |
| P6 | tool_1 modify → records (loop) | `tool1ModifyRecord` | moments.ts |
| P7 | model_6 extract → moment_options | `model6ExtractMomentOptions` | server/processes/blog.ts |
| P7 | human select → selected_moments | checkboxes | src/blog/BlogView.tsx |
| P7 | model_6 generate → blog | `model6GenerateBlog` | blog.ts |
| P8 | human specify → revision_audio | `VoiceInput` | BlogView |
| P8 | model_4 translate → revision | `model4Translate` | speech.ts |
| P8 | model_6 modify → blog (loop) | `model6ModifyBlog` | blog.ts |
| P9 | tool_1 compose → travel_document | `tool1ComposeTravelDocument` | blog.ts |

## Open choices and defaults taken

- Model provider: Claude Code CLI behind `callModel`; haiku for fast classifiers (model_1/2/3, tool_2), sonnet for writing (model_5/6/7); overridable with env vars.
- model_4 (speech-to-text): Claude cannot hear audio, so it is the browser's Web Speech API, with a typed fallback.
- tool_2 (photo labels + OCR): no vision API/OCR is installed, so it is a Claude vision call with a strict schema, behind `tool2ExtractPhotoLabels`.
- model_2 / model_3 on audio: given the transcript and numeric acoustic features computed in the browser.
- Process 3 trigger: a sensing loop every 20 s while "Auto capture" is on, with a 60 s cooldown after a capture.
- Layout: four tabs — Setup (P1, P2), Capture (P3, P4), Journal (P5, P6), Blog (P7, P8, P9).
- Persistence: JSON files in `data/`.
