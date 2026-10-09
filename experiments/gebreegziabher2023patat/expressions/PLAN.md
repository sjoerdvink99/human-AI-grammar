# PLAN — System X (pattern-assisted qualitative coding of reviews)

The design (`design.json`) has 11 processes, no goal, no descriptions, no representation
descriptions, no references and no images. Everything below that is not a literal
identifier/operation from the expressions is an inferred default (see NOTES.md).

Inferred purpose: a researcher qualitatively codes a table of reviews. They build a
codebook, label reviews, and the system synthesises symbolic text patterns from the
labels, trains a linear model over pattern matches, predicts codes for the remaining
reviews and highlights the matched spans as evidence. The researcher can curate,
edit and explore patterns, restructure the codebook, and group / rank the reviews.

## Stack (repository was empty)

- Node 20 + Express backend (`server/`), vanilla JS single-page frontend (`public/`), no build step.
- `wink-nlp` + `wink-eng-lite-web-model` for linguistic features (tool_2 extract).
- Persistence: one JSON workspace file `data/workspace.json`.
- Every model step goes through `callModel()` in `server/model.js`, which runs
  `claude -p <prompt> --output-format json` with `CLAUDECODE` removed from the env.
- Tests: `node --test`.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| reviews | tabular | rows `{id, text, ...extra columns}` loaded from CSV / sample | server/store.js, public/app.js (review table) |
| codebook (v1, v2) | record | `{version, codes:[{id,name,description,color}]}` | server/store.js, codebook panel |
| annotations (v1, v2) | label record* | `{id, reviewId, codeId, polarity:+1/-1, span?:{start,end,text}}` | server/store.js |
| linguistic_features | artifact record* | per review: tokens `{text,lower,lemma,pos,ent,stop,start,end}` | server/nlp.js |
| candidate_patterns (v1, v2) | artifact formal* | `{id, codeId, pattern, pos, neg, precision, recall, f1, source}` | server/patterns.js |
| prediction_patterns (v1, v2) | artifact formal* | selected subset of candidates per code (editable) | server/patterns.js |
| linear_weights | numeric | per code `{bias, weights:{patternId:w}}` | server/model.js |
| code_predictions | label record* | `{reviewId, codeId, score, matchedPatternIds}` | server/pipeline.js |
| matched_spans | selection language* | `{reviewId, patternId, codeId, start, end, text}` | server/patterns.js, highlighted in table |
| curated_prediction_set / curated_weights / curated_code_predictions | formal* / numeric / label* | human-chosen pattern subset, its weights, its predictions | server/pipeline.js, "Curated model" tab |
| evidence_span | selection language | text span the user highlights in a review | public/app.js |
| revised_matches | selection spatial* | `{reviewId, start, end}` positions of an edited pattern; shown as a match strip + highlights | "Pattern editor" tab |
| selected_pattern / matching_items | selection formal / selection tabular | clicked candidate; filtered table of matching reviews | "Pattern explorer" tab |
| reassigned_patterns | artifact formal* | prediction patterns with a human-changed codeId | codebook / pattern panel |
| codebook_candidate_patterns / codebook_prediction_patterns / codebook_weights / revised_code_predictions | as above, recomputed after codebook change | server/pipeline.js |
| semantic_group_mode / prediction_group_mode / pattern_group_mode / ranking_strategy | instruction categorical | dropdowns above the review table | public/app.js |
| review_embeddings | numeric* | per review score vector over model-named semantic axes | server/model.js |
| semantic_groups / prediction_groups / pattern_groups | label record* | `{reviewId, groupId, groupLabel}` | server/cluster.js, server/model.js |
| pattern_matches | label record* | `{reviewId, patternIds}` | server/patterns.js |
| ranked_reviews | tabular | review rows in ranked order with rank key | server/cluster.js |

## Transformations (process order)

| P | actor op | function | file |
| --- | --- | --- | --- |
| 1 | human generate (codebook) | codebook editor: add code | public/app.js → `POST /api/codebook` |
| 1 | human assign (annotations) | click code chip on a review (optionally with selected span) | public/app.js → `POST /api/annotations` |
| 2 | tool_2 extract | `extractFeatures` | server/nlp.js |
| 2 | tool_1 generate | `generateCandidates` | server/patterns.js |
| 2 | tool_1 select | `selectPredictionPatterns` | server/patterns.js |
| 2 | model_1 train | `model1Train` (Claude) | server/model.js |
| 2 | model_1 assign | `model1Assign` | server/model.js |
| 2 | tool_2 match | `matchSpans` | server/patterns.js |
| 2 | human assign (loop) | accept / reject prediction buttons → back to P1 state | public/app.js |
| 3 | human select | checkboxes on candidate/prediction patterns, "Train curated model" | public/app.js |
| 3 | model_1 train / assign | `runCurated` | server/pipeline.js |
| 4 | human select (evidence span) | select text in a review, "Patterns from selection" | public/app.js |
| 4 | tool_1 generate | `generateFromSpan` → candidate_patterns v2 | server/patterns.js |
| 5 | human modify | edit pattern text in pattern editor | public/app.js |
| 5 | tool_2 match | `matchPattern` → revised_matches | server/patterns.js |
| 6 | human select | click a candidate pattern | public/app.js |
| 6 | tool_2 match | `matchPattern` → matching_items table | server/patterns.js |
| 7 | human modify | rename/merge/delete code, reassign pattern to another code | public/app.js |
| 7 | tool_1 assign | `reassignAnnotations` → annotations v2 | server/patterns.js |
| 7 | tool_1 generate / select, model_1 train / assign | `runCodebookRevision` | server/pipeline.js |
| 8 | human specify | "Group by: semantic (mode)" dropdown | public/app.js |
| 8 | model_2 translate | `model2Translate` (Claude embeddings over named axes) | server/model.js |
| 8 | tool_3 assign | `kmeans` | server/cluster.js |
| 9 | human specify | "Group by: model (mode)" dropdown | public/app.js |
| 9 | model_3 assign | `model3Assign` (Claude) | server/model.js |
| 10 | human specify | "Group by: patterns (mode)" | public/app.js |
| 10 | tool_2 match / tool_3 assign | `patternMatches`, `groupByPatterns` | server/patterns.js, server/cluster.js |
| 11 | human specify | "Rank by" dropdown | public/app.js |
| 11 | tool_3 rank | `rankReviews` | server/cluster.js |

## Images
None in the design.

## Open choices and defaults taken
- Model provider: Claude Code CLI behind `callModel` (instructed).
- Persistence: JSON file. Layout: three columns (codebook+patterns | review table | detail tabs).
- Process 2 trigger: a "Run pattern model" button, and automatically after every accept/reject loop step.
- Pattern language: token sequence of `word`, `[lemma]`, `POS`, `ENT:TYPE`, `*` (gap ≤ 3 tokens).
- No steps beyond the design are added.
