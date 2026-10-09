# Plan — System X (children's artwork descriptions)

Design: `design.json` (4 processes, no references, no images).

## Stack (repository was empty)

- **Backend:** Node 20, built-in `node:http` only (no dependencies). `server/`.
- **Frontend:** a single mobile-first page, plain HTML/CSS/ES modules, served by the backend. `public/`.
- **Model provider:** one function `callModel()` in `server/model.js` that spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. The image is passed by path and read with the CLI's `Read` tool (only tool enabled).
- **Speech recognition tool:** the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) running while `MediaRecorder` captures audio. `public/transcribe.js`.
- **Persistence:** one folder per artwork under `data/artworks/<id>/` (photo, audio, `artwork.json` with version history).
- **Tests:** `node --test` for output validation, prompt building and the HTTP flow with a stubbed provider.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| artwork_photo | image file + URL | photo taken with the phone camera (`capture="environment"`) | `server/store.js`, `public/app.js` |
| artwork_prompt | string constant | instructions telling the model how to analyze children's art | `server/prompts.js` (`ARTWORK_PROMPT`) |
| title | string | generated artwork title | `artwork.json` → `title` |
| descriptive_description | string, versioned | detailed, literal description | `artwork.json` → `descriptive_description` (+ `history`) |
| creative_description | string, versioned | imaginative interpretation | `artwork.json` → `creative_description` (+ `history`) |
| questions | string[3], versioned | family discussion questions (exactly 3, validated) | `artwork.json` → `questions` |
| description_style | `"descriptive" \| "creative"` | which style is shown (default descriptive) | client state in `public/app.js` |
| recording_request | categorical (start/stop) | tap on Record button | `public/app.js` |
| audio_recording | audio blob/file | child's spoken explanation | `public/recorder.js`, stored `audio.webm` |
| transcript | string | speech-recognition text of the recording | `public/transcribe.js`, `artwork.json` → `transcript` |
| use_recording | categorical (tap) | choice to use the recording as context | `public/app.js` button |

## Transformations

| Process | Actor / op | Implementation | File |
| --- | --- | --- | --- |
| 1 Generate | `[model generate]~` | `generateArtworkDescriptions()` → `callModel()` | `server/operations.js` |
| 2 Switch style | `[human_1 select]` | segmented radio toggle, no request | `public/app.js` `setDescriptionStyle()` |
| 3 Record | `[human_1 specify]` | Record button | `public/app.js` |
| 3 Record | `[human_2 generate]` | child speaks; `MediaRecorder` captures | `public/recorder.js` |
| 3 Record | `[tool translate]` | Web Speech API transcription | `public/transcribe.js` |
| 4 Update | `[human_1 select]` | "Use recording to update" button | `public/app.js` |
| 4 Update | `[model modify]~` | `updateWithChildContext()` → `callModel()` | `server/operations.js` |

Loops from connections: after process 4 the user can rerun process 1 from the photo ("Start over from photo") and record again (process 3).

## Open choices (defaults taken)

- Provider: Claude Code CLI, default model, swappable via `server/model.js`.
- Persistence: filesystem JSON; current artwork id kept in `localStorage` so reload resumes.
- Layout: single-column mobile screen; photo → title → style toggle → description → questions → recording panel.
- Speech recognition language: `navigator.language`.
- Read aloud: relies on the phone's screen reader (semantic headings, focusable text, `aria-live` announcements); no custom TTS.
