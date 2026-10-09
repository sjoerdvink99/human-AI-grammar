# PLAN — System X (sci-fi ideation canvas)

Design: `design.json` (4 processes, no references, no images).
Stack (repo was empty): **zero-dependency Node 20 backend** (`node:http`) + **vanilla JS/SVG frontend** served statically; tests with `node:test`.
All model steps go through one function `callModel()` in `server/llm.js`, which shells out to `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| canvas (1→2→3) | graph `{blocks[], links[], version}` | blocks `{id, kind: world\|story, title, text, tags[], x, y}`; links `{id, from, to, type: internal\|temporal, tag}` | `public/canvas.js`, `public/app.js` (state), `server/consistencyFrame.js` (reader) |
| trope_database_1 | tabular | rows `{id, name, category, description}` | `data/tropes.json`, `server/tropes.js`, Trope DB table view |
| target_block_1 / target_block_2 | selection | id of a worldbuilding block | `app.js` `state.targetBlock` |
| combination_settings_1 | instruction record | `{categories[], requirements}` | Combination panel form |
| seed_trope_1 / seed_trope_2 | record | trope row + similarity score | `tropes.matchSeedTrope` |
| additive_trope_1 | record | trope row + similarity to seed | `tropes.matchAdditiveTropes` |
| trope_attributes_1 | record | `{seed: {attributes[]}, additive: {attributes[]}}` | `server/novelty.js` `extractTropeAttributes` |
| combination_inspirations_1 | record* | `{title, category, description, combines}` | `novelty.generateCombinationInspirations` |
| transformation_settings_1 | instruction record | `{categories[], requirements}` | Transformation panel form |
| implicit_constraints_1 | language* | strings | `novelty.extractImplicitConstraints` |
| constraint_changes_1 | language* | strings (break/extend) | `novelty.expandConstraintChanges` |
| transformation_inspirations_1 | record* | `{title, category, description, change}` | `novelty.generateTransformationInspirations` |
| target_story_block_1 | selection | id of a storyline block | `app.js` `state.targetStoryBlock` |
| storyline_settings_1 | instruction record | `{focus: [internal, temporal], requirements, count}` | Storyline panel form |
| consistency_frame_1 | record | `{target, worldbuilding[], preceding[], following[]}` | `server/consistencyFrame.js` |
| storyline_candidates_1 | record* | `{title, text}` | `server/storyline.js` |
| consistency_assessment_1 | evaluation record | per candidate `{internal, temporal (1–7), internalJustification, temporalJustification}` | `server/storyline.js` |

## Transformations

| Process | Actor op | Implementation |
| --- | --- | --- |
| 1 | human expand | add worldbuilding/storyline block buttons, double-click canvas (`canvas.js`) |
| 1 | human modify | drag, edit text/tags in inspector, draw vertical (internal) / horizontal (temporal) links from block handles, tag/delete links |
| 2 | human select | click a worldbuilding block on canvas → `target_block` |
| 2 | human specify | category chips + requirements field |
| 2 | tool match | `tropes.matchSeedTrope` (TF-IDF cosine) — `POST /api/combination/match` |
| 2 | tool match | `tropes.matchAdditiveTropes` (moderate-similarity band); writer may choose another additive trope |
| 2 | model_1 extract | `novelty.extractTropeAttributes` — `POST /api/combination/extract` |
| 2 | model_1 generate~ | `novelty.generateCombinationInspirations` — `POST /api/combination/generate` |
| 2 | human modify (loop) | edit block / seed trope / settings and "Regenerate"; earlier rounds kept |
| 3 | human select / specify | as above, Transformation tab |
| 3 | tool match | `tropes.matchSeedTrope` — `POST /api/transformation/match` |
| 3 | model_1 extract | `novelty.extractImplicitConstraints` |
| 3 | model_1 expand~ | `novelty.expandConstraintChanges` |
| 3 | model_1 generate~ | `novelty.generateTransformationInspirations` |
| 3 | human modify (loop) | as process 2 |
| 4 | human select | click a storyline block |
| 4 | human specify | consistency focus tags + requirements + count |
| 4 | tool extract | `consistencyFrame.extractConsistencyFrame` |
| 4 | model_1 generate~ | `storyline.generateStorylineCandidates` |
| 4 | model_2 evaluate~ | `storyline.evaluateConsistency` (separate prompt/config, `MODEL_2`) |
| 4 | tool execute (loop) | `storyline.runConsistencyLoop`: keep ≥5 on both scores, regenerate the rest from frame+settings, max 4 rounds; progress streamed as NDJSON |

## Open choices (defaults taken)

- Model provider: Claude Code CLI, `MODEL_1`/`MODEL_2` env (default `sonnet`), structured output via `--json-schema`, validated in code.
- Persistence: canvas in `localStorage`, plus JSON export/import.
- Layout: canvas left (main), side panel right with block inspector + tabs (Combination / Transformation / Storyline), Trope DB modal table.
- Trope database: ~60 hand-written sci-fi tropes bundled in `data/tropes.json`.
- Semantic retrieval: local TF-IDF cosine (no embedding API available).
- Using an inspiration: "Add to canvas" creates a new block (process 1 human expand); storyline suggestions can replace the target block text (process 1 human modify).
