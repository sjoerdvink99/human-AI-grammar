# PLAN — System X (story canvas + trope-based inspiration)

The design has no goal, description, representation descriptions, references or images. From the
identifiers (canvas, trope database, seed/additive trope, storyline, consistency) I infer:
**a story-ideation tool where a writer builds a graph of story blocks on a canvas, gets trope-based
inspiration for a block by *combining* two tropes or *transforming* one trope, and generates
consistent storyline continuations for a block.** Defaults below were taken without waiting for confirmation.

## Stack (repo was empty)
- Vite + React + TypeScript client (`src/`), canvas with `@xyflow/react`.
- Express + TypeScript server (`server/`, run with `tsx`), one model function `callModel()` in
  `server/model/provider.ts` that shells out to `claude -p --output-format json` (CLAUDECODE removed),
  using `--json-schema` for structured output, `--tools ""`, `--no-session-persistence`.
- Persistence: canvas + inspiration/storyline history in `localStorage`. Trope database in `server/data/tropes.csv`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| canvas | `Canvas {blocks: StoryBlock[], links: StoryLink[]}` graph | blocks: id, kind (plot/character/setting), title, text, position; links: source→target (plot order or association) | `src/types.ts`, `src/state/canvasStore.ts` |
| trope_database | `Trope[]` tabular | id, name, category, description, example | `server/data/tropes.csv`, `server/tools/tropeDatabase.ts`, `src/components/TropeTable.tsx` |
| target_block (1, 2) | selected block id (categorical over canvas blocks) | `src/App.tsx` state |
| target_story_block | selected block id | same |
| combination_settings | `{seedTropeId|null, additiveStrategy: similar|contrasting|random, count, context, guidance}` | `src/types.ts`, `CombinationPanel.tsx` |
| transformation_settings | `{seedTropeId|null, intensity: subtle|moderate|radical, count, context, guidance}` | `TransformationPanel.tsx` |
| storyline_settings | `{direction: continue|bridge|alternative, count, beats, guidance}` | `StorylinePanel.tsx` |
| seed_trope / additive_trope | `Trope` + match score | `server/tools/matchTropes.ts` |
| trope_attributes | `{seed: TropeAttributes, additive: TropeAttributes}` (roles, setting, conflict, keyElements, tone) | `server/model/steps.ts` |
| combination_inspirations* | `{title, premise, howTheyCombine, blockText}[]` | same |
| implicit_constraints* | `string[]` | same |
| constraint_changes* | `{constraint, change}` shown as text list | same |
| transformation_inspirations* | `{title, changedConstraint, premise, blockText}[]` | same |
| consistency_frame | `{target, preceding[], following[], characters[], settings[]}` | `src/tools/consistencyFrame.ts` |
| storyline_candidates* | `{title, summary, beats[]}[]` | `server/model/steps.ts` |
| consistency_assessment | `{candidateIndex, consistent, score 1–5, issues[]}[]` | same |

## Transformations
| process | step | code |
|---|---|---|
| P1 | human expand canvas_1→canvas_2 | "Add block" buttons, link drag (`Canvas.tsx`) |
| P1 | human modify canvas_2→canvas_3 | inline block editor, delete, move (`BlockEditor.tsx`) |
| P2 | human select target_block_1 | click block on canvas |
| P2 | human specify combination_settings_1 | `CombinationPanel` form (context pre-filled from block, editable) |
| P2 | tool match → seed_trope_1 | `POST /api/combination/match-seed` → `matchSeedTrope()` (TF-IDF cosine, or pinned trope) |
| P2 | tool match → additive_trope_1 | `POST /api/combination/match-additive` → `matchAdditiveTrope()` |
| P2 | model_1 extract → trope_attributes_1 | `POST /api/combination/extract` → `extractTropeAttributes()` |
| P2 | model_1 generate~ → combination_inspirations_1* | `POST /api/combination/generate` → `generateCombinationInspirations()` |
| P2 | human modify → canvas_2 (loop) | inspiration cards: edit text, "Apply to block"/"Add as linked block"; "Generate again" |
| P3 | select / specify / tool match seed_trope_2 | `TransformationPanel`, `matchSeedTrope()` |
| P3 | model_1 extract → implicit_constraints_1* | `extractImplicitConstraints()` |
| P3 | model_1 expand~ → constraint_changes_1* | `expandConstraintChanges()` |
| P3 | model_1 generate~ → transformation_inspirations_1* | `generateTransformationInspirations()` |
| P3 | human modify → canvas_2 (loop) | same apply controls |
| P4 | human select target_story_block_1, specify storyline_settings_1 | `StorylinePanel` |
| P4 | tool extract → consistency_frame_1 | `extractConsistencyFrame()` (graph walk) |
| P4 | model_1 generate~ → storyline_candidates_1* | `generateStorylineCandidates()` |
| P4 | model_2 evaluate~ → consistency_assessment_1 | `assessConsistency()` (separate system prompt/model) |
| P4 | tool execute → loop | `executeConsistencyCheck()`: keep candidates with consistent && score≥4; if none pass, regenerate (max 3 rounds) |

model_1 = generator config (default `sonnet`), model_2 = evaluator config (default `haiku`), both env-overridable.

## Open choices (defaults taken)
- Layout: canvas left (~60%), right sidebar with tabs Combine / Transform / Storyline / Trope DB.
- Process 2/3/4 steps run automatically after "Generate"; each intermediate representation is shown as it arrives.
- Storyline results are shown with their assessment; adding a candidate to the canvas is a P1 human expand/modify.
