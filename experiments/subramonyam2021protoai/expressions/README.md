# System X — prototyping AI-powered interfaces with real model output

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`. A designer loads persona data,
states the outputs they want, runs a model from a catalog on the personas, composes a data-bound UI
prototype, then previews it for every persona, reviews automatically assigned error tags, writes a
diagnosis and a condition (design rule) that is executed on the model data, adjusts the design, and repeats.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on :8787
```

Requires the Claude Code CLI (`claude`) on PATH. Every model call goes through `callModel()` in
`server/provider.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the
environment. Set `CLAUDE_MODEL` (e.g. `haiku`) to pick a model. Swap the provider by replacing that one function.

`npm test` runs unit tests for the tool steps and output validation; `npm run typecheck` runs tsc.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 4 | `[human specify]` persona_data → desired_outputs | `src/views/DataView.tsx` (desired outputs table) |
| 1 | `[human select]` model_catalog → model_choice | `src/views/ModelView.tsx` (catalog cards); catalog in `server/catalog.ts` |
| 1 | `[human specify]` → input_mapping | `src/views/ModelView.tsx` (slot → column selects) |
| 1 | `[model evaluate]` → model_data_1 | `ModelView.run()` → `POST /api/evaluate` → `runModel()` in `server/evaluate.ts` → `callModel()` |
| 2 | `[human select]` model_data → instance | `src/views/DesignView.tsx` (click a row) |
| 2 | `[human compose]` → prototype | `src/views/PrototypeEditor.tsx`, `src/prototype.tsx` |
| 3 | `[tool translate]` → previews* | `PrototypeView` rendered per row in `src/views/TestView.tsx` |
| 3 | `[tool assign]` → error_tags | `assignErrorTags()` in `src/tools.ts` |
| 3 | `[human evaluate]` → diagnosis | diagnosis textarea + “+ note” on previews, `TestView.tsx` |
| 3 | `[human specify]` → condition | IF/THEN condition form, `TestView.tsx` |
| 3 | `[tool execute]` → model_data_2 | `executeCondition()` in `src/tools.ts` |
| 3 | `[human modify]` → loop to model_data_1 + prototype_1 | “Modify the design” editor + “Finish round & start next round”; rounds kept in “Earlier rounds” |

State for each representation is held in `src/App.tsx` under the identifier's name and persisted to
localStorage (`systemx:<id>`). Types are in `src/types.ts`.
