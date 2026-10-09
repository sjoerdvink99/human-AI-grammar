# System X — Concept Workbench

![Screenshot of the rebuilt app](screenshot.webp)

A runnable web app built from the Human-AI grammar design in `design.json` (12 processes).
It induces high-level **concepts** from a table of text documents with a model, scores
every document against every concept, and lets you explore, author, edit, merge and split
concepts in a concept × slice matrix.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # node --test, with the model mocked
```

Every model step calls the locally installed Claude Code CLI
(`claude -p --output-format json`, started without `CLAUDECODE`) through `callModel()`
in `server/llm.js`. The env vars `MODEL_1`, `MODEL_2` and `MODEL_4` set the model alias
for each design actor (defaults: `haiku`, `sonnet`, `haiku`). `LLM_CONCURRENCY` sets how
many calls run in parallel (default 4).

A synthetic sample dataset (`data/sample.csv`, 40 invented transit-feedback comments)
loads at startup. You can upload any CSV that has a text column.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| P1 | `[human specify]` r2 | `#configForm` (`public/app.js`) → `POST /api/config` (`server/index.js`) |
| P1 | `[tool_1 select]` r3*, r4_1* | `selectBatch()` `server/pipeline.js` |
| P2 | `[model_1 extract]` r5* | `extractQuotes()` + `EXTRACT` prompt (`server/prompts.js`); quotes must be verbatim |
| P2 | `[model_1 generate]~` r6* | `summarize()` + `SUMMARIZE` |
| P2 | `[tool_1 compose]` r7* | `flattenBullets()` |
| P2 | `[model_3 translate]` r8* | `embed()` `server/embed.js` |
| P2 | `[tool_2 assign]` r9* | `cluster()` `server/cluster.js` |
| P2 | `[model_2 generate]~` r10* | `synthesizeConcepts()` + `SYNTHESIZE` |
| P2 | `[tool_1 compose]` r4_2* | `mergeConcepts()` + `commitConcepts()` (`server/state.js`, keeps earlier versions) |
| P2 | `[model_1 evaluate]~` r11* | `scoreConcept()` / `scoreAll()` + `SCORE` |
| P2 | `[tool_1 translate]` r12 | `scoreTable()` `server/state.js` |
| P2 | `[tool_1 assign]` r13 | `assignLabels()` `server/state.js` |
| P2 | `[tool_1 select]` → loop | `selectOutliers()`; loop in `runInduction()` |
| P3 | `[tool_3 compose]` r14*, r15 | `makeSlices()`, `composeMatrix()` (`public/shared/matrix.js`) |
| P3 | `[tool_3 translate]` r16 | `renderMatrix()` `public/app.js` |
| P4 | `[human specify]` r17 → `[tool_3 select/compose/modify]` | `#sliceForm` → `POST /api/slices` → `makeSlices()` / `composeMatrix()` / `renderMatrix()` |
| P5 | `[human specify]` r18 → `[tool_3 modify/translate]` | `#normToggle` → `normalizeMatrix()` → `renderMatrix()` |
| P6 | `[human select]` r21 → `[tool_3 extract/compose]` | concept or cell click → `conceptDetail()` → `showConcept()` |
| P7 | `[human select]` r26 → `[tool_3 extract/compose]` | slice header click → `sliceDetail()` → `showSlice()` |
| P8 | `[human specify]` r30 → `[model_1 evaluate]~` → translate/assign/compose | `#newConceptForm` → `POST /api/concepts` → `addConcept()` |
| P9 | `[tool_3 extract]` → `[human modify]` r35 → `[model_1 evaluate]~` → … | "Edit concept" → `PUT /api/concepts/:id` → `editConcept()` |
| P10 | `[human select]` r40 → `[model_4 compose]~` r41 | matrix checkboxes + "Suggest merge" → `suggestMerge()` + `MERGE` |
| P11 | `[human select]` r42 → `[model_4 decompose]~` r43* | "Suggest split" → `suggestSplit()` + `SPLIT` |
| P12 | `[human modify]` r2_2 → `[tool_1 assign]` r13_2 | threshold slider → `POST /api/threshold` → `setThreshold()` |

See `PLAN.md` for the full table of representations and `NOTES.md` for the decisions the
design left open.
