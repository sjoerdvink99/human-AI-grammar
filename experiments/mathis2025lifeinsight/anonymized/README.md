# System X — ask a picture out loud

![Screenshot of the rebuilt app](screenshot.webp)

Add a picture (upload, drag-and-drop, paste, or camera), press the big microphone button (or <kbd>Space</kbd>),
ask a question out loud, and hear the answer. Built from `design.json`.

## Run

```bash
npm start          # http://localhost:3000  (PORT=… to change)
npm test           # unit tests
npm run test:e2e   # also calls the real model
```

Requirements: Node ≥ 18, the Claude Code CLI (`claude`) on PATH and logged in, and a browser with the Web Speech API
(Chrome, Edge, or Safari) for speech recognition. Server-side speech uses macOS `say`. On other systems the browser
speaks the answer instead. Set `MODEL=` to choose the Claude model (default `sonnet`).

## Design → code

```
(r1_1: artifact visual) + (r2_1: instruction language)
-> [human specify] -> … + (r3_1: instruction audio)
-> [tool_1 translate] -> … + (r4_1: instruction language)
-> [tool_2 modify] -> (r1_2: artifact visual) + …
-> [model generate]~ -> (r5_1: artifact language)
-> [tool_3 translate] -> (r6_1: artifact audio)
```

| Step | Implementation |
|---|---|
| r1_1 image, r2_1 instruction | `public/app.js` `setImage()`, the "Assistant instruction (r2)" textarea (saved in localStorage) |
| `[human specify]` → r3_1 | `public/app.js` `humanSpecify()` / `finishSpecify()`: MediaRecorder records the spoken question; you can play it back |
| `[tool_1 translate]` → r4_1 | `public/tools.js` `createTool1Translate()`: Web Speech API speech-to-text. You can edit the transcript, and you type it if speech recognition is not available |
| `[tool_2 modify]` r1_1 → r1_2 | `public/tools.js` `tool2Modify()`: applies EXIF orientation, scales the long side down to 1024 px or less, saves as JPEG. Shown under "Image sent to the model" |
| `[model generate]~` → r5_1 | `server.js` `modelGenerate()` → `model.js` `callModel()` (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). The output is checked: not empty, markdown removed, at most 1500 characters. The page shows a loading state and a Regenerate button |
| `[tool_3 translate]` → r6_1 | `server.js` `tool3Translate()`: `say` + `afconvert` → WAV; `speechSynthesis` fallback in `public/app.js` |

Earlier question/answer rounds are kept in the "Earlier questions" list.
