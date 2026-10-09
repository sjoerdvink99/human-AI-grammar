# Region Tutor

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X").
You annotate regions of interest on an image collection, and a lightweight detector is trained in the browser.
The detector highlights regions on the next image. A spoken tutor then talks you through that image:
it asks questions, listens to your spoken answers, and gives feedback in a loop. When you end the round, it
summarizes the session and picks the next image to study.

## Run

```bash
npm install
npm run dev          # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

Requirements:
- The `claude` CLI must be installed and logged in, because it is the model_1 provider.
- macOS is needed for server-side speech synthesis (`say` plus `afconvert`). On other systems the app falls back to the browser's `speechSynthesis`.
- Speech recognition uses the browser's Web Speech API. It works best in Chrome or Edge. You can always edit the transcript or type it instead.

Environment variables:
- `CLAUDE_MODEL`: default `sonnet`.
- `CLAUDE_BIN`
- `MODEL_TIMEOUT_MS`
- `TTS_VOICE`: for example `Samantha`.
- `PORT`

Checks: `npm run typecheck`, `npm test`. For an end-to-end browser walkthrough, start the production server, then run
`node scripts/walkthrough.mjs`. It uses Playwright, and typed answers stand in for speech.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[tool_1 extract]` r1* + r2 → r3* | `patchFeatures`, `labelPatches` — `src/tools/features.ts`; orchestrated in `runProcess1` (`src/processes.ts`) |
| 1 | `[tool_1 train]` r3* → r4 | `trainDetector` — `src/tools/train.ts` |
| 1 | `[tool_2 select]` r1* → r5 | `selectStudyImage` — `src/tools/select.ts` |
| 1 | `[tool_1 extract]` r5 + r4 → r6* | `patchFeatures` + `scorePatch` |
| 1 | `[tool_2 extract]` r6* → r7* | `extractRegions` — `src/tools/detect.ts` |
| 1 | `[tool_2 translate]` r7* + r5 → r8 | `renderOverlay` — `src/tools/canvas.ts` |
| 2 | `[tool_2 compose]` → r9 / r12 / r18 | `composeIntroPrompt` / `composeQuestionPrompt` / `composeFollowUpPrompt` — `src/tools/compose.ts` |
| 2 | `[model_1 generate]~` → r10 / r13 / r19 | `generate` (`src/api.ts`) → `POST /api/generate` → `callModel` (`server/model.ts`, Claude CLI) |
| 2 | `[model_2 translate]` → r11 / r14 / r20 | `speak` (`src/api.ts`) → `POST /api/tts` → `synthesizeSpeech` (`server/tts.ts`) |
| 2 | `[human generate]` → r15_n | "Record answer" button, MediaRecorder in `useVoiceAnswer` (`src/hooks/useVoiceAnswer.ts`) |
| 2 | `[model_3 translate]` r15 → r16_n | Web Speech API recognition in `useVoiceAnswer`; editable transcript box |
| 2 | `[tool_2 compose]` r16 → r17 (loop) | `appendTurns` in `runProcess2Round` |
| 3 | `[tool_2 compose]` → r21 | `composeSummaryPrompt` |
| 3 | `[model_1 generate]~` → r22 | `generate` with JSON output, validated by `parseSummary` |
| 3 | `[model_2 translate]` → r23 | `speak` |
| 3 | `[tool_2 select]` → r24 | `selectNextImage` (validates the model's pick against r1) |
| 3 → 1 | r24 / r1 back into process 1 | "Study next image" button → `runProcess1(..., r24)` |

Each transformation is listed live in the UI's step log under its grammar label.
