# System X — human-AI qualitative coding with interpretable patterns

Built from `design.json` (Human-AI grammar design). Users code short text items, the system learns
interpretable text patterns from those annotations, recommends codes with the matched spans as
explanation, and lets the user curate patterns, correct them with highlighted evidence, edit soft
matches, revise the codebook, and explore the data by grouping and ranking.

## Run

```bash
npm install
npm start            # builds the frontend, serves app + API on http://localhost:3001
# or, for development: npm run dev   (Vite on :5173 proxying to the API on :3001)
npm test             # engine tests
npm run typecheck
```

Requirements: Node 20+. Process 9 calls the local `claude` CLI (`claude -p --output-format json`,
`CLAUDECODE` removed from the environment); set `CLAUDE_BIN` to override the binary. Process 8
downloads `Xenova/all-MiniLM-L6-v2` (~25 MB) on first use. State is kept in `data/state.json`.

![main view](docs/screenshot.png)

## Design → code map

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Initial code development | `[human generate]` codebook | `web/src/CodebookPanel.tsx` “Add code” → `POST /api/codes` |
| | `[human assign]` annotations | `web/src/ReviewList.tsx` (+code / − / ×) → `POST /api/annotations` |
| 2 Pattern learning & recommendations | `[tool_2 extract]` linguistic_features | `server/tools/nlp.js` `extractFeatures` (wink-nlp) |
| | `[tool_1 generate]` candidate_patterns | `server/tools/synth.js` `synthesizeCandidates` |
| | `[tool_1 select]` prediction_patterns | `server/tools/synth.js` `selectPatterns` (≤5/code) |
| | `[model_1 train]` linear_weights | `server/models/linear.js` `trainLogistic` via `pipeline.js` `trainAndAssignCode` |
| | `[model_1 assign]` code_predictions | `server/models/linear.js` `predictProb` |
| | `[tool_2 match]` matched_spans | `server/pipeline.js` `reviewView` + `server/tools/match.js` |
| | `[human assign]` (loop) | recommendation chips ✓/✗ in `ReviewList.tsx`; auto-retrain every 10 annotations (`maybeAutoTrain`), “Retrain now” (`POST /api/train`) |
| 3 Curate prediction patterns | `[human select]` | Pin / Remove / Restore in `web/src/PatternPanel.tsx` → `POST /api/curate` |
| | `[model_1 train]` / `[model_1 assign]` | `server/pipeline.js` `curate` |
| 4 Correct with text selections | `[human select]` evidence_span | text selection + “has / does not have” bar in `ReviewList.tsx` → `POST /api/evidence` |
| | `[tool_1 generate]` candidate_patterns_2 | `synthesizeCandidates` with `spanConstraints` (`pipeline.js` `addEvidence`) |
| 5 Edit soft matches | `[human modify]` prediction_patterns_2 | `SoftMatchEditor` in `PatternPanel.tsx` → `POST /api/softmatch` |
| | `[tool_2 match]` revised_matches | `matchText` in `/api/softmatch`; shown as highlighted filter in the table |
| 6 Inspect pattern matches | `[human select]` / `[tool_2 match]` | “Inspect” → `POST /api/patterns/match` → table filter |
| 7 Revise the codebook | `[human modify]` | Rename / Merge / Split / Delete dialogs in `CodebookPanel.tsx` → `POST /api/codebook` |
| | `[tool_1 assign]` annotations_2 | `server/codebook.js` `reviseCodebook` |
| | `[tool_1 generate/select]`, `[model_1 train/assign]` | `trainRound(state, 'codebook:…', affectedCodes)` |
| 8 Group by semantic similarity | `[human specify]` | “Group by: Meaning” in `web/src/ExploreBar.tsx` |
| | `[model_2 translate]` | `server/models/embed.js` `embedTexts` |
| | `[tool_3 assign]` | `server/tools/cluster.js` `agglomerative` |
| 9 Group by model-predicted codes | `[human specify]` | “Group by: Predicted code” |
| | `[model_3 assign]` | `server/models/classify.js` `predictCodesWithLM` → `server/models/provider.js` `callLanguageModel` |
| 10 Group by learned patterns | `[human specify]` / `[tool_2 match]` / `[tool_3 assign]` | “Group by: Patterns” → `/api/group` → `groupBySignature` |
| 11 Rank by confidence | `[human specify]` / `[tool_3 rank]` | “Rank by confidence” menu → `POST /api/rank` → `rankReviews` |

## Pattern language

`word` exact word · `[lemma]` any inflection · `(soft)` word or synonym (WordNet, user-editable) ·
`$POS` part of speech · `#ENT` entity type · `*` gap of 0–3 tokens; elements joined with `+`.
