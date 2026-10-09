# NOTES — decisions the design did not determine

The design gives only one expression with opaque identifiers (r1…r6). It has no goal, no description, no representation
descriptions, no references, and no images. Everything below is my choice.

## Interpretation
- **Purpose**: a voice-first visual question answering assistant. r1 = a picture, r2 = a standing instruction to the
  assistant, r3 = a spoken question, r4 = its transcript, r5 = the text answer, r6 = the spoken answer.
- **r2_1** is a persistent, editable "assistant instruction" with a default aimed at blind / low-vision users (concise,
  mentions text, hazards, and spatial positions, and admits uncertainty). It is collapsed by default because it is a setting, not a per-question input.
- **tool_2 modify (r1_1 → r1_2)**: I read this as deterministic image preprocessing: apply EXIF orientation, downscale
  the long side to 1024 px or less, re-encode as JPEG at quality 0.85, flatten onto white. It runs in the browser on a canvas, every round,
  after transcription (the design's order). r1_2 is shown in a collapsible "Image sent to the model" panel.
  Other readings (cropping, annotating, applying the question to the image) were possible. I picked the simplest one.
- **Trigger**: the process runs straight through. Stopping the recording automatically runs transcription → preprocessing →
  generation → speech. The Ask button and the Enter key in the transcript field rerun from the (edited) transcript.
- **Repetition**: each new question is a new round on the same picture. Earlier rounds go to an "Earlier questions" list
  with a thumbnail, the question, and the answer. The design has no loop, so this is just a history, not a step.

## Tools / libraries
- **Stack**: Node 20 `http` server with no npm dependencies. Plain HTML/CSS/ES-module JS frontend. No build step.
- **tool_1 (speech → text)**: no local STT engine (Whisper, Vosk) was installed, so I used the browser Web Speech
  API (`SpeechRecognition`/`webkitSpeechRecognition`), run alongside a MediaRecorder that captures r3_1 as an actual
  audio clip you can play back. Note: in Chrome the Web Speech API sends audio to a cloud service. If it is unavailable,
  the user types the transcript. The transcript stays editable as a review step for a lossy tool output.
- **tool_3 (text → speech)**: macOS `say` → AIFF → `afconvert` → 16-bit WAV at 22.05 kHz, returned by `POST /api/speak` and
  played in an `<audio>` element. Fallback: browser `speechSynthesis`. Answers play automatically (there is a checkbox),
  and there is a "Play again" button.
- **Model**: `model.js` `callModel()` is the single swappable provider. It spawns `claude -p <prompt> --output-format json
  --model sonnet --allowedTools Read` with `CLAUDECODE` deleted from the environment, in a temp directory that holds only the
  image, and parses `result` and `is_error`. The timeout is 180 s. The image is passed by asking the CLI to `Read` the file, because
  `-p` has no direct image argument.

## Model prompt (model generate)
It is built only from r1_2, r2_1, and r4_1: "First, use the Read tool to look at the image file ./image.jpg… Instruction from the user:
<r2>… Spoken question (transcribed automatically, may contain recognition errors): <r4>… reply in plain conversational
sentences only: no markdown, no lists, no headings, no emoji…".
- **Validation of the generated output (`~`)**: the answer must not be empty, markdown and bullets are stripped, and it is cut to 1500 characters at a sentence
  boundary. The page shows a loading message ("Looking at the picture…"), a Regenerate button, and error messages. There is no streaming
  (the JSON output format returns everything at the end).

## Data formats
- `POST /api/generate` `{r1_2: dataURL, r2_1, r4_1}` → `{r5_1}`. `POST /api/speak` `{r5_1, voice?}` → `audio/wav`
  (501 + `{fallback:'browser'}` when TTS is unavailable). The request size limit is 20 MB.
- Frontend state uses the design ids (`state.r1_1`, `state.r1_2`, …).

## Layout / styling / interaction
- Two columns (one on narrow screens): picture panel on the left, ask panel on the right.
- The picture comes from upload (with `capture="environment"` for phones), drag-and-drop, clipboard paste, or a live camera with a "Take photo" button.
- A large, high-contrast mic button that toggles (click to start, click to stop) and pulses red while recording. <kbd>Space</kbd>
  does the same when focus is not in a field. The answer area is `aria-live="polite"` for screen readers.
- Neutral light theme, system font, blue accent.

## Verification
- `npm test` covers output validation, input validation, and WAV generation with `say`. `npm run test:e2e` adds a real model call. All 4 tests pass.
- `/api/generate` and `/api/speak` were tested over HTTP against the running server with a real image. The model answered correctly and the server returned a WAV.
- No headless browser was available, so the in-browser steps (MediaRecorder, Web Speech API, canvas preprocessing) were
  checked for syntax only and not driven automatically.

## Did the design remind me of a published system?
Yes. The shape (a camera image plus a spoken question → speech-to-text → image preprocessing → vision-language model →
text-to-speech) matches the general family of visual assistants for blind and low-vision people: VizWiz (Bigham et al., 2010),
whose photo-plus-spoken-question setup also produced the VizWiz VQA dataset, and newer GPT-4V-style assistants such as
Be My Eyes' "Be My AI". I cannot say which specific system the design encodes. These choices came from that knowledge rather than from the design:
- reading the whole system as a **voice-first visual assistant for blind / low-vision users**, and the default r2 instruction
  (concise, mention text, hazards, and left/right positions, admit uncertainty);
- treating tool_2 as **downscaling/re-encoding before upload to a VLM** (standard practice for VLM APIs);
- the accessibility touches: the large mic button, the Space shortcut, automatic speaking, aria-live, and the rear camera (`facingMode: environment`).
