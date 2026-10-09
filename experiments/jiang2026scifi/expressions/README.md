# Story Canvas — trope-based story ideation

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X"). Writers build a story as a
graph of blocks (plot events, characters, settings) on a canvas, then:

- **Combine** — match a trope to a block, add a second trope, and get inspirations that fuse the two;
- **Transform** — find the trope a block leans on, list its implicit constraints, change them, and get inspirations that twist the trope;
- **Storyline** — generate storyline candidates for a plot block; a second model checks each one against the characters, settings and earlier events, and the app regenerates automatically when none passes.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run build      # type check + production build
npm start          # serve the built app and API on :8787
```

Environment: `MODEL_1` (generator, default `sonnet`), `MODEL_2` (evaluator, default `haiku`), `CLAUDE_BIN`, `PORT`.

All model calls go through `callModel()` in `server/model/provider.ts`, which runs
`claude -p --output-format json --json-schema … --system-prompt … --tools ""` without the `CLAUDECODE`
environment variable. To switch providers, change only that function.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `canvas_1` (starter canvas) | `starterCanvas()` in `src/state/canvasStore.ts` |
| 1 | `[human expand]` → `canvas_2` | "+ Plot / + Character / + Setting", "+ Linked plot", dragging links (`src/App.tsx`, `src/components/Canvas.tsx`, `addBlock`/`addLink`) |
| 1 | `[human modify]` → `canvas_3` | `src/components/BlockEditor.tsx`, moving and deleting blocks in `Canvas.tsx` (`updateBlock`/`removeBlocks`) |
| 2 | `[human select]` → `target_block_1` | clicking a block while the Combine tab is open (`select()` in `src/App.tsx`) |
| 2 | `[human specify]` → `combination_settings_1` | settings form in `src/components/CombinationPanel.tsx`; validated by `combinationSettings()` in `server/index.ts` |
| 2 | `[tool match]` → `seed_trope_1` | `matchSeedTrope()` in `server/tools/matchTropes.ts` (`POST /api/combination/match-seed`) |
| 2 | `[tool match]` → `additive_trope_1` | `matchAdditiveTrope()` (`POST /api/combination/match-additive`) |
| 2 | `[model_1 extract]` → `trope_attributes_1` | `extractTropeAttributes()` in `server/model/steps.ts` |
| 2 | `[model_1 generate]~` → `combination_inspirations_1*` | `generateCombinationInspirations()` |
| 2 | `[human modify]` → back to `canvas_2` | inspiration cards (`InspirationCard` in `src/components/common.tsx`, `applyInspiration()` in `src/state/applyInspiration.ts`), "Combine again" |
| 3 | `[human select]` → `target_block_2`, `[human specify]` → `transformation_settings_1` | `src/components/TransformationPanel.tsx` |
| 3 | `[tool match]` → `seed_trope_2` | `matchSeedTrope()` (`POST /api/transformation/match-seed`) |
| 3 | `[model_1 extract]` → `implicit_constraints_1*` | `extractImplicitConstraints()` |
| 3 | `[model_1 expand]~` → `constraint_changes_1*` | `expandConstraintChanges()` |
| 3 | `[model_1 generate]~` → `transformation_inspirations_1*` | `generateTransformationInspirations()` |
| 3 | `[human modify]` → back to `canvas_2` | same inspiration cards, "Transform again" |
| 4 | `[human select]` → `target_story_block_1`, `[human specify]` → `storyline_settings_1` | `src/components/StorylinePanel.tsx` |
| 4 | `[tool extract]` → `consistency_frame_1` | `extractConsistencyFrame()` in `shared/tools/consistencyFrame.ts` |
| 4 | `[model_1 generate]~` → `storyline_candidates_1*` | `generateStorylineCandidates()` |
| 4 | `[model_2 evaluate]~` → `consistency_assessment_1` | `assessConsistency()` (separate model and system prompt) |
| 4 | `[tool execute]` → back to `consistency_frame_1 + storyline_settings_1` | `executeConsistencyCheck()` in `shared/tools/consistencyCheck.ts`; loop in `StorylinePanel.run()` |
| — | `trope_database_1` | `server/data/tropes.csv`, `server/tools/tropeDatabase.ts`, `src/components/TropeTable.tsx` |

Types for every representation are in `shared/types.ts`, named after the design identifiers.
See `PLAN.md` for the plan and `NOTES.md` for the decisions the design left open.
