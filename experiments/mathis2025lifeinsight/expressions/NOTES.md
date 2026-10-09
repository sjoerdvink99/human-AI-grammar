# NOTES — decisions the design did not determine

The design gave only one expression: no name beyond "System X", no goal, no description, no representation
descriptions, no references and no images. Everything below was my choice.

## Purpose and content

- **What the system is for**: inferred as "ask a spoken question about what the camera sees, hear the answer",
  i.e. a hands-free visual assistant. Usable by anyone; the voice-first flow suits low-vision users.
- **snapshot_1**: a still frame from the device camera (rear camera preferred) or an uploaded image. If the camera is
  live and nothing is frozen, the frame is grabbed at the moment Ask is pressed, so snapshot_1 exists before the
  spoken question as the design's state order requires. Users can also freeze a frame ("Capture snapshot") and ask
  several questions about it.
- **system_prompt_1**: editable textarea (collapsed under "System prompt"), persisted in `localStorage`, with a
  default asking for brief, speech-friendly answers grounded only in the image, reading visible text, and saying
  when the image is unusable (see `server/prompts.js`).
- **spoken_question_1**: live microphone audio during hold-to-talk. It is not stored as a file; it streams into the
  recogniser.
- **question_1**: plain text transcript, shown live (interim results) under "Question". Not editable before
  sending, because the design has no human step between transcription and the model.
- **snapshot_2 (`tool_2 modify`)**: interpreted as preprocessing for the model: downscale so the long edge is ≤ 1024 px,
  flatten transparency onto white, re-encode as JPEG at quality 0.85. Done client-side with a canvas, to shrink the
  upload.
- **answer_1**: plain text. The server strips markdown symbols (`cleanAnswer`) so it reads well aloud. Empty
  answers are rejected.
- **spoken_answer_1**: browser speech synthesis, default voice and rate 1, played automatically.

## Tools and libraries

- **Stack**: Node 20, zero-dependency `node:http` server, vanilla ES-module frontend, no build step, `node:test`.
- **Speech-to-text (tool_1)**: Web Speech API `SpeechRecognition`, because no local STT (Whisper etc.) is installed.
  In Chrome this sends audio to the browser vendor's service. That is a privacy and "tool vs. model" caveat:
  strictly, this recogniser is a learned model, but the design calls it a tool, so I treat it as a black-box
  conversion. If speech recognition is missing, a typed-question form is shown instead (which skips spoken_question_1).
- **Text-to-speech (tool_3)**: Web Speech API `speechSynthesis`.
- **Model (model generate)**: `claude -p <prompt> --output-format json --system-prompt <system_prompt_1>` spawned
  with `CLAUDECODE` unset, behind `callModel()` in `server/llm.js`. The image goes to a temp directory; the CLI is
  limited to the `Read` tool plus `--add-dir` for that directory, and told to read that file. The temp dir is deleted
  afterwards. The timeout is 180 s. `CLAUDE_MODEL` can be set to choose a model.
- **Model prompt**: system = system_prompt_1 verbatim; user = "Use the Read tool to look at the snapshot image at
  <path>… answer this spoken question: <question_1> … Reply with only the answer text that will be spoken aloud."

## Interaction and layout

- Two-column layout (one column on narrow screens): camera/snapshot view with camera, capture, upload and
  back-to-live controls, and a large full-width "Hold to ask" button on the left. On the right are a status line,
  the current question and answer, the collapsible system prompt, and a history.
- **Hold-to-talk** with the pointer (mouse or touch, using pointer capture) or the Space key. The button turns red
  while listening. Releasing starts the rest of the pipeline automatically.
- **Generative-output handling (`~`)**: a spinner status while the model works ("Looking at the picture…"), a
  "Thinking…" placeholder, errors shown and spoken, "Answer again" to regenerate with the same snapshot_2 and
  question_1, "Replay answer", and "Stop speaking".
- **History**: each round (snapshot_2 thumbnail, question, answer, Replay button) is kept in memory for the page
  session only. There is no server-side persistence.
- A status region with `aria-live` announces progress for screen-reader users. Light and dark themes follow the
  system setting.
- Validation on `/api/answer`: data-URL image (JPEG/PNG/WebP, ≤ 5 MB decoded), non-empty system prompt and
  question, and a question of at most 2000 characters. Request bodies are capped at 8 MB.

## Verification

- `npm run check` and `npm test` (3 unit tests) pass.
- The server was started, and `POST /api/answer` was called with a red/blue test image through the real Claude CLI.
  It answered correctly ("left half is solid bright red, right half is solid bright blue"). A bad request returns 400.
- Not verified automatically: the camera, microphone and speech-synthesis steps (human specify, tool_1, tool_3, and
  tool_2's canvas code). They need a real browser with device permissions.

## Did the design remind me of a published system?

Yes. The shape (camera snapshot + system prompt → spoken question → speech-to-text → image preprocessing →
vision-language model → text-to-speech) closely matches the 2023–24 wave of **voice-driven visual assistants
for blind and low-vision users**. These include **Be My AI** (Be My Eyes' GPT-4V assistant), **Seeing AI**-style
apps, and research prototypes built on GPT-4V/LLaVA. It also resembles the general "**VizWiz**" visual
question-answering setting (Bigham et al., UIST 2010), where blind users photograph something and ask a spoken
question. I can't single out one specific paper with confidence.

Choices that came from that background knowledge rather than from the design:
- Framing the app as a hands-free visual assistant, preferring the rear camera, and the accessibility touches
  (big hold-to-talk button, Space shortcut, spoken errors, `aria-live` status).
- The default system prompt's content: brevity for speech, reading visible text aloud, and telling the user when
  the photo is blurry/dark/misframed and how to reframe. That last point comes directly from VizWiz-style findings
  that many blind users' photos are unanswerable.
- Interpreting `tool_2 modify` as resizing/compressing the image for the model, which is common practice in
  GPT-4V-based pipelines.
