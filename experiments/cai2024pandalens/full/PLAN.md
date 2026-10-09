# PLAN — System X (smart-glasses travel-blog assistant), browser prototype

The design targets smart glasses. No glasses are available, so the app **simulates the glasses in a browser**:
webcam = first-person video (fpv), mouse pointer over the video = gaze, microphone = speech + ambient audio,
on-screen "ring mouse" buttons / keyboard = ring mouse, an overlay on the video = the glasses HUD.

## Stack (repo was empty → defaults taken)

- Node 20 + Express backend (`server/`), plain ES-module HTML/JS/CSS frontend (`public/`), no build step.
- Every model step goes through **one function** `callModel()` in `server/model.js`, which runs
  `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
  Images are passed by file path and read by the CLI's `Read` tool.
- Persistence: `data/state.json` + `data/photos/*.jpg` (single user, local).
- Word export: `docx` npm package.

## Representations

| id | type | contents | file |
|---|---|---|---|
| travel_preferences | string | free text | public/js/setup.js, server/state |
| interest_questions | string[] | 4–6 questions | server/processes/setup.js |
| interest_answers | {question,answer}[] | answers | public/js/setup.js |
| interest_options | {objects:string[],sounds:string[]} | validated against fixed vocabularies `OBJECT_CLASSES`, `SOUND_CLASSES` | server/vocab.js |
| interest_categories | {objects:string[],sounds:string[]} | user-picked subset | state.json |
| style_preferences | string | free text | state.json |
| writing_examples | {name,text}[] | 4 samples | server/processes/setup.js |
| writing_choice | string (name) | one of examples | |
| writing_style | string | instruction | state.json |
| question_examples / question_choice / question_style | same pattern | | |
| fpv | webcam video frames | | public/js/glasses.js |
| gaze | {x,y} normalized | pointer position | public/js/glasses.js |
| ambient_audio | acoustic feature summary (rms, zcr, centroid, band energies) | | public/js/audio.js |
| speech | recent transcript + prosody features (pitch, energy, rate) | | public/js/audio.js |
| detected_objects | {label,box}[] labels from OBJECT_CLASSES | | server/processes/capture.js |
| speech_emotion | one of EMOTIONS | | |
| audio_types | subset of SOUND_CLASSES | | |
| scene_transition | boolean | frame diff > threshold | server/tools/frames.js |
| interest | {interesting:boolean, reasons[]} | rule-based | server/processes/capture.js |
| photo | jpeg file | | data/photos |
| comment_invitation | HUD bubble | fades after 8 s | public/js/glasses.js |
| capture_command | "capture" / "retake" | ring mouse | |
| voice_comment / answer_audio / revision_audio | microphone speech | | |
| voice_transcript / answer / revision | string | | |
| location | {lat,lon,label} | geolocation or manual place name | |
| timestamp | ms number | | |
| photo_labels | {name,score}[] | | |
| ocr_text | string | | |
| photo_caption | string | | |
| ambient_category | one of SOUND_CLASSES | | |
| moment_context | record of all above | | |
| moment_summary | string | | |
| question | string | | |
| moment_records | Moment[] | id, photo, context, summary, dialogue[], summaryHistory[] | state.json |
| moment_options | {id,summary}[] | | |
| selected_moments | id[] | | |
| blog | {versions:string[]} | earlier versions kept | state.json |
| travel_document | .docx | | server/tools/export.js |

## Transformations

| Proc | Actor op | Code |
|---|---|---|
| 1 | model_7 generate questions | `generateInterestQuestions` server/processes/setup.js |
| 1 | human specify answers | Before-trip tab form |
| 1 | model_7 generate options | `generateInterestOptions` (validated vs vocab) |
| 1 | human select | chip toggles |
| 2 | model_7 generate writing examples | `generateWritingExamples` |
| 2 | human select | example cards |
| 2 | model_7 translate | `translateWritingChoice` |
| 2 | model_7 generate question examples | `generateQuestionExamples` |
| 2 | human select | cards |
| 2 | model_7 translate | `translateQuestionChoice` |
| 3 | model_1 extract | `detectObjects` (image → labels+boxes) |
| 3 | model_2 assign | `classifySpeechEmotion` (transcript + prosody features) |
| 3 | model_3 assign | `classifyAudioTypes` (acoustic features) |
| 3 | tool_3 extract | `compareFrames` server/tools/frames.js |
| 3 | tool_1 evaluate | `evaluateInterest` (rules) |
| 3 | tool_1 execute | client takes photo + shows invitation |
| 3/4 | human specify voice comment | speak while invitation shown |
| 4 | human specify capture_command | ring-mouse Capture/Retake |
| 4 | tool_1 execute | `capturePhoto` public/js/glasses.js |
| 5 | model_4 translate | browser Web Speech API (see deviations) |
| 5 | tool_2 extract | `labelAndOcr` |
| 5 | model_5 generate | `captionPhoto` |
| 5 | model_3 assign | `classifyAmbientCategory` |
| 5 | tool_1 compose | `composeMomentContext` |
| 5 | model_6 generate | `summarizeMoment` (summary + question, uses question_style) |
| 5 | tool_1 expand | append record |
| 6 | human specify / model_4 / model_6 modify / tool_1 modify | `enrichMoment`, max 2 questions, stop on 20 s silence |
| 7 | model_6 extract | `listMomentOptions` |
| 7 | human select | checkboxes |
| 7 | model_6 generate | `draftBlog` |
| 8 | human specify / model_4 / model_6 modify | `reviseBlog`, loop until Accept; versions kept |
| 9 | tool_1 compose | `exportDocx` |

## Deviations forced by the environment (defaults taken)

- **model_4 speech recognition**: Claude cannot hear audio; uses the browser's Web Speech API (Chrome) with a typed fallback.
- **model_2 / model_3 audio models**: browser computes acoustic features; Claude classifies from those features (and the transcript for emotion).
- **tool_2 image labeling + OCR API**: implemented as a vision call through `callModel` (stand-in for a cloud vision API).
- Layout: three tabs — Before trip / On trip (glasses simulator) / After trip.
