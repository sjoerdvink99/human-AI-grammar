# PLAN — System X (spoken visual question answering)

The design has one process, no descriptions, no representation descriptions, no references and no images.
Inferred purpose: a user points a camera at something (or uploads a picture), asks a question aloud,
and hears a spoken answer about the picture.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| snapshot_1 | artifact visual | still frame captured from the webcam or an uploaded image (data URL) | `public/app.js` (`state.snapshot`) |
| system_prompt_1 | instruction language | editable instructions for the model; default: concise, speech-friendly visual assistant | `public/app.js` (`state.systemPrompt`), default in `server/prompts.js` |
| spoken_question_1 | instruction audio | live microphone audio while the user holds the "Ask" button | browser microphone (Web Speech API stream) |
| question_1 | instruction language | transcript of the spoken question, shown and editable before sending | `public/app.js` (`state.question`) |
| snapshot_2 | artifact visual | snapshot_1 downscaled to ≤ 1024 px long edge, re-encoded as JPEG | `public/tools.js` (`prepareSnapshot`) → `state.snapshot2` |
| answer_1 | artifact language | the model's answer text, short and plain (no markdown) | `server/model.js` → `state.answer` |
| spoken_answer_1 | artifact audio | answer_1 synthesised as speech | `public/tools.js` (`speak`) |

## Transformations

| Step | Actor / op | Implementation | File |
| --- | --- | --- | --- |
| 1 | human specify | hold-to-talk "Ask" button (also Space key) records spoken_question_1 | `public/app.js` |
| 2 | tool_1 translate | speech → text via browser `SpeechRecognition` (`transcribe`); typed fallback when unsupported | `public/tools.js` |
| 3 | tool_2 modify | `prepareSnapshot`: canvas resize + JPEG encode | `public/tools.js` |
| 4 | model generate ~ | `POST /api/answer` → `generateAnswer({snapshot, systemPrompt, question})` → `callModel()` (Claude Code CLI) | `server/model.js`, `server/llm.js` |
| 5 | tool_3 translate | `speak(answer)` via browser `speechSynthesis` | `public/tools.js` |

## Open choices (defaults taken)

- Stack: Node 20, zero-dependency `http` server, vanilla HTML/JS/CSS frontend (no build step).
- Model provider: `claude -p --output-format json` with `CLAUDECODE` unset, behind `callModel()` in `server/llm.js`. Image passed as a temp file the CLI reads with its `Read` tool.
- Speech-to-text / text-to-speech: browser Web Speech APIs (no local Whisper installed).
- Persistence: none beyond an in-page history list of past rounds (snapshot thumbnail, question, answer).
- Layout: single page — camera/snapshot left, system prompt + conversation right, big Ask button.
