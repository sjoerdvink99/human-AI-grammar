# NOTES: decisions the design did not determine

The design contains only four expressions. It has no goal, system description, process
descriptions, representation descriptions, references, or images. Everything below is my choice.

## Interpretation of the system
- **Domain and purpose.** The design names an artwork photo, a prompt, a title, descriptive and
  creative descriptions, and questions. I read it as a tool for writing descriptions of artworks
  (for gallery labels or accessible alt text), where the artist can add their own voice.
- **human_1 vs human_2.** human_1 is the *describer* (curator, educator, or the artist working on
  labels), who runs the main workspace. human_2 is the *recorder* (for example the artist), who uses
  a separate recorder page opened from a shareable link. Both can be the same person in the same
  browser.
- **descriptive vs creative.** "Descriptive" means an objective visual description with no
  interpretation. "Creative" means interpretive and evocative, with mood, meaning, and sensory
  metaphor.
- **questions.** Open questions a viewer might ask that the image cannot answer by itself (intent,
  process, context). There are 3–5 in the prompt; validation accepts 3–6.
- **What description_style does.** The design only records the selection. In the app it highlights
  the chosen card, persists, and appears on reload. It does not feed later model steps, because
  `description_style_1` is not in process 4's input state.
- **recording_request categories.** These are a fixed set I invented: `intent` (artist intent),
  `technique` (materials and technique), `story` (story behind the work), and `feelings`. The
  recorder sees the request, but the request is not sent to the revise prompt, because it is not in
  process 4's state.
- **use_recording.** The values are `use` and `ignore`. `use` triggers `[model modify]~`. `ignore`
  records the decision and keeps the `_1` texts. After a revision the button becomes "Revise again
  with recording".
- **title in process 4.** `title_1` is not in process 4's output state, so a revision carries the
  title forward unchanged and does not re-prompt for it.
- **artwork_prompt in process 4.** It is in the input state, so it goes into the revise prompt. It
  is absent from the output state, which I treat as not displayed as changed. It stays on screen and
  can be edited for the next round of process 1.
- **Loops and connections.** "Process 1 continues from process 4 through artwork_photo_1" is a
  "Generate again" button that reuses the same photo, and the instruction can be edited first.
  "Process 3 continues from process 4" means a new request or recording can be made at any time;
  "Record again" replaces the recording and clears the transcript and the use/ignore decision.
  A new generation also clears `use_recording`.
- **Sequencing.** Process 1 starts automatically after upload. Processes 2 and 3 are available once
  their inputs exist. A recording can only be uploaded after a request has been chosen, which
  enforces `recording_request` → `audio_recording`. Process 4 is available once a transcript and at
  least one description version exist.

## Stack and libraries
- Backend: Node 20, Express 5, TypeScript run with `tsx`, and `multer` for image upload.
- Frontend: React 19, Vite, and hand-written CSS. There is no router library; routing uses the URL
  hash (`#/`, `#/artwork/:id`, `#/record/:id`).
- Tests: vitest (output validation, JSON extraction, and WAV decoding).
- Persistence: one JSON file per artwork in `data/artworks/`, with uploads in `data/uploads/`.
  There is no database and no authentication.
- Live updates: the client polls every 2 s. I did not use websockets or SSE. This is also how the
  describer sees a recording made on another device.

## Model steps
- Provider seam: `callModel({system, prompt, imagePath})` in `server/model.ts` runs
  `claude -p <prompt> --output-format json --allowedTools Read` with `CLAUDECODE` deleted from the
  env, and reads `result` from the JSON envelope. The image is passed as an absolute file path that
  the CLI is told to Read. The default CLI model is used, with a 240 s timeout.
- There is one prompt per operation (`generateDescriptions` and `reviseWithTranscript` in
  `server/steps.ts`), plus a shared system preamble. It tells the model to ground claims in the image,
  not to invent the artist, date, or provenance, and to reply with only JSON.
- Generate prompt: a title of at most 8 words, descriptive and creative texts of 80–150 words, and
  3–5 questions. The describer's instruction is followed where it does not conflict.
