# PLAN — System X (LLM-as-a-judge criteria workbench)

Repository was empty apart from `design.json`. Recommended default taken without waiting (per experiment instructions).

## Stack
- **Backend**: Node 20, zero dependencies (`node:http`), ES modules. `server/`.
- **Frontend**: single-page vanilla HTML/CSS/JS served statically. `public/`.
- **Model provider**: one function `callModel({system, prompt, model, json})` in `server/model.js` that shells out to `claude -p --output-format json` with `CLAUDECODE` removed from the env. Swap provider by editing only that function.
- **Python toolkit**: stdlib-only `toolkit/systemx_eval.py` (processes 3 & 4), with its own single `call_model()` using the same CLI. The web app can also launch it on an uploaded CSV via `/api/bulk/*`.
- **Persistence**: browser `localStorage` for the workspace (criteria, responses, run history). No database.
- **Tests**: `node --test` for deterministic tool steps (compose, reorder, select, evaluate, ranking), `python3 -m unittest` for toolkit parsing.

## Representations
| id | type | contents | file |
|---|---|---|---|
| direct_responses | `string[]` | outputs to rate | public/app.js (state.direct.responses) |
| direct_context | `{[k]:string}` | optional context fields (name/value) | state.direct.context |
| direct_criteria | `{name, description, options:[{name, description}]}` | rubric | state.direct.criteria |
| direct_expected | `(string\|null)[]` | expected option per response | state.direct.expected |
| direct_evaluator | `'haiku'\|'sonnet'\|'opus'` | judge model | state.direct.evaluator |
| direct_requests / direct_reordered_requests | `{responseIndex, criteria, context, response, options[]}[]` | judge prompts (records) | server/direct.js |
| direct_assessments / reordered | `string[]` | free-text reasoning | server/direct.js |
| direct_explanations | `string[]` | extracted explanation | server/direct.js |
| direct_scores / reordered | `{[option]:number}[]` normalized to sum 1 | option likelihoods | server/direct.js |
| direct_judgments / reordered | `string[]` (one of option names; validated) | selected answer | server/direct.js |
| direct_results | table rows `{response, judgment, explanation, expected, agreement, confidence, positional_bias, reordered_judgment}` | results | server/direct.js, rendered in app.js |
| pairwise_* | analogous; pairs = all i<j combinations | | server/pairwise.js |
| pairwise_expected_ranks | `(number\|null)[]` 1 = best | | state.pairwise.expectedRanks |
| pairwise_scores | `{a:number, b:number}` summing to 1 | preference strength | server/pairwise.js |
| pairwise_pair_winners | `'A'\|'B'` per pair (as response indices) | | server/pairwise.js |
| pairwise_results | rows `{response, wins, win_rate, rank, expected_rank, rank_agreement, order_sensitive_pairs}` + per-pair table | | server/pairwise.js |
| direct_criteria_json / pairwise_criteria_json | exported JSON file | | public/app.js export, toolkit reads |
| bulk_*_responses | CSV (column `response`, optional context columns; pairwise: rows grouped by `group` column, or `response_1..n` columns) | | toolkit |
| bulk_*_results | CSV output | | toolkit |
| example_cases | JSON catalog | | server/catalog.json |
| selected_example / example_criteria / example_responses | | | app.js `loadExample` |

## Transformations (process order)
P1 Direct: human specify (responses/context/criteria editors) → human assign (expected dropdowns) → human select (evaluator buttons) → tool compose `composeDirectRequests` → model generate `generateAssessment` → model extract `extractExplanation` → model evaluate `scoreOptions` → tool select `selectJudgment` → tool modify `reorderRequests` → model generate (reversed) → model evaluate (reversed) → tool select (reversed) → tool evaluate `buildDirectResults` → human modify (edit setup, "Re-run" button; earlier runs kept in history).
P2 Pairwise: same shape in `server/pairwise.js` (`composePairRequests`, `swapPairs`, `buildPairwiseResults`).
P3/P4: human clicks "Export JSON" (tool translate `criteriaToJson`) → toolkit `systemx_eval.py direct|pairwise --criteria x.json --data y.csv` (tool execute) → results CSV.
P5: Catalog dropdown (human select) → `loadExample` (tool extract) populates criteria + responses.

## Images
None in the design.

## Open choices (defaults taken)
- Layout: top tabs (Direct / Pairwise / Bulk export), left setup column, right results column.
- Evaluators: Claude haiku/sonnet/opus via CLI aliases.
- Scores: CLI has no logprobs, so the "model evaluate" step asks the judge for a probability distribution as JSON; normalized and validated in code.
- Concurrency: 4 parallel CLI calls.
