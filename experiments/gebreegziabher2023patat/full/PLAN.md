# PLAN — System X (human-AI qualitative coding with interpretable patterns)

Design: `design.json` (11 processes, no references, no images).

## Stack (repository was empty — default chosen)

- **Backend**: Node 20, Express, plain ESM JavaScript (`server/`). Holds all application state, persisted to `data/state.json`.
- **Frontend**: React + TypeScript via Vite (`web/`). Dev: Vite proxy to the API; prod: Express serves `web/dist`.
- **tool_2 (NLP + matching)**: `wink-nlp` + `wink-eng-lite-web-model` (tokens, lemmas, POS, entities) and WordNet (`natural` + `wordnet-db`) for soft-match synonyms; own pattern matcher.
- **tool_1 (synthesis + selection)**: own enumerative pattern synthesizer over token abstractions + greedy selector (≤5 per code).
- **model_1 (linear classifier)**: own L2-regularised logistic regression over binary pattern-match features, per code.
- **model_2 (sentence embeddings)**: `@huggingface/transformers` running `Xenova/all-MiniLM-L6-v2` locally (downloaded on first use).
- **model_3 (pre-trained language model)**: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one function `callLanguageModel()` in `server/models/provider.js`.
- **tool_3 (clustering + ranking)**: own agglomerative (average-linkage, cosine) clustering, signature grouping, confidence ranking.
- Tests: `node --test` on the deterministic engines.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| reviews | `Review[]` {id, text} (table) | dataset of short text items | server/state.js, web ReviewTable |
| codebook | `Code[]` {id, name, description, color} | thematic codes | server/state.js, web CodebookPanel |
| annotations | `Annotation[]` {reviewId, codeId, label: +1/-1, evidence?} | user labels | server/state.js |
| linguistic_features | `Token[][]` per review {text, lower, lemma, pos, ent, start, end} | NLP features | server/tools/nlp.js |
| candidate_patterns | `Pattern[]` per code {id, codeId, elements, text, precision, recall, f1, coverage} | synthesized rules | server/tools/synth.js |
| prediction_patterns | `Pattern[]` ≤5 per code | selected rules | server/tools/synth.js `selectPatterns` |
| linear_weights | `{codeId: {bias, weights{patternId}}}` | logistic regression | server/models/linear.js |
| code_predictions | `{reviewId, codeId, prob, matchedPatternIds}` | recommendations | server/pipeline.js |
| matched_spans | `{reviewId, patternId, start, end}` | rule-matched spans | server/tools/match.js |
| curated_prediction_set | pins/removals applied to prediction set | | server/pipeline.js `curate` |
| curated_weights / curated_code_predictions | as above, after curation | | server/pipeline.js |
| evidence_span | {reviewId, codeId, start, end, polarity} | user-highlighted span | web ReviewDetail |
| candidate_patterns_2 | span-constrained rules | | synth.js `synthesizeFromSpan` |
| prediction_patterns_2 | pattern with edited soft-match synonym list | | state.softMatchOverrides |
| revised_matches | highlighted positions of edited pattern | | match.js |
| selected_pattern / matching_items | pattern filter + filtered table | | web state `patternFilter` |
| codebook_2, reassigned_patterns, annotations_2, codebook_* | revised codebook flow | | server/codebook.js |
| semantic_group_mode / prediction_group_mode / pattern_group_mode | `groupMode` toggle | | web Explore bar |
| review_embeddings | number[][] | MiniLM vectors | server/models/embed.js |
| semantic_groups / prediction_groups / pattern_groups / pattern_matches | `{groupId, label, reviewIds}` | | server/tools/cluster.js, server/models/llmclassify.js |
| ranking_strategy | 'positive' \| 'negative' \| 'uncertain' + codeId | | web Explore bar |
| ranked_reviews | ordered review ids | | server/tools/cluster.js `rankReviews` |

## Transformations (process order)

| process | actor op | implementation |
| --- | --- | --- |
| 1 | human generate (codebook) | CodebookPanel "Add code" |
| 1 | human assign (annotations) | code chips on each review (+ / −) |
| 2 | tool_2 extract | nlp.js `extractFeatures` |
| 2 | tool_1 generate | synth.js `synthesizeCandidates` |
| 2 | tool_1 select | synth.js `selectPatterns` |
| 2 | model_1 train | linear.js `trainLinear` |
| 2 | model_1 assign | linear.js `predict` |
| 2 | tool_2 match | match.js `matchSpans` |
| 2 | human assign (loop) | Accept / Reject on recommendation; auto-retrain every 10 new annotations, "Retrain" button |
| 3 | human select | Pin / Remove buttons in PatternPanel |
| 3 | model_1 train / assign | pipeline `retrainFromCurated` |
| 4 | human select (evidence span) | highlight text in ReviewDetail → "Use as evidence" |
| 4 | tool_1 generate | synth.js `synthesizeFromSpan` |
| 5 | human modify | synonym editor on soft-match elements |
| 5 | tool_2 match | re-match, show revised highlights |
| 6 | human select / tool_2 match | click pattern → filter table |
| 7 | human modify | rename / merge / delete / split dialog (split moves patterns) |
| 7 | tool_1 assign / generate / select, model_1 train / assign | codebook.js + pipeline |
| 8 | human specify / model_2 translate / tool_3 assign | Group by "Meaning" |
| 9 | human specify / model_3 assign | Group by "Predicted code (LLM)" |
| 10 | human specify / tool_2 match / tool_3 assign | Group by "Patterns" |
| 11 | human specify / tool_3 rank | Sort by confidence menu |

## Open choices and defaults (taken without waiting)

- Persistence: single JSON file, single project.
- Layout: three columns — codebook (left), data table (centre), patterns (right); explore toolbar on top.
- Dataset: bundled sample of ~90 short restaurant/product reviews; CSV/TXT upload also supported.
- Retrain trigger: after every 10 new annotations (counted server-side) and on "Retrain now".
- Recommendation threshold: probability ≥ 0.5.
