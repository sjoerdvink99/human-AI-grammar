# Follow-Along — implementation of "System X" (design.json)

![Screenshot of the rebuilt app](screenshot.webp)

A voice-first assistant for following a how-to video. Upload a video and it is indexed
(keyframe captions + narration transcript). Then, while you do the task, you can:

- **Check my progress** (`C`): snapshot your workspace from the camera (or upload a photo); the assistant judges where you are in the video and tells you what to do next.
- **Ask** (`A`), **Refine answer** (`R`), **Session history** (`H`), **Find in video** (`F`), **Player** (`P`): push-to-talk voice commands. Press the key or button to start speaking and press it again to stop. Every answer is spoken aloud.

## Run

Requirements: Node 20+, the `claude` CLI logged in (used for every language/vision model step), macOS or a browser with speech synthesis and microphone access.

```bash
npm install
npm run dev            # API on :3001, UI on http://localhost:5173
./scripts/make-sample.sh   # optional (macOS): builds samples/sandwich.mp4 to try it with
```

`npm run build && npm start` serves the built UI from :3001. `npm run typecheck`, `npm test`.
The first transcription downloads the Whisper model (~150 MB, cached by transformers.js).

Environment: `MODEL_1` (default `haiku`), `MODEL_3`, `MODEL_4` (default `sonnet`), `ASR_MODEL`,
`MAX_KEYFRAMES` (24), `MIN_KEYFRAME_INTERVAL` (4 s), `CLAUDE_BIN`, `DATA_DIR`, `PORT`.

## Design → code map

Model provider boundary: `callModel()` in `server/model.ts` (Claude Code CLI, `claude -p --output-format json --json-schema`, `CLAUDECODE` unset).

| Process | Step | Code |
|---|---|---|
| 1 | `[tool_1 extract]` r1 → r2 + r3 | `extractTracks()` server/tools/tool1.ts |
| 1 | `[tool_2 extract]` → r4* | `extractKeyframes()` server/tools/tool2.ts |
| 1 | `[model_1 extract]~` → r5* | `captionKeyframes()` server/pipeline.ts |
| 1 | `[model_2 extract]~` r3 → r6* | `transcribeSpeech()` server/asr.ts (local Whisper) |
| 1 | `[tool_1 compose]` → r7 | `composeIndex()` server/tools/tool1.ts |
| 2 | r8 input | `Webcam` client/src/Webcam.tsx, POST /api/sessions/:id/checkin |
| 2 | `[model_3 extract]~` → r10 | `describeScene()` server/processes.ts |
| 2 | `[model_3 evaluate]` → r11 | `evaluateProgress()` |
| 2 | `[tool_6 compose]` → r9_2 | `recordProgress()` server/tools/tool6.ts |
| 2 | `[model_4 generate]~` → r12 | `generateFeedback()` |
| 2,3,4,5 | `[tool_4 translate]` → audio | `speak()` client/src/tts.ts |
| 3–7 | `[human specify]` → instruction audio | `useRecorder()` client/src/useRecorder.ts, mode buttons in SessionView |
| 3–7 | `[tool_3 translate]` → instruction language | `transcribeCommand()` server/asr.ts, POST /api/transcribe |
| 3 | `[model_4 assign]` → r16 | `classifyQuestion()` |
| 3 | `[tool_6 match]` → r17 | `matchContext()` |
| 3 | `[tool_1 compose]` → r18 | `composeAnswerPrompt()` |
| 3 | `[model_4 generate]~` → r19 | `answerFromPrompt()` |
| 3 | `[tool_6 compose]` → r9_3 | `recordAnswer()` |
| 4 | `[model_4 assign]` → r23 | `classifyRefinement()` |
| 4 | `[model_4 modify]~` → r19_2 | `modifyAnswer()` |
| 4 | `[tool_6 compose]` (loop) | `recordRefinement()` — all answer versions kept |
| 5 | `[tool_6 match]` → r27 | `matchHistory()` |
| 5 | `[model_4 generate]~` → r28 | `answerHistory()` |
| 6 | `[model_4 match]` → r32 | `locateClip()` |
| 6 | `[tool_5 execute]` → r33 | `playClip()` client/src/tool5.ts |
| 7 | `[tool_5 execute]` → r36 | `parsePlaybackCommand()` + `applyAction()` client/src/tool5.ts |

Every representation is labelled with its design id (small grey tags) in the UI.
