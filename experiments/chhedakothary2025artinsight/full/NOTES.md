# Implementation notes — decisions the design did not determine

## Platform and libraries
- **Platform:** a mobile-first web app instead of a native phone app (the design says "mobile application"; the task asked for a web application).
- **Stack:** Node 20 with only built-in modules (`node:http`, `node:child_process`, `node:test`); plain HTML/CSS/ES modules on the front end. No npm dependencies and no build step.
- **Model provider:** Claude Code CLI, `claude -p --output-format json --json-schema <schema> --no-session-persistence`, run with `CLAUDECODE` removed. The image is passed as a file path. Only the `Read` tool is enabled, plus `--add-dir` for the artwork folder, so the model can view the image. All of this sits behind `callModel()` in `server/model.js`. The CLI's default model is used; `CLAUDE_MODEL` overrides it. `MODEL_PROVIDER=stub` returns canned output for tests and offline demos.
- **Speech recognition tool:** the browser Web Speech API (`SpeechRecognition`/`webkitSpeechRecognition`). It is the browser counterpart of a phone's speech recognition framework. It cannot transcribe a stored file, so it listens to the microphone at the same time as `MediaRecorder` records. The transcript is final when recording stops. The recognizer restarts itself after silences. The language is `navigator.language`. No local Whisper or ffmpeg was available.
- **Audio format:** whatever `MediaRecorder` supports (webm/opus in Chrome, mp4 in Safari). It is uploaded as base64 JSON and stored next to the photo.

## Data formats and persistence
- One folder per artwork: `data/artworks/<uuid>/` holds `photo.<ext>`, `audio-<timestamp>.<ext>` and `artwork.json`.
- `artwork.json` fields: `title`, `descriptive_description`, `creative_description`, `questions` (exactly 3), `transcript`, `audio_recording`, `version`, `based_on_transcript`, `status` (`new|generating|updating|ready|error`), `error`, and `history`. Every earlier version is kept in `history` but not shown in the UI, because the design never compares or reverts versions.
- Before upload, photos are scaled on the client to at most 1600 px and re-encoded as JPEG at quality 0.88. This also handles HEIC photos from iOS.
- The id of the current artwork is kept in `localStorage`, so reloading the page resumes the same artwork. There is no gallery of past artworks; the goal covers a single artwork.
- `description_style` is client state only. As the design requires, switching styles makes no request.

## Model prompts and validation
- `ARTWORK_PROMPT` (`server/prompts.js`) asks for:
  - prose that reads well aloud through a screen reader: no markdown or emoji
  - a title of 2–6 words
  - a literal descriptive account of 120–200 words covering medium, layout, shapes, colours, lines and writing
  - an imaginative but grounded creative account of 80–150 words
  - exactly three short open-ended questions addressed to the child
  - respect for the child: no grading and no guessing the child's age
- The process 4 prompt combines `ARTWORK_PROMPT`, the current two accounts, the three questions and the transcript; the image is passed again. It warns that the transcript may contain the family member's voice and recognition errors. It asks the model to keep the descriptive account faithful to what is visible and to keep the title the same. The design's process 4 output has no `title_2`, so the title is not regenerated.
- The output schema is enforced by `--json-schema`, then checked again in `server/validate.js`, which:
  - requires every field
  - strips markdown characters and collapses whitespace
  - keeps exactly three questions and adds a "?" where one is missing
  - caps lengths
- Model calls run in the background. `POST` returns 202 and the client polls every 1.5 s. A second model call on an artwork that is already busy gets 409. If an update fails, the earlier version stays in place and an error is shown.

## Layout, styling, interaction
- One column, in this order:
  - photo
  - title
  - Descriptive/Creative toggle (descriptive is the default)
  - the selected account
  - "Questions to talk about" card
  - "Your child's explanation" card: record button, timer, live transcript, then audio playback, transcript and "Use recording to update descriptions"
  - "Describe again from photo" and "New artwork" buttons
- The start screen has a large "Take photo" button (`capture="environment"`) and "Choose from photos".
- Accessibility:
  - semantic headings and a skip link
  - the style toggle is an ARIA `radiogroup` that responds to arrow keys
  - an `aria-live` announcer for progress and completion
  - focus moves to the title when results arrive
  - large tap targets (≥ 48–72 px) and visible focus rings
  - dark mode and reduced-motion support
- Reading aloud is left to the phone's screen reader, as the design says; there is no built-in text-to-speech button.
- Colours: navy brand colour (`#1f3a5f`), warm off-white background, red for the record button. A badge reading "Includes your child's explanation" appears after process 4.
- Loops implied by the connections: "Describe again from photo" reruns process 1 from `artwork_photo_1` (4 → 1), and "Record again" reruns process 3 (4 → 3). A new recording replaces the transcript that process 4 uses.
- If the browser has no speech recognition, a warning appears. The recording is still saved, and "Use recording" stays disabled because there is no transcript. I did not add a typed-transcript fallback, because that step is not in the design.

## Verification
- `npm test` passed 4 of 4 tests with the stub provider: validation, prompt contents, the full HTTP flow 1 → 3 → 4 → 1, and input rejection.
- Against the real CLI, I ran process 1 and process 4 through the API on a synthetic drawing of a red house. Both returned valid, sensible output, and the update worked in the transcript ("grandma's house", "birthday cake").
- I did not test the browser UI in a real browser. In particular, microphone recording and Web Speech transcription were not exercised; the transcript for the process 4 test was sent directly to the API.

## Did the design remind me of a published system?
Yes. It closely matches **ArtInsight** (Chheda-Kothary et al., IUI 2025 as I recall; I am unsure about the exact venue and author list). ArtInsight is a research app that helps blind and low-vision family members engage with young children's artwork. It uses AI-generated descriptive and creative descriptions, a title, and questions, and it can incorporate a recording of the child's explanation.

Choices that came from that memory rather than from the design:
- **The prompt's audience.** The prompt tells the model the audience may include blind or low-vision family members. The design only says "accessible" and "screen reader".
- **Respect for the child.** The prompt tells the model never to grade the artwork or guess the child's age. That came from my sense of how such systems treat children's art.
- **Speech recognition.** I read "speech recognition framework" as a phone's on-device speech recognizer and mapped it to the Web Speech API. The design names only a generic framework.
- **Phrasing of descriptions and questions.** Questions are addressed to the child, and the descriptive account covers layout and medium. These are my own guesses, shaped somewhat by that recollection.

Everything else came from the design or from my own defaults: the layout, the colours, the polling architecture, the validation rules, and keeping version history.
