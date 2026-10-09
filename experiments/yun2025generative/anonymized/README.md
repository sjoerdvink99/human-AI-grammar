# System X

![Screenshot of the rebuilt app](screenshot.webp)

A document-sensemaking web app implemented from the Human-AI grammar design in `design.json`.

* **Documents** tab (processes 1–5): load a set of documents, then summarize them, ask cited questions, build an automatic topic map, build a map of selected documents grouped by your own themes, and ask questions about a map.
* **Literature search** tab (processes 6–8): search arXiv, then cluster the results and label them automatically or under your own themes. Each run produces a table and a chart.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit tests for the deterministic tools
npm run check        # syntax check of all JS files
```

Requirements: Node ≥ 20, the Claude Code CLI (`claude`) on `PATH` and logged in, and network access for arXiv. The embedding model (~25 MB) downloads on first use.

Environment variables: `CLAUDE_MODEL` (passes `--model` to the CLI), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `MODEL1_PROVIDER` (default `claude-cli`), `MODEL2_PROVIDER=hashing` (skip the embedding model), `EMBED_MODEL`.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[model_1 compose]~` r1* → r2* summaries | `p1_summarize` in `server/processes/documents.js` |
| P2 | `[model_2 translate]` r3 → r4 | `embed()` in `server/model2.js` |
| P2 | `[tool_1 match]` r4 → r5* passages | `topKPassages` in `server/tools/tool1_match.js` |
| P2 | `[model_1 generate]~` → r6 answer + r7* citations (verified quotes) | `p2_ask` in `documents.js` |
| P3 | `[model_2 translate]` r1* → r8* | `embed()` |
| P3 | `[tool_1 match]` r8* → r9* groups | `groupBySimilarity` |
| P3 | `[model_1 generate]~` r9* → r10* labels | `p3_buildMap` in `documents.js` |
| P3 | `[tool_1 match]` r10* + groups → r11* | `joinLabels` |
| P3 | `[model_1 compose]~` → r12* topics + r13 overview | `composeTopics` in `documents.js` |
| P3 | `[tool_2 translate]` → r14 map | `layoutMap` in `server/tools/tool2_layout.js` |
| P4 | `[human select]` → r15* | checkboxes and map dots, `toggleSelect` in `public/app.js` |
| P4 | `[human specify]` → r16* themes | themes textarea, `#p4-run` in `app.js` |
| P4 | `[tool_1 match]` → r17* | `matchThemes` |
| P4 | `[model_1 compose]~` → r12_2*, r13_2 | `composeTopics` |
| P4 | `[tool_2 translate]` → r14_2 | `layoutMap` (stored as a new map version) |
| P5 | `[model_1 generate]~` r14 + r18 → r19 | `p5_askMap` in `documents.js` |
| P6 | `[tool_5 execute]` r20 → r21* | `searchArxiv` in `server/tools/tool5_search.js` |
| P7/P8 | `[tool_3 decompose]` → r22*, r23* | `decompose` in `server/tools/tool3_records.js` |
| P7/P8 | `[model_2 translate]` → r24* | `embed()` |
| P7/P8 | `[tool_3 assign]` → r25* | `kmeansAssign` |
| P7/P8 | `[tool_1 match]` → r26* | `representatives` |
| P7 | `[model_1 generate]~` → r27* labels | `p7_autoLabel` in `server/processes/literature.js` |
| P8 | `[human specify]` → r31* | themes textarea, `#p8-run` in `app.js` |
| P8 | `[model_1 compose]~` → r32* (restricted to r31 or "Other") | `p8_themeLabel` in `literature.js` |
| P7/P8 | `[tool_3 compose]` → r28 / r33 | `composeTable` |
| P7/P8 | `[tool_4 translate]` → r29+r30 / r34+r35 | `pivotAndChart` in `server/tools/tool4_chart.js` |

All `model_1` calls go through `callModel()` in `server/model1.js`. All `model_2` calls go through `embed()` in `server/model2.js`.
