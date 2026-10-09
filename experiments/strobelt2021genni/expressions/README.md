# System X — controllable data-to-text with state constraints

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 7 processes). See `PLAN.md` for the interpretation and `NOTES.md` for every open decision.

## Run

Requires Node 20+ and a logged-in `claude` CLI (model steps call `claude -p --output-format json`).

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
npm test             # tool-step unit tests
```

`CLAUDE_MODEL` selects the model alias (default `sonnet`). The provider is swapped in `callModel()` in `server/model.ts`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[human select]` dataset row → input | `src/App.tsx` dataset table `selectInput` |
| 1 | `[model_1 generate]~` → generated_text + generated_states | `server/model.ts` `model1Generate`, `POST /api/generate` |
| 2 | `[human specify]` manual_text | `src/App.tsx` card "2 · Example template" textarea |
| 2 | `[model_2 assign]` → inferred_states | `server/model.ts` `model2Assign`, `POST /api/assign` |
| 2 | `[human select]` selected_example | radio list in card 2 |
| 2 | `[tool compose]` → constraint_graph_1 | `shared/graph.ts` `composeGraph` (`composeFromExample`) |
| 3 | `[tool extract]` → beam_tree | `shared/graph.ts` `buildBeamTree`, view `src/views/BeamTree.tsx` |
| 3 | `[human select]` beam_path | click node in beam tree |
| 3 | `[model_1 generate]~` → alternatives | `model1Generate` with `prefix` |
| 3 | `[human select]` selected_alternative | radio list in card 3 |
| 3 | `[tool compose]` → constraint_graph_2 | `composeGraph` (`composeAlternative`) |
| 4 | `[human modify]` → constraint_graph_3 | `src/views/GraphView.tsx` editor; versions list with revert |
| 5 | `[tool select]` forecast_inputs | `shared/graph.ts` `sampleRows`, `POST /api/forecast` |
| 5 | `[model_1 generate]~` forecast texts/states | `model1Generate` with `graph` (validated + one retry) |
| 5 | `[human modify]` loop | edit graph, "Re-forecast with current graph"; rounds kept |
| 6 | `[human specify]` field_ranges | "6 · Field ranges" tab |
| 6 | `[tool execute]` range_inputs | `shared/graph.ts` `expandRanges`, `POST /api/ranges` |
| 6 | `[model_1 generate]~` range texts/states | `model1Generate` with `graph` |
| 7 | `[tool translate]` controlled_code | `shared/codegen.ts` `graphToPython`, "7 · Export code" tab |
