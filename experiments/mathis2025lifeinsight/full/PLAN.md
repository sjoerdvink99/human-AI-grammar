# Plan — System X (Visual querying)

Empty repository → minimal stack: **Vite + React + TypeScript** client, **Express (Node, tsx)** server.
The browser stands in for the wearable: webcam = wearable camera, microphone, one big button = single-click interface.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| `snapshot` (v1) | `Blob` JPEG + data URL | frame grabbed from the camera at the button press | `client/src/tools/camera.ts`, state in `client/src/App.tsx` |
| `snapshot` (v2) | JPEG data URL | same frame with every detected face blurred | `client/src/tools/blurFaces.ts` |
| `system_prompt` | `string` | instructions for brief, goal-oriented answers for a blind user; editable in Settings, persisted in localStorage | `client/src/systemPrompt.ts` |
| `spoken_question` | `Blob` (audio/webm) | microphone recording of the question | `client/src/tools/speech.ts` |
| `question` | `string` | transcript of the spoken question | `client/src/tools/speech.ts` |
| `answer` | `string` | brief text answer (validated non-empty, length-capped) | `server/model.ts` |
| `spoken_answer` | `SpeechSynthesisUtterance` audio | answer read aloud | `client/src/tools/tts.ts` |

## Transformations (process 1, in order)

| Step | Actor/op | Implementation | File |
| --- | --- | --- | --- |
| 1 | human specify | big button press: captures `snapshot_1`, then records `spoken_question_1` until speech ends or second press | `client/src/App.tsx` (`startQuery`) |
| 2 | tool_1 translate | Web Speech API `SpeechRecognition` → `question_1` (typed fallback if the browser lacks it) | `client/src/tools/speech.ts` |
| 3 | tool_2 modify | MediaPipe Face Detector (local wasm+model) + canvas blur → `snapshot_2` | `client/src/tools/blurFaces.ts` |
| 4 | model generate~ | `POST /api/answer` → `generateAnswer()` → `callModel()` (claude CLI, swappable) | `server/index.ts`, `server/model.ts`, `server/provider.ts` |
| 5 | tool_3 translate | `speechSynthesis` → `spoken_answer_1` | `client/src/tools/tts.ts` |

Repeat: the wearer presses the button again to start a new query (clarify/verify). Earlier rounds are kept in an on-screen history list (not sent to the model; the design's model state contains only snapshot_2 + system_prompt + question).

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: local `claude -p --output-format json` with `CLAUDECODE` unset; image written to a temp file and read with the Read tool (only tool allowed). Behind `callModel()`.
- STT: browser Web Speech API. TTS: browser speechSynthesis. Face detection: MediaPipe tasks-vision, served locally.
- Persistence: none server-side; settings in localStorage; history in memory.
- Layout: full-height single screen, camera preview, one huge button, status line with aria-live, history below. Keyboard: Space/Enter triggers the button.
