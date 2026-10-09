# System X — LLM-as-a-judge criteria workbench

![Screenshot of the rebuilt app](screenshot.webp)

A web application for defining, testing and refining task-specific LLM-as-a-judge criteria, using either **direct rubric assessment** or **pairwise comparison**. Users can review judgments and explanations, check for positional bias, switch evaluators, and export a criterion as JSON for dataset-wide evaluation with the bundled Python toolkit. It is built from `design.json` (Human-AI grammar design).

## Run

```bash
npm start            # http://localhost:5173 — model steps call the local `claude` CLI
npm run demo         # same, with a deterministic fake model (no CLI calls)
npm test             # Node + Python unit tests (fake model)
npm run check        # syntax check of all sources
```

Requirements: Node ≥ 20, Python ≥ 3.9, and the Claude Code CLI (`claude`) logged in. There are no npm or pip dependencies.

Bulk evaluation from the command line:

```bash
python3 toolkit/systemx_eval.py --criteria examples/temperature.direct.json --data examples/direct_dataset.csv --out results.csv
```

## Model provider

All model steps in the web app go through `callModel()` in `server/model.js`. It runs `claude -p --output-format json --model <haiku|sonnet|opus> --tools ""` with `CLAUDECODE` removed from the environment. The toolkit has the same boundary as `call_model()` in `toolkit/systemx_eval.py`. To swap providers, change only those two functions.

## Design → code map

| Process | Step | Implementation |
|---|---|---|
| 1 Direct | `[human specify]` responses, context, criteria | `directSetup()`, `contextPanel()` — `public/app.js` |
| | `[human assign]` direct_expected | "Expected" dropdown per response — `directSetup()` |
| | `[human select]` direct_evaluator | `evaluatorPanel()` segmented buttons |
| | `[tool compose]` → direct_requests | `composeDirectRequests()` — `server/direct.js` |
| | `[model generate]~` → direct_assessments | `generateAssessment()` + `directAssessmentPrompt()` — `server/direct.js`, `server/prompts.js` |
| | `[model extract]~` → direct_explanations | `extractExplanation()` + `extractExplanationPrompt()` |
| | `[model evaluate]` → direct_scores | `scoreOptions()` + `directScorePrompt()`, validated by `normalizeScores()` — `server/util.js` |
| | `[tool select]` → direct_judgments | `argmax()` — `server/util.js` |
| | `[tool modify]` → direct_reordered_requests | `reorderRequests()` |
| | `[model generate]~` / `[model evaluate]` / `[tool select]` (reversed) | second half of `runDirect()` |
| | `[tool evaluate]` → direct_results | `buildDirectResults()`; rendered by `directResults()` |
| | `[human modify]` (loop) | edit the setup, then "Re-run with changes"; every round is kept in `state.direct.runs` (round selector) |
| 2 Pairwise | specify / assign (expected ranks) / select | `pairwiseSetup()`, `evaluatorPanel()` |
| | `[tool compose]` → pairwise_requests | `composePairRequests()` — `server/pairwise.js` |
| | `[model generate]~` / `[model extract]~` / `[model evaluate]` | `runPairwise()` with `pairAssessmentPrompt`, `extractExplanationPrompt`, `pairScorePrompt` |
| | `[tool select]` → pairwise_pair_winners | `selectWinner()` |
| | `[tool modify]` → pairwise_reversed_requests | `swapPairs()` |
| | reversed generate / evaluate / select | second half of `runPairwise()` |
| | `[tool evaluate]` → pairwise_results | `buildPairwiseResults()`; rendered by `pairwiseResults()` |
| | `[human modify]` (loop) | same re-run and round-history controls |
| 3 / 4 Export | `[tool translate]` → *_criteria_json | `criteriaToJson()` — `public/criteria-json.js`; "Export JSON" in the Export tab |
| | `[tool execute]` → bulk_*_results | `toolkit/systemx_eval.py` (`run_direct`, `run_pairwise`); also reachable from the UI through `/api/bulk/run` |
| 5 Catalog | `[human select]` example_cases → selected_example | "Example catalog" dropdown + Load — `catalogPanel()` |
| | `[tool extract]` → example_criteria + example_responses | `extractExample()` / `loadExample()`; catalog in `server/catalog.json` |

See `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.
