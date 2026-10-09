# System X: table wrangling with demonstrations, conversation, and scripts

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. You load tables and can **demonstrate** the edits you want on a
copy of a table. Then you **chat** a request and answer the **clarifying questions** the assistant
asks. The app generates a script in a small wrangling **DSL**, checks its syntax, repairs it if
needed, and **explains** it step by step. You can refine the script by editing the explanation or by
giving feedback. When you **run** it, the script is translated to pandas and executed, and you can
browse every intermediate table through a **provenance graph**.

## Run

Needs Node 20 or later, Python 3 with pandas, and the Claude Code CLI (`claude`) logged in.

```bash
npm install
npm start            # http://localhost:5173
npm test             # unit + API tests, using an offline mock model
npm run check        # syntax checks for all JS and Python sources
node scripts/smoke.js                 # live API walkthrough against a running server (real model)
PLAYWRIGHT_DIR=… CHROME=… node scripts/ui-walkthrough.mjs   # live browser walkthrough
```

Model calls go through one function, `callModel()` in `server/model.js`. It spawns
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
To switch providers, change only that function. You can pick a model per role with the
`MODEL_1`, `MODEL_2`, and `MODEL_3` environment variables, or with `MODEL` for all three.

## Design map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[human modify]` tables → demo_tables | "Demonstrate an edit" grid: `startDemo`, `demoGridHtml`, `bindTables` in `public/app.js` |
| 1 | `[tool_1 extract]` → table_diffs | `extractDiffs` in `server/diff.js` (`POST /api/diffs`) |
| 2 | `[model_1 generate]~` → questions | `clarify` in `server/prompts.js` (`POST /api/clarify`), called by `runClarify` |
| 2 | `[human specify]` → answers | question cards in `renderChat` / `bindChat` |
| 2 | `[tool_1 compose]` → chat_history (loop) | `composeAnswers` in `server/diff.js` (`POST /api/compose`), called by `submitAnswers`, which then calls `runClarify` again |
| 3 | `[model_1 generate]~` → intent | `generateIntent` (`POST /api/intent`) |
| 3 | `[model_2 decompose]~` → plan | `decomposePlan` (`POST /api/plan`) |
| 3 | `[model_2 translate]~` → script | `planToScript` (`POST /api/script`) |
| 3 | `[tool_2 evaluate]` → syntax_check | `syntaxCheck` in `server/dsl.js` (`POST /api/check`) |
| 3 | `[tool_3 translate]` → explanation | `explain` in `server/dsl.js` (`POST /api/explain`) |
| 4 | `[model_2 modify]~` → script_2, then `[tool_2 evaluate]` (loop) | `repairScript` (`POST /api/repair`); loop in `checkAndRepair` in `public/app.js` (at most 3 repairs) |
| 5 | `[human modify]` explanation_1 → explanation_2 | editable explanation steps (`ensureDraft`, `bindScript`) |
| 5 | `[model_3 modify]~` → script_2 | `reviseFromExplanation` (`POST /api/revise`, mode `explanation`) |
| 5, 6 | `[tool_3 translate]` → explanation (loop) | `explain`, called from `revise()` in `public/app.js` |
| 6 | `[human specify]` → feedback | feedback box |
| 6 | `[model_3 modify]~` → script_2 | `reviseFromFeedback` (`POST /api/revise`, mode `feedback`) |
| 7 | `[model_2 translate]~` → python_code | `scriptToPython` (`POST /api/python`) |
| 7 | `[tool_4 execute]` → result_tables | `executePython` in `server/execute.js` and `server/runner.py` (`POST /api/execute`) |
| 7 | `[tool_5 extract]` → provenance | `provenance` in `server/dsl.js` (`POST /api/provenance`) |
| 7 | `[human select]` → table_node | clicking a node in the SVG graph (`bindRun`) |
| 7 | `[tool_5 select]` → selected_table | `selectTable` in `public/app.js` |

Front-end state fields carry the design's identifiers (`tables`, `demoTables`, `tableDiffs`,
`chatInstruction`, `chatHistory`, `questions`, `answers`, `intent`, `plan`, `scriptVersions`,
`feedback`, `pythonCode`, `resultTables`, `provenance`, `tableNode`). Script versions are kept, and
you can return to an earlier one from the "Version" menu.

## The DSL

There is one step per line: `output = op(args)`. Tables are bare names. Columns, expressions, and
options are quoted strings. The operations are filter, select, drop, rename, derive, sort, group,
join, concat, fill, dedupe, replace, split, cast, pivot, unpivot, and limit. `server/dsl.js` lists
their signatures. The syntax check works on the parsed script and checks the following:

- the operation exists
- the number and types of arguments are correct
- enum values are valid
- every table reference is defined
- each output name is new
- column names exist, tracked by propagating column lists through the steps
