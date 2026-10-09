# System X — writing studio

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json` (see `PLAN.md` for the interpretation).

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT to change)
npm test             # mock model provider, no CLI needed
npm run check        # syntax check
```

Model calls go through `callModel()` in `server/llm.js`. The default provider runs the local
Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env, cwd = OS temp dir).
`LLM_PROVIDER=mock` uses a fake; `CLAUDE_MODEL=sonnet` picks a CLI model; `LLM_TIMEOUT_MS` sets the timeout.

## Design → code map

Model steps are in `server/steps.js`, exposed as `POST /api/step/<function>`; UI and human steps in `public/app.js`.

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | model extract r1+r2 → r3* | `extractKeyPoints` · `runP1` (button “Extract, draft & compose”) |
| P1 | model generate~ → r4* | `generatePassages` |
| P1 | model compose~ → r5 | `composeArticle` |
| P2 | human modify r4_1 → r4_2 | passage textareas (`[data-r4]`) in `renderMap` |
| P2 | model compose~ → r5_2 | `composeArticle` · `runP2` (“Recompose from edited passages”); r5 versions kept |
| P3 | human modify r6_1 → r6_2 | brief textarea `#r6` |
| P3 | model generate~ → r7* | `generateAltPassages` · `runP3` |
| P3 | model compose~ → r8 | `composeArticle` (shown beside r5) |
| P4 | human modify r1_1 → r1_2 | graph editor: `editMap`, `bindGraph` |
| P5 | model generate~ r9 → r10* | `generateOutline` · `runP5` |
| P5 | model generate~ → r11* | `generateSections` |
| P5 | model translate~ → r12* | `translatePassages` |
| P6 | model generate~ r13 → r14* | `generateIdeas` · `runP6` |
| P6 | model generate~ → r15* | `developIdeas` |
| P7 | model translate r16+r17* → r18 | `explainCode` · `runP7` |
| P7 | model extract → r19* | `extractUnmet` |
| P7 | model evaluate~ → r20 | `critiqueCode` |
| P7 | model modify~ → r16_2 | `reviseCode` (versions + line diff) |
| P8 | model assign r21 → r22 | `classifyMove` (validated against `MOVES`) · `runP8` |
| P8 | model expand~ → r23* | `suggestContinuations` |
| P8 | human select → r24 | candidate cards `[data-r23]` |
| P8 | human modify r24 → r21 (loop) | “Insert into text”; rounds kept in history |
| P9 | model assign r21 → r25 | `classifyGenre` (validated against `GENRES`) · `runP9` |
| P9 | model generate~ → r26* | `suggestTitles` |
| P9 | human select → r27 | title cards `[data-r26]` |
