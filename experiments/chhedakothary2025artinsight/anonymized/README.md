# Describe-With-Me

![Screenshot of the rebuilt app](screenshot.webp)

Image description workspace built from `design.json` ("System X"). An owner uploads an image and says what the
description is for. A model writes a title, a short and a detailed description, and key details. The owner picks
which description to use, can ask a second person (the describer) about one topic, and can have the model revise
the descriptions using the describer's transcribed voice note.

```bash
npm install
npm start          # http://localhost:3000  (PORT, DATA_DIR, MODEL_NAME, CLAUDE_BIN, MODEL_TIMEOUT_MS)
npm test           # node:test, model stubbed
npm run check      # syntax check
```

Model calls go through `callModel()` in `server/model.js`. It runs the local Claude Code CLI
(`claude -p --output-format json --json-schema …`, CLAUDECODE removed from the environment), so no API key is
needed. To change provider, replace that one function.
Speech recognition uses the browser's Web Speech API (Chrome/Edge/Safari). If it isn't available, the describer types the transcript.

## Design → code

| Design step | Code |
| --- | --- |
| P1 state `r1` image + `r2` instruction | upload form `#start-form` in `public/index.html`, `initStart()` in `public/app.js`; `POST /api/sessions` in `server/app.js` |
| P1 `[model generate]~` → `r3` title, `r4` short, `r5` long, `r6*` details | `generateDescriptions()` + `validateDescriptions()` in `server/operations.js`; `startGenerate()` in `server/app.js` |
| P2 `[human_1 select]` `r4`/`r5` → `r7` preferred | "Use this one" buttons (`button.use`) in `public/app.js`; `POST /api/sessions/:id/preferred` |
| P3 `[human_1 specify]` → `r8` topic request | topic buttons `#topics` in `public/app.js`; `POST /api/sessions/:id/request` |
| P3 `[human_2 generate]` → `r9` voice note | describer page `public/describe.html`, MediaRecorder in `public/describe.js`; `POST /api/sessions/:id/voice` |
| P3 `[tool translate]` `r9` → `r10` transcript | Web Speech API recognition in `public/describe.js` (editable transcript) |
| P4 `[human_1 select]` → `r11` revision mode | mode buttons `#modes` in `public/app.js`; `POST /api/sessions/:id/revise` |
| P4 `[model modify]~` → `r4_2`, `r5_2`, `r6_2` | `reviseDescriptions()` in `server/operations.js`; versions in `session.versions`, revert via `POST /api/sessions/:id/revert` |
| Loops P4 → P1 / P3 | "Regenerate from image" (`POST /api/sessions/:id/generate`) and asking a new topic |
