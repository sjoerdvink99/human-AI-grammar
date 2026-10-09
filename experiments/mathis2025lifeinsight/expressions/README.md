# System X

![Screenshot of the rebuilt app](screenshot.webp)

Point a camera at something (or upload a picture), hold **Ask**, speak a question, release, and hear the answer.

```bash
npm start            # http://localhost:3000  (PORT to override)
npm test             # unit tests
npm run check        # syntax check
```

Requirements: Node ≥ 20, the `claude` CLI on `PATH` and logged in. Use Chrome, Edge or Safari for speech
recognition; other browsers fall back to a typed question. Camera access needs `localhost` or HTTPS.
Optional env: `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

## Design → code

Design (`design.json`):

```
(snapshot_1: artifact visual) + (system_prompt_1: instruction language)
-> [human specify] -> … + (spoken_question_1: instruction audio)
-> [tool_1 translate] -> … + (question_1: instruction language)
-> [tool_2 modify] -> (snapshot_2: artifact visual) + …
-> [model generate]~ -> (answer_1: artifact language)
-> [tool_3 translate] -> (spoken_answer_1: artifact audio)
```

| Step | Code |
| --- | --- |
| snapshot_1 (camera frame / upload) | `public/app.js` — `currentSnapshot`, `showSnapshot`, `state.snapshot` |
| system_prompt_1 | `public/app.js` — `#systemPrompt` textarea, `state.systemPrompt`; default in `server/prompts.js` |
| `[human specify]` → spoken_question_1 | `public/app.js` — `beginAsk` / `endAsk` (hold-to-talk button or Space) |
| `[tool_1 translate]` → question_1 | `public/tools.js` — `transcribe` (Web Speech `SpeechRecognition`) |
| `[tool_2 modify]` → snapshot_2 | `public/tools.js` — `prepareSnapshot` (resize ≤1024 px, JPEG) |
| `[model generate]~` → answer_1 | `POST /api/answer` → `server/model.js` `generateAnswer` → `server/llm.js` `callModel` |
| `[tool_3 translate]` → spoken_answer_1 | `public/tools.js` — `speak` (Web Speech `speechSynthesis`) |

`server/llm.js#callModel` is the only place that talks to a model provider (currently `claude -p --output-format json`
with `CLAUDECODE` removed from the environment).
