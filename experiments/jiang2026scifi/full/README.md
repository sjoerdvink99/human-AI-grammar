# System X — sci-fi ideation canvas

![Screenshot of the rebuilt app](screenshot.webp)

A web app for writers to develop science-fiction ideas on a canvas of **worldbuilding** and **storyline** blocks linked by
**internal** (vertical) and **temporal** (horizontal) consistency links, with two generators:

- **Novelty generator** — worldbuilding inspirations by trope *combination* or trope *transformation*.
- **Consistency generator** — storyline suggestions scored 1–7 for internal and temporal consistency; suggestions below 5 are regenerated automatically.

Built from [`design.json`](design.json) (Human-AI grammar design). See `PLAN.md` for the plan and `NOTES.md` for decisions.

## Run

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No npm dependencies.

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit tests for the tool steps and loop (model calls mocked)
npm run check        # syntax check of all modules
```

Environment: `MODEL_1`, `MODEL_2` (CLI model aliases, default `sonnet`), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `MODEL_PROVIDER`.

## Using it

1. **Canvas** — `+ Worldbuilding` / `+ Storyline` add blocks; drag to move, click to edit in the inspector (title, text, element tags).
   Drag the round bottom handle onto another block for an internal link; drag a storyline block's square right handle onto the
   next event for a temporal link. Click a link to tag or delete it. `Delete` removes the selection. The canvas is saved in the browser; Export/Import JSON.
2. **Combination / Transformation** — select a worldbuilding block, optionally pick element categories and requirements, press *Generate*.
   Change the seed trope (or, for combination, the additive trope) from the dropdowns, or edit the block/settings and *Regenerate*. Earlier rounds stay listed. *Add to canvas* turns an inspiration into a block.
3. **Storyline** — select a storyline block, choose the consistency tags to enforce, add requirements, press *Generate*. Passing suggestions show their scores and justifications; regenerated ones are kept under "Regenerated". *Use in block* writes a suggestion into the block.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Construct Ideation Canvas | `[human expand]` | `addBlock`, `addLink` in `public/canvasModel.js`; toolbar + handle drag in `public/canvas.js` |
| | `[human modify]` | `updateBlock`, `updateLink`, `moveBlock`, `remove*` (`canvasModel.js`); inspector in `public/app.js` `renderInspector` |
| 2 Combination | `[human select]` | `select()` sets `state.targetBlock` (`app.js`) |
| | `[human specify]` | `settingsFormHtml('comb')` → `state.combination.settings` |
| | `[tool match]` seed | `matchSeedTrope` (`server/tropes.js`), `POST /api/combination/match` |
| | `[tool match]` additive | `matchAdditiveTropes` (`server/tropes.js`), same endpoint |
| | `[model_1 extract]` | `extractTropeAttributes` (`server/novelty.js`), `POST /api/combination/extract` |
| | `[model_1 generate]~` | `generateCombinationInspirations`, `POST /api/combination/generate` |
| | `[human modify]` → loop | seed/additive dropdowns, block edit, *Regenerate* → `runCombination` new round |
| 3 Transformation | `[human select]`, `[human specify]` | `state.targetBlock`, `state.transformation.settings` |
| | `[tool match]` | `matchSeedTrope`, `POST /api/transformation/match` |
| | `[model_1 extract]` | `extractImplicitConstraints`, `POST /api/transformation/extract` |
| | `[model_1 expand]~` | `expandConstraintChanges`, `POST /api/transformation/expand` |
| | `[model_1 generate]~` | `generateTransformationInspirations`, `POST /api/transformation/generate` |
| | `[human modify]` → loop | seed dropdown, block edit, *Regenerate* → `runTransformation` new round |
| 4 Consistent Storyline | `[human select]` | `select()` sets `state.targetStoryBlock` |
| | `[human specify]` | storyline form → `state.storyline.settings` |
| | `[tool extract]` | `extractConsistencyFrame` (`server/consistencyFrame.js`), `POST /api/storyline/frame` |
| | `[model_1 generate]~` | `generateStorylineCandidates` (`server/storyline.js`) |
| | `[model_2 evaluate]~` | `evaluateConsistency` (`server/storyline.js`) |
| | `[tool execute]` → loop | `runConsistencyLoop` (`server/storyline.js`), streamed by `POST /api/storyline/run` |

All model calls go through `callModel()` in `server/llm.js` (Claude Code CLI, `claude -p --output-format json --json-schema`, `CLAUDECODE` unset).
