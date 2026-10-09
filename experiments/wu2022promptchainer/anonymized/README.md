# System X — LLM chain builder

![Screenshot of the rebuilt app](screenshot.webp)

This app is implemented from `design.json`, which is a Human-AI grammar design with 11 processes. It is a visual editor for building, unit-testing, and running chains of LLM and tool steps.

## Run

```bash
npm start          # http://localhost:5173 (PORT env to change)
npm test           # unit tests for the deterministic tools and the executor
npm run check      # syntax check of all sources
```

Requirements: Node ≥ 20 and the `claude` CLI, logged in. There are no npm dependencies.

Every model step calls `callModel()` in `server/model.js`. That function runs `claude -p --output-format json` with the `CLAUDECODE` environment variable removed. To switch providers, change only that function.

You can set these environment variables:

- `MODEL_1` / `MODEL_2`: model names for the two model roles. `model_2` defaults to `haiku`.
- `MODEL_CONCURRENCY`: how many CLI processes may run in parallel (default 4).

## Using it

1. **Plan** (left panel): describe the task, break it into subtasks, pick a kind for each, then click *Compose chain*.
2. **Node** (right panel): edit a model step's prompt. Each `{{variable}}` becomes an input port. Test the step on example inputs, rate the result, and run the test again.
3. **Run** (bottom): run the whole chain. You see the final output, every intermediate output, and a rating/note box. You can edit any intermediate output and re-run only the steps after it.

*Example chain* (top bar) loads processes 6–11 as ready-made chains.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(r1) [human decompose] (r2)*` | Plan panel subtask editor: `renderPlan` in `public/app.js` |
| 1 | `[human compose] (r3_1: artifact graph)` | `#composeBtn` handler in `public/app.js`. The canvas is drawn by `renderCanvas`/`renderEdges`, and you connect nodes by dragging (`startLink`) |
| 2 | `[human specify] (r4)` | prompt textarea in `renderInspector` |
| 2 | `[tool_1 extract] (r5: record)` | `extractVariables` in `server/chain.js` (mirrored in `public/app.js` for instant feedback; also `POST /api/extract`) |
| 2 | `[tool_1 modify] (r3_2)` | `applyPorts` in `server/chain.js` / `public/app.js` |
| 3 | `[tool_1 compose] (r7)` | `composePrompt` |
| 3 | `[model_1 generate]~ (r8)` | `POST /api/test-node` → `runModelNode` → `callModel` |
| 3 | `[human evaluate] (r9)` | 👍/👎 + note on each round in `renderTestPanel` |
| 3 | `[human modify]` → back to `r4 + r6` | edit the test inputs, then *Run test again*. Earlier rounds are kept |
| 4 | `(r3_2) + (r10) [tool_1 execute]` | `POST /api/runs` → `executeChain` in `server/chain.js` |
| 4 | `(r11) + (r12) + (r13)` | final output, step trace, and per-step outputs in `renderRun` |
| 4 | `[human evaluate] (r14)` | run rating/note → `POST /api/runs/:id/evaluate` |
| 5 | `[human modify] r13_1 → r13_2` | editable trace textarea in `renderRun` |
| 5 | `[tool_1 execute] (r15) + (r16)` | `POST /api/runs/:id/rerun`. Steps upstream of the edit are reused (`cached`), the edit is an `override`, and downstream steps are recomputed |
| 6–11 | `[model_1 assign]` / `[model_2 assign]` | `llm` node, mode `classify`. The output is validated against the category list and retried once (`matchCategory`) |
| 6–11 | `[model_1 generate]~` / `[model_1 expand]~` / `[model_1 extract]` | `llm` node, modes `generate` / `expand` / `extract`. With `count > 1` it returns a validated JSON list. With `each` it runs once per item |
| 6,7,10,11 | `[tool_2 decompose]` | `split` node |
| 7 | `[tool_2 translate] (r27: instruction record)` | `toQuery` node |
| 7 | `[tool_3 execute] (r28: record)*` | `api` node → `executeQuery` in `server/countries.js` |
| 7,11 | `[tool_2 compose]` | `join` node |
| 8,10 | `[tool_1 select]` / `[tool_2 select]` | `filter` node |
| 11 | `[human select]` | `humanSelect` node. The run pauses and the options appear in the run panel (`POST /api/runs/:id/select`) |
| 11 | `[tool_2 modify] r51_1 → r51_2` | `format` node |

The example chains are in `server/templates.js`. Each node is tagged with the design identifier it produces (for example `r41*`), and the tag is shown on the canvas.
