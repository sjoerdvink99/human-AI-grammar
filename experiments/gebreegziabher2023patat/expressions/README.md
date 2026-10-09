# System X — pattern-assisted qualitative coding

A web app built from the Human-AI grammar design in [`design.json`](design.json).
A researcher codes a table of reviews. They build a codebook and label reviews. The
system then synthesises symbolic text patterns from those labels, trains a linear model
over where the patterns match, predicts codes for the rest of the reviews and highlights
the matched spans as evidence. The researcher can accept or reject predictions, curate,
edit and explore patterns, revise the codebook, and group or rank the reviews.

![screenshot](docs/screenshot.png)

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test
```

Requirements: Node 20 or newer, and the Claude Code CLI (`claude`) on the PATH and logged in.
Every model step runs `claude -p <prompt> --output-format json` with `CLAUDECODE` removed
from the environment. The call happens in `callModel()` / `claudeCliProvider()` in
`server/model.js`. To use another provider, replace the provider with `setProvider(fn)`.

Optional environment variables:
- `CLAUDE_BIN`: path to the CLI.
- `CLAUDE_MODEL`: passed as `--model`.
- `MODEL_TIMEOUT_MS`: timeout for one model call.
- `MODEL1_PROVIDER=local`: trains model_1 with local logistic regression instead of Claude.
- `WORKSPACE_FILE`: where the workspace is saved. The default is `data/workspace.json`.

On first start the app loads the sample dataset in `data/sample_reviews.csv`. To use your
own data, upload a CSV through the UI. The text column is found by its name (`text`,
`review`, `content`, …) or, failing that, by being the longest column. An `id` column is used
if there is one, and all other columns are shown as metadata.

## Design → code

Each representation is named after its design identifier (`reviews`, `codebook`,
`annotations`, `candidatePatterns`, `predictionPatterns`, `linearWeights`,
`codePredictions`, `matchedSpans`, …) in `server/store.js`.

| P | Step | Code | UI |
|---|---|---|---|
| 1 | human generate → codebook | `addCode` server/pipeline.js | Codebook "Add" form |
| 1 | human assign → annotations | `assignAnnotation` server/pipeline.js | "+ code" buttons on a review; select text → "Label span" |
| 2 | tool_2 extract → linguistic_features | `extractFeatures` server/nlp.js | (automatic) |
| 2 | tool_1 generate → candidate_patterns | `generateCandidates` server/patterns.js | Candidate patterns list |
| 2 | tool_1 select → prediction_patterns | `selectPredictionPatterns` server/patterns.js | Prediction patterns list |
| 2 | model_1 train → linear_weights | `model1Train` server/model.js (Claude CLI) | weights "w" in the pattern list |
| 2 | model_1 assign → code_predictions | `model1Assign` server/model.js | dashed prediction chips with % |
| 2 | tool_2 match → matched_spans | `matchSpans` server/patterns.js | coloured underlines in review text |
| 2 | human assign (loop to P1 state) | `decidePrediction` server/pipeline.js | ✓ / ✗ on prediction chips; auto re-run |
| 3 | human select → curated_prediction_set | checkboxes, `ui.curatedSel` public/app.js | ticks in pattern lists |
| 3 | model_1 train / assign → curated_weights, curated_code_predictions | `runCurated` → `trainAndAssign` server/pipeline.js | "Curated model" tab |
| 4 | human select → evidence_span | selection handler public/app.js | select text → popover |
| 4 | tool_1 generate → candidate_patterns_2 | `patternsFromSpan` server/pipeline.js | "Patterns from span" (tagged *span*) |
| 5 | human modify → prediction_patterns_2 | `modifyPredictionPattern` server/pipeline.js | Pattern tab editor, "Save pattern" |
| 5 | tool_2 match → revised_matches | `previewPattern` / `matchPattern` | live match strip + list + highlights |
| 6 | human select → selected_pattern | `selectPattern` public/app.js | click a candidate pattern |
| 6 | tool_2 match → matching_items | `exploreCandidate` server/pipeline.js | table of matching reviews |
| 7 | human modify → codebook_2, reassigned_patterns | pending ops in public/app.js | "Revise…": rename / merge / delete / move pattern |
| 7 | tool_1 assign → annotations_2 | `reassignAnnotations` server/patterns.js | "Apply & retrain" |
| 7 | tool_1 generate / select, model_1 train / assign → revised_code_predictions | `reviseCodebook` server/pipeline.js | (automatic after apply) |
| 8 | human specify → semantic_group_mode | Group by "semantic similarity" + mode | toolbar |
| 8 | model_2 translate → review_embeddings | `model2Translate` server/model.js (Claude CLI) | axes shown above list |
| 8 | tool_3 assign → semantic_groups | `semanticGroups` / `kmeans` server/cluster.js | grouped review list |
| 9 | human specify → prediction_group_mode | Group by "model suggestion" + mode | toolbar |
| 9 | model_3 assign → prediction_groups | `model3Assign` server/model.js (Claude CLI) | grouped review list |
| 10 | human specify → pattern_group_mode | Group by "pattern matches" + mode | toolbar |
| 10 | tool_2 match → pattern_matches | `patternMatches` server/patterns.js | — |
| 10 | tool_3 assign → pattern_groups | `groupByPatterns` server/cluster.js | grouped review list |
| 11 | human specify → ranking_strategy | "Rank by" select | toolbar |
| 11 | tool_3 rank → ranked_reviews | `rankReviews` server/cluster.js | reordered review list |

HTTP routes are in `server/index.js`. There is one route per process step, and every route is commented with its process number.

## Pattern language

The elements are:
- `word`: a literal word.
- `[lemma]`: any form of a lemma.
- `POS`: a universal part-of-speech tag.
- `ENT:TYPE`: a named-entity type.
- `*`: a gap of 0–3 tokens.
- `a|b`: either alternative.

Example: `[battery] * [die]|[drain]`.
