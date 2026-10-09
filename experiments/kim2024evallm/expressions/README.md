# System X — prompt evaluation workbench

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json`. You define a **task** and **evaluation criteria**, write several **prompt templates**, and run them on a sample of your dataset. An LLM evaluator then scores every output on every criterion and quotes evidence for each score. The app also lets you check how far you can trust that evaluator: against your own judgments, across repeated runs, and against a second model.

## Run

```bash
npm start            # http://localhost:5173 — uses the local Claude Code CLI for every model step
npm run start:mock   # same app with a deterministic offline mock model (no CLI calls)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all sources
```

Requirements: Node ≥ 18 and the `claude` CLI on `PATH`. No npm dependencies.

To try it, click **Load example project**, then go through the tabs: **Data** (Embed & cluster → Sample diverse inputs), **Criteria**, **Run & compare**, **Validate evaluator**, **Experiment**, **Evaluate uploads**, **History**.

Environment variables:
- `GENERATOR_MODEL`, `EVALUATOR_MODEL`, `EMBEDDER_MODEL`, `ALT_EVALUATOR_MODEL`: model aliases for model_1 to model_4.
- `MODEL_CONCURRENCY` (default 4) and `MODEL_TIMEOUT_MS`.
- `STORE_FILE` (default `data/store.json`) and `PORT`.

Every model call goes through `callModel()` in `server/model.js`. That function runs `claude -p --output-format json [--json-schema …]` with `CLAUDECODE` removed from the environment. To use another provider, replace that one function.

## Design → code map

| P | Step | Code |
|---|---|---|
| 1 | human specify (prompt_templates, evaluation_settings) | Run tab template editor and settings (`public/app.js › renderRun`), `PUT /api/templates`, `PUT /api/settings` |
| 1 | tool_1 compose → generation_prompts | `server/tools.js › composeGenerationPrompts` |
| 1 | model_1 generate~ → outputs | `server/processes.js › generateOutputs` (role `generator`) |
| 1 | tool_1 compose → evaluation_prompts | `tools.composeEvaluationPrompts` |
| 1 | model_2 evaluate~ → evaluations | `processes.evaluateWith('evaluator')` + validation in `tools.parseEvaluation` |
| 1 | tool_1 evaluate → comparisons, performance_overview | `tools.compare` |
| 1 | human modify (loop) | “Run again with edited templates”; earlier rounds stay available in the *round* selector |
| 2 | human select → sampled_inputs | Data tab checkboxes and scatter clicks → `PUT /api/sampled` |
| 3 | model_3 translate → input_embeddings | `server/embed.js › embedInputs` (role `embedder`) |
| 3 | tool_2 assign → input_clusters | `tools.kmeans` |
| 4 | tool_1 select → sampled_inputs | `tools.sampleByClusters` via `POST /api/sample-diverse` |
| 5 | human specify → criteria | Criteria tab “New criterion” / inline editing |
| 6 | human select → selected_dictionary_criteria; human modify → criteria | Criteria dictionary chips → edit boxes → “Add to criteria” (`server/dictionary.js`) |
| 7 | tool_1 compose → review_prompts | `processes.composeReviewPrompts` (refine / merge / split) |
| 7 | model_2 generate~ → revision_suggestions | `processes.runProcess7` |
| 7 | human select / human modify (loop) | suggestion checkboxes, editable fields, “Apply selected”, “Review again” |
| 8 | human select → selected_evaluation | click a score pill in the results table |
| 8 | tool_1 extract / translate → explanation, scores, evidence, highlighted_outputs | `renderEvalDetail` in `public/app.js` |
| 9 | human select → validation_samples | Validate tab “+ add” → `POST /api/validation/samples` |
| 9 | human evaluate → ground_truth_judgments | “This one is better” / “Tie” buttons |
| 9 | tool_1 compose, model_2 evaluate~, tool_1 evaluate → validation_accuracy | `processes.runProcess9`, `tools.validationAccuracy` |
| 10 | human specify → experiment_settings | Experiment tab form |
| 10 | tool_1 select → experiment_inputs | `tools.sampleByClusters` |
| 10 | compose / model_1 generate~ / compose / model_2 evaluate~ (repeated trials) | `processes.runProcess10` |
| 10 | tool_1 evaluate → comparisons, performance, test_retest_reliability | `tools.compare`, `tools.testRetest` |
| 10 | tool_1 translate → experiment_overview | `winBars` / `ratioBars` charts |
| 11 | model_4 evaluate~ → alternative_evaluations | `processes.runProcess11` (role `alt_evaluator`, default haiku) |
| 11 | tool_1 evaluate → inter_rater_comparisons, inter_rater_reliability (agreement, Cohen’s κ) | `tools.interRater` |
| 11 | tool_1 translate → inter_rater_overview | agreement bars |
| 12 | human select (chart segment) → experiment_filter; tool_1 select → filtered samples | `exp-filter` action → `POST /api/filter` → `tools.filterSamples` |
| 13 | human select (agree/disagree segment) → agreement_filter; tool_1 select | `agree-filter` action → `POST /api/filter` |
| 14 | tool_1 compose → evaluation_sessions | `tools.composeSessions` (`GET /api/history`) |
| 14 | tool_1 translate → evaluation_history | `historyChart` |
| 14 | human select → historical_item; tool_1 extract → historical_definition | session click → “Restore” → `tools.extractDefinition` |
| 15 | compose / model_2 evaluate~ / tool_1 evaluate on uploaded_inputs + uploaded_outputs | Evaluate uploads tab → `processes.runProcess15`, `tools.parseUpload` |
