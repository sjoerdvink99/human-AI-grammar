# System X — charts from natural language, step by step

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). Ask for a chart of a table in plain language;
model_1 answers six sub-tasks in sequence (columns → filter → aggregate → sort → chart type → encoding)
with a beam search, every surviving path becomes a Vega-Lite chart. Pick a chart, change any step and
the later steps are regenerated, or fine-tune it in a configuration panel. A curation mode builds the
training dataset with model_2, and a training mode turns it into model_1's weights.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
npm run build        # type check + production bundle
npm start            # serves dist/ and the API on :3001 (after build)
npm test             # unit tests (vitest)
npx tsx scripts/walkthrough.ts   # drives all six processes in headless Chromium (dev server must run)
```

Models are called through the local Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed) in `server/llm.ts → callModel()`. Environment variables: `MODEL_1` (default
`haiku`), `MODEL_2` (default `sonnet`), `BEAM_WIDTH` (3), `CANDIDATES_PER_BEAM` (3), `RETAINED_K` (4),
`MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `PORT`.

Runtime state (uploaded tables, curated dataset, trained weights) is written to `data/runtime/`.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `tool_2 extract` table → table_context | `extractTableContext()` server/tables.ts (on table load) |
| 1 | `human_2 specify` utterance | query box, `src/views/ExploreView.tsx` |
| 1 | `model_1 select` (step 1, columns) | `modelStep(0, …)` server/pipeline.ts |
| 1 | `model_1 expand` ×5 (filter, aggregate, sort, mark, encoding) → candidate_paths_2…6 | `modelStep(1…5, …)` + `topBeams()` server/pipeline.ts, shown live in `BeamProgress` |
| 1 | `tool_2 select` → retained_paths | `retainPaths()` server/pipeline.ts |
| 1 | `tool_2 compose` → specifications | `composeSpec()` shared/spec.ts |
| 1 | `tool_3 translate` → charts | `VegaChart` (vega-embed) src/components/VegaChart.tsx, gallery |
| 1 | `human_2 modify` → back to utterance (loop) | edit request + "Run again"; rounds kept as chips |
| 2 | `human_2 select` chart_selection | click a chart card, `selectChart()` ExploreView |
| 2 | `tool_2 extract` chart / step_answers / specification | `selectChart()` → version v1 |
| 3 | `human_2 select` step_selection | click a step, src/views/StepsPanel.tsx |
| 3 | `human_2 modify` step_answers_1 → _2 | step editor (checkboxes / chart-type buttons / JSON) |
| 3 | `tool_2 extract` retained_prefix | `extractPrefix()` server/pipeline.ts |
| 3 | `model_1 expand` (remaining steps) | `regenerateFrom()` server/pipeline.ts |
| 3 | `tool_2 compose`, `tool_3 translate` | `composeSpec()`, `VegaChart` → new version |
| 4 | `tool_2 translate` spec → configuration | `specToConfig()` shared/spec.ts |
| 4 | `human_2 modify` configuration | src/views/ConfigPanel.tsx |
| 4 | `tool_2 translate` configuration → spec, `tool_3 translate` | `configToSpec()` shared/spec.ts, `VegaChart` |
| 5 | `human_1 select` sampled_triplets | checkbox list, src/views/CuratorView.tsx |
| 5 | `human_1 specify` abstraction_prompt_1 | prompt textarea |
| 5 | `model_2 generate~` abstract_triplets | `abstractTriplets()` server/curate.ts |
| 5 | `human_1 evaluate` phrasing_feedback | feedback textarea |
| 5 | `human_1 modify` abstraction_prompt_2 | revised prompt textarea |
| 5 | `model_2 generate~` additional_abstract_triplets | `abstractTriplets(…, avoid)` |
| 5 | `tool_1 compose` combined | `combine()` server/curate.ts |
| 5 | `human_1 evaluate` consistency_judgments | consistent / inconsistent toggles |
| 5 | `human_1 select` verified, `tool_1 compose` dataset | "Keep consistent ones & save" → `composeDataset()` / `saveDataset()` |
| 6 | `tool_1 extract` subtask_answers (with answer_templates) | `extractSubtaskAnswers()` + `vqlToStepAnswers()` server/train.ts, data/answer_templates.json |
| 6 | `tool_1 compose` supervised_examples | `composeExamples()` |
| 6 | `tool_1 select` training_examples | `selectTrainingExamples()` |
| 6 | `model_1 train` → trained_weights | `train()` (TF-IDF retrieval weights; see NOTES.md) |
