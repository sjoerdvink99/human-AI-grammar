# System X — step-wise natural-language chart builder

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json`. An analyst describes a chart in
words. A chart model (`model_1`) builds candidate charts one step at a time: it selects columns,
then adds filters, aggregation, mark, encoding and sort. The analyst picks a chart and can change any
step and have the model rebuild the steps after it, or edit chart properties directly. A developer
view uses a second model (`model_2`) to generate training requests for seed charts, reviews them,
and "trains" `model_1` on the accepted ones.

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # unit tests (no model calls; uses a mock model)
```

Every model step runs through the local Claude Code CLI (`claude -p --output-format json --json-schema …`,
started with `CLAUDECODE` removed from the environment). The provider is isolated in
`server/model.js → callModel`. Environment variables:

| variable | default | meaning |
|---|---|---|
| `MODEL_1` | `haiku` | model alias for model_1 (select / expand) |
| `MODEL_2` | `sonnet` | model alias for model_2 (training-data generation) |
| `CLAUDE_BIN` | `claude` | CLI binary |
| `MOCK_MODEL` | unset | `1` = deterministic mock instead of the CLI |
| `PORT` | `5173` | HTTP port |

Optional browser walk-through of all six processes (needs Playwright):
`PLAYWRIGHT=<path to playwright> CHROME=<chrome binary> node scripts/e2e.cjs`.

## Design → code

Representation ids (`r1` … `r31`) are named in comments at the code that holds them; see `PLAN.md` for the full table.

| Process | Step | Code |
|---|---|---|
| 1 | `tool_2 extract` r1 → r3 | `server/data.js` `extractMetadata`; `GET /api/tables/:id/meta` |
| 1 | `human_2 specify` r4 | request box, `public/app.js` (`#request-form`) |
| 1 | `model_1 select` → r5_1* | `server/pipeline.js` `model1Select`; `POST /api/p1/select` |
| 1 | `model_1 expand` ×5 → r5_2…r5_6* | `server/pipeline.js` `model1Expand` (filters, aggregate, mark, encoding, sort); `POST /api/p1/expand` |
| 1 | `tool_2 select` → r6* | `server/pipeline.js` `selectValid`; `POST /api/p1/select-valid` |
| 1 | `tool_2 compose` → r7* | `server/compose.js` `composeSpec`; `POST /api/compose` |
| 1 | `tool_3 translate` → r8* | `public/render.js` `renderChart` (vega-embed) |
| 1 | `human_2 modify` → back to r4 | rewrite the request, *Generate charts* again; earlier rounds in *History* |
| 2 | `human_2 select` r9 | click a gallery card, `public/app.js` `openDetail` |
| 2 | `tool_2 extract` → r10 r11 r12 | `openDetail` (chart, step record, spec in the detail panel) |
| 3 | `human_2 select` r13 | *Edit* on a step, `renderSteps` |
| 3 | `human_2 modify` r11 → r11_2 | per-step editors, `stepEditor` |
| 3 | `tool_2 extract` → r14 | `server/steps.js` `extractPrefix`; `POST /api/p3/prefix` |
| 3 | `model_1 expand` (remaining steps) → r15… → r11_3 | `applyStepEdit` → `model1Expand` with one candidate |
| 3 | `tool_2 compose` / `tool_3 translate` → r12_2 r10_2 | `composeSpec`, `renderChart`; kept as a new version chip |
| 4 | `tool_2 translate` r12 → r16 | `server/compose.js` `specToProps`; `POST /api/p4/to-props` |
| 4 | `human_2 modify` r16 → r16_2 | *Properties* tab, `renderProps` |
| 4 | `tool_2 translate` → r12_3 | `propsToSpec`; `POST /api/p4/to-spec` |
| 4 | `tool_3 translate` → r10_3 | `renderChart` |
| 5 | `human_1 select` r17* → r18* | seed grid, `public/training-view.js`; seeds in `data/seed_pool.json` |
| 5 | `human_1 specify` r19 | instruction box |
| 5 | `model_2 generate~` → r20* | `server/training.js` `model2Generate`; `POST /api/training/generate` |
| 5 | `human_1 evaluate` r21 | feedback box |
| 5 | `human_1 modify` r19 → r19_2 | instruction box (helper button appends the feedback) |
| 5 | `model_2 generate~` → r22* | `model2Generate` (round 2) |
| 5 | `tool_1 compose` → r23* | `mergeGenerated`; `POST /api/training/merge` |
| 5 | `human_1 evaluate` r24* | ✓ / ✕ per request |
| 5 | `human_1 select` → r25* + `tool_1 compose` → r26* | *Keep accepted*; `composeTrainingSet` → `data/train/r26.json` |
| 6 | `tool_1 extract` r26* + r27 → r29* | `extractStepExamples` (config in `data/train_config.json`) |
| 6 | `tool_1 compose` → r30* | `composePairs` |
| 6 | `tool_1 select` → r31* | `selectPairs` |
| 6 | `model_1 train` r28 → r2 | `server/fewshot.js` `trainModel1` (base `data/model/base.json` → `data/model/r2.json`) |

`model_1` is configured once (`SYSTEM_MODEL_1`, `MODEL_1`) and `model_2` separately
(`SYSTEM_MODEL_2`, `MODEL_2`). The Claude CLI cannot be fine-tuned, so `model_1 train` fits a TF-IDF
retrieval index (the numeric "weights" `r2`); `model_1` puts the nearest training pairs for the current
step into its prompt. Retraining changes what `model_1` does on the next request. See `NOTES.md`.