- Modify prompt: correct or extend the descriptive text with facts from the transcript. Weave intent
  and story into the creative text, with attribution ("the artist says…" only when the speaker is
  clearly the artist). Drop answered questions and keep 3–5. Invent nothing.
- Validation (`server/validate.ts`): extract the JSON (code fences tolerated). Required string
  fields have length bounds (40–3000 characters for descriptions, at most 120 for the title).
  Questions are deduplicated, forced to end in "?", and capped at 6, with at least 3. Wrapping quotes
  are stripped from the title. On a validation failure there is one retry, with the error fed back
  to the model, and then an error banner.
- Generative handling (`~`): a busy banner with a spinner during each step and an error banner on
  failure. A busy lock rejects overlapping steps with 409, and a busy flag left stale by a server
  restart is cleared at startup. Regeneration is offered. Every version is kept with a switcher
  (v1 · generated, v2 · revised…) and "before the revision" disclosures, and new questions are
  tagged "new".

## Tool step (transcription)
- No API key and no system Whisper or ffmpeg were available. I used `@xenova/transformers` with
  `Xenova/whisper-tiny.en` in Node (greedy decoding, 30 s chunks). The model downloads on first use
  and is warmed up at server start.
- Audio format: the browser records with `MediaRecorder` (webm or opus), then decodes and resamples
  to 16 kHz mono 16-bit WAV with `OfflineAudioContext` (`web/src/wav.ts`) before upload. The server
  decodes it with `wavefile`. Recordings under 0.5 s are rejected. The recorder can also upload an
  existing audio file, which goes through the same conversion.
- The transcript is read-only, because the design has no human step that modifies it. An empty
  result becomes "(no speech detected)".

## Layout and styling
- Home: a card with a drag-and-drop image upload, an instruction textarea, and a "Generate
  descriptions" button, with a gallery of previous artworks below.
- Workspace: two columns, stacked below 900 px.
  - The left column holds the photo, the editable instruction with "Generate again", and the "Ask
    for a recording" card. That card has the four category buttons and a share link with Copy and
    Open.
  - The right column holds the status banners and version switcher, the title as a large serif
    heading, and the two description cards side by side, each with a "Use this style" or
    "✓ Selected" button and Copy text. Below are the questions card and the recording card with an
    audio player, the transcript as a blockquote, and the Use recording / Ignore buttons.
- Recorder page: the artwork, the request in large type, Start/Stop recording with an elapsed timer,
  preview playback, Send, and the transcript after sending.
- Look: a warm off-white background, white cards, a rust accent (#8a3b12), Georgia headings, and
  system-ui body text. The photo's alt text is the current descriptive description.

## Verification performed
- `npm run typecheck`, `npm test` (6 tests), and `npm run build` all pass.
- I walked through the API with a real image and a `say`-synthesized recording:
  - Process 1 produced a title, both descriptions, and 5 questions.
  - Process 2 set the style, and an invalid value was rejected.
  - Process 3 set the request, uploaded the WAV, and Whisper transcribed it exactly.
  - Process 4 with `use` produced v2 revised texts that weave in the transcript (materials, the
    hospital-window sunrise) and drop the answered "why warm palette" question. `ignore` left the
    versions unchanged.
- Not verified: I did not click through the React UI in a browser or test microphone capture. The
  UI compiles and the production server serves it, but in-browser recording (MediaRecorder,
  resampling) was not exercised.

## Did the design remind me of a published system?
Not strongly. The mix of an artwork image, objective and interpretive descriptions, and an artist's
voice recording suggests the accessibility research on alt text and audio description for visual art
for blind and low-vision audiences. That includes artist-authored alt-text tools and museum
verbal-description practice. The split between a "descriptive" (objective) and "creative"
(interpretive) description matches the common museum distinction between visual description and
interpretation. I could not name one specific paper with confidence that matches this exact
pipeline.

Choices that came from that background knowledge rather than from the design:
- framing the users as describer and recorder (likely the artist)
- the placeholder instruction mentioning blind visitors
- the "ground claims in the image, don't invent provenance" rule
- using the descriptive description as the image's alt text
- the recording categories (artist intent, technique, story, feelings)
- the "the artist says…" attribution rule in the revise prompt

None came from consulting an external source. I did not look up any system.
