# System X — collaborative control of data-to-text generation

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`: users inspect what a generator writes for
records of a table, build a **constraint graph** over control states from preferred examples, edit it as a
node-link graph or a regular expression, forecast its effect on sampled or constructed inputs, and export a
controlled generator.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # vitest (constraint algebra, tools, panel rendering)
npm run build      # typecheck + production bundle
npm start          # build, then serve UI + API on :8787
```

Environment: `MODEL_1` (generator, default `sonnet`), `MODEL_2` (state inference, default `haiku`), `PORT`.

All model calls go through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
Replace that one function to use another provider.

## Layout

- left: `dataset` table (click a row to select it), control-state legend
- centre: tabs for processes 1–3 (inspect & examples), 5 (forecast), 6 (range forecast), 7 (export)
- right: the constraint graph editor (process 4), always visible, with versions

## Design → code

| process | step | code |
| --- | --- | --- |
| 1 Inspect free generation | `[human select]` input | `src/components/DatasetTable.tsx` (row click) → `App.selectRecord` |
| | `[model_1 generate]~` text + states | `server/models.ts#model1Generate` (graph = null), prompt `shared/prompts.ts#generatePrompt` |
| 2 Constraints from manual output | `[human specify]` manual_text | textarea in `src/components/ExamplePanel.tsx` |
| | `[model_2 assign]` inferred_states | `server/models.ts#model2Assign`, prompt `assignPrompt` |
| | `[human select]` selected_example | "Add as example" in `ExamplePanel.tsx` |
| | `[tool compose]` constraint_graph | `shared/constraints.ts#mergeSequence` via `App.addExample` |
| 3 Alternative model outputs | `[tool extract]` beam_tree | `shared/tools.ts#extractBeamTree`, shown by `src/components/BeamTree.tsx` |
| | `[human select]` beam_path | click a branch in `BeamTree.tsx` → `ExamplePanel.pickBranch` |
| | `[model_1 generate]~` alternative | `model1Generate(input, null, beamPath)` |
| | `[human select]` selected_alternative | "Add alternative as example" in `ExamplePanel.tsx` |
| | `[tool compose]` constraint_graph_2 | `mergeSequence` via `App.addExample` |
| 4 Edit constraint graph | `[human modify]` | `src/components/GraphEditor.tsx` (node-link editor; regex editor via `regexToGraph` / `graphToRegex`) |
| 5 Global forecast & refinement | `[tool select]` forecast_inputs | `shared/tools.ts#sampleRows` in `ForecastPanel.run` |
| | `[model_1 generate]~` forecasts | `server/models.ts#model1GenerateBatch` |
| | `[human modify]` → loop | edit graph in `GraphEditor`, "Forecast again"; rounds kept in `ForecastPanel` |
| 6 Range-based forecast | `[human specify]` field_ranges | checkboxes in `src/components/RangePanel.tsx` |
| | `[tool execute]` range_inputs | `shared/tools.ts#buildRangeInputs` |
| | `[model_1 generate]~` | `model1GenerateBatch` |
| 7 Export | `[tool translate]` controlled_code | `shared/tools.ts#exportCode`, `src/components/ExportPanel.tsx` |

Constraints are enforced in code, not only in the prompt: every model_1 output's state sequence is checked
with `accepts()`; violators are retried once with feedback and, if still invalid, shown flagged as
violating the constraints. The exported Python module applies the same check.

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
