# PLAN — System X: "Ask a picture, out loud"

The design has no goal, description, or representation descriptions. Inferred reading of the single process:
a person has an image (r1) and a standing instruction for the assistant (r2). They **speak** a question (r3),
which is transcribed (r4). The image is preprocessed by deterministic code (r1_1 → r1_2). A model answers in
text (r5) from image + instruction + question, and the answer is synthesized to speech (r6).
This fits a voice-first visual question answering assistant (e.g. for blind / low-vision users or hands-busy use).

Stack (empty repo): Node 20 server with no dependencies (`server.js`, built-in `http`), static vanilla HTML/CSS/JS frontend in `public/`.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1_1 | artifact visual | the original image the user captured (camera) or uploaded | `public/app.js` state `r1_1` |
| r1_2 | artifact visual | preprocessed image: EXIF-oriented, downscaled to ≤1024 px long side, re-encoded JPEG | `public/app.js` state `r1_2`, `public/tools.js` |
| r2_1 | instruction language | standing instruction / persona for the assistant (editable textarea, default: describe for a blind user, concise, spoken style) | `public/app.js` state `r2_1` |
| r3_1 | instruction audio | the spoken question, recorded from the microphone (kept as a playable clip) | `public/app.js` state `r3_1` |
| r4_1 | instruction language | transcript of r3 (editable before asking — review of a lossy tool output) | `public/app.js` state `r4_1` |
| r5_1 | artifact language | the model's text answer, plain prose, no markdown | `server.js` `/api/generate`, `public/app.js` |
| r6_1 | artifact audio | spoken answer (WAV) | `server.js` `/api/speak` |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| 1 | human specify | hold-to-talk / tap-to-talk mic button records r3 (MediaRecorder) | `public/app.js` `humanSpecify()` |
| 2 | tool_1 translate | speech→text with browser Web Speech API (SpeechRecognition), run while recording; typed fallback | `public/tools.js` `tool1Translate()` |
| 3 | tool_2 modify | canvas downscale + JPEG re-encode of r1_1 → r1_2 | `public/tools.js` `tool2Modify()` |
| 4 | model generate ~ | POST `/api/generate` → `callModel()` → `claude -p --output-format json` with the image file readable via `Read` | `server.js` `modelGenerate()`, `model.js` `callModel()` |
| 5 | tool_3 translate | POST `/api/speak` → macOS `say` + `afconvert` → WAV; browser `speechSynthesis` fallback | `server.js` `tool3Translate()` |

Step 4 runs automatically after a transcript arrives (process is linear). `~` handling: loading state, "Regenerate" button, validation (non-empty, length cap, markdown stripped).

## Open choices (defaults taken)
- Model provider: local Claude Code CLI behind `callModel()` in `model.js`.
- STT: no local STT engine installed → browser Web Speech API (Chrome/Safari), editable transcript fallback.
- TTS: macOS `say` (deterministic tool) server-side; browser speech synthesis if unavailable.
- Persistence: none beyond in-memory history of past Q&A rounds in the page.
- Layout: single page, image on the left, conversation/controls on the right; large mic button; keyboard shortcut (Space) for talk.
