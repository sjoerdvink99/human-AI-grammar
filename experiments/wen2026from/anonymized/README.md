# Scene Song Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the grammar design in `design.json`. You describe a scene and answer three follow-up questions.
The app then writes a scene brief, draws an illustration, picks an instrument, composes a short theme, and packages
them into a scene card. In the duet studio you hum or sing, and your tune is replayed on the scene's instrument over the theme.
You can record as many takes as you like.

```bash
npm install
npm start            # http://localhost:5173  (PORT=... to change)
npm test             # offline tests with a mock model
MOCK_MODEL=1 npm start   # run the UI without calling Claude
```

Model steps use the local Claude Code CLI (`claude -p --output-format json`, started without `CLAUDECODE`), all through
`callModel()` in `server/llm.js`. Optional env vars: `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `DATA_DIR`.
Generated files go to `data/runs/<runId>/`. The duet studio needs microphone permission, and headphones help.

## Design → code

| Step | Grammar | Code |
| --- | --- | --- |
| P1.1 / P1.3 / P1.5 | `[model_1 generate]~` r1 (+answers) → r2 / r4 / r6 | `askQuestion` in `server/process1.js`; UI `nextQuestion` in `public/app.js` |
| P1.2 / P1.4 / P1.6 | `[human specify]` → r3 / r5 / r7 | answer form in `nextQuestion` (`public/app.js`) |
| P1.7 | `[model_1 compose]~` → r8 scene brief | `composeBrief` + `validateBrief` (`server/schemas.js`) |
| P1.8 | `[model_2 expand]~` → r9 picture description | `expandPicturePrompt` |
| P1.9 | `[model_3 expand]~` → r10 music brief | `expandMusicBrief` + `validateMusicBrief` |
| P1.10 | `[model_4 select]` → r11 instrument | `selectInstrument` + `validateInstrument` (fixed set `INSTRUMENTS`) |
| P1.11 | `[model_5 generate]~` → r12 SVG | `generatePicture` + `validateSvg` |
| P1.12 | `[tool_1 translate]` r12 → r13 PNG | `rasterize` in `server/tools.js` |
| P1.13 | `[model_6 generate]~` → r14 audio | `generateMusic` (model writes a score that is checked with `validateScore`, then rendered by `renderScore` in `server/audio.js`) |
| P1.14 | `[tool_1 translate]` r14 → r15 WAV | `encodeAudio` in `server/tools.js` |
| P1.15 | `[tool_1 compose]` → r16 scene card | `composeCard` in `server/tools.js` |
| P2.1 | `[tool_2 generate]` r16 + r17 → r18 | `duet` in `server/tools.js` (pitch tracking, then resynthesis and a mix) |
| P2.2 | `[human specify]` → r17 (loop) | "Record again" button, `submitTake` in `public/app.js`; earlier takes stay listed |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
