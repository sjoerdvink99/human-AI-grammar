# System X — Visual querying

![Screenshot of the rebuilt app](screenshot.webp)

An assistive "wearable" in the browser for blind and low-vision people: point the camera, press the one big button
(or Space/Enter), ask a spoken question, and hear a brief answer. Faces are blurred before the photo leaves the page.

## Run

```bash
npm install          # also copies the MediaPipe wasm runtime into client/public
npm run dev          # server :8787 + Vite :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on :8787
```

Requires the `claude` CLI on PATH (used for the model step) and a browser with camera, microphone,
Web Speech recognition (Chrome, Edge, Safari) and speechSynthesis. Without speech recognition a typed-question fallback appears.

`npm test` runs server unit tests; `npm run typecheck` runs TypeScript.

## Design → code

Design: [`design.json`](design.json), process 1 "Visual querying".

| Design | Code |
| --- | --- |
| `snapshot_1` (artifact visual) | `captureSnapshot()` — `client/src/tools/camera.ts` |
| `system_prompt_1` (instruction language) | `DEFAULT_SYSTEM_PROMPT`, editable in Settings — `client/src/systemPrompt.ts` |
| `[human specify]` → `spoken_question_1` | big button `onPress` / `startQuery` in `client/src/App.tsx`; audio recorded in `listen()` — `client/src/tools/speech.ts` |
| `[tool_1 translate]` → `question_1` | `listen()` (Web Speech API) — `client/src/tools/speech.ts` |
| `[tool_2 modify]` → `snapshot_2` | `blurFaces()` (MediaPipe face detector + canvas blur) — `client/src/tools/blurFaces.ts` |
| `[model generate]~` → `answer_1` | `POST /api/answer` (`server/index.ts`) → `generateAnswer()` + `validateAnswer()` (`server/model.ts`) → `callModel()` (`server/provider.ts`, swappable; currently `claude -p --output-format json`) |
| `[tool_3 translate]` → `spoken_answer_1` | `speak()` (speechSynthesis) — `client/src/tools/tts.ts` |
| "initiate another query" | pressing the button again (also interrupts speech); earlier rounds listed under "Questions and answers" |
