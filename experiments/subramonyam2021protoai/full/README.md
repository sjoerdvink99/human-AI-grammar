# System X — model-informed prototyping of AI-powered interfaces

![Screenshot of the rebuilt app](screenshot.webp)

A web-based prototyping environment, built from `design.json`. Designers run a machine-learning model on example data,
build a wireframe around one example and its model outputs, preview that wireframe for every example, see false
positives and false negatives, and repair the interface with calculated conditions, conditional guidance, and a
manual fallback. When no model exists yet, they can write the outputs they want as a specification.

## Run

```bash
npm start            # http://localhost:5173  (PORT to change)
npm test             # unit tests (node:test)
npm run check        # syntax check of all modules
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. There are no npm dependencies.
The model step runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
`HAI_MODEL` picks the Claude model (default `haiku`) and `HAI_TIMEOUT_MS` sets the per-call timeout.
To use a different provider, replace `callModel()` in `lib/llm.js`.

## Where each design step lives

| Process | Step | Code |
| --- | --- | --- |
| 1 Configure and simulate model | `model_catalog` | `MODEL_CATALOG` in `lib/models.js`, `GET /api/models` |
| | `[human select]` → `model_choice` | model cards, `viewData()` / `bindData()` in `public/app.js` |
| | `[human specify]` → `input_mapping` | column dropdowns and ground truth in `viewData()`. `autoMap()` suggests values. |
| | `[model evaluate]` → `model_data` | `runModelStep()` (app.js) → `POST /api/run-model` → `runModel()` (lib/models.js) → `callModel()` (lib/llm.js). The result is merged by `mergeModelOutputs()` (core.js). |
| 2 Design interface by instance | `[human select]` → `instance` | context filter and row list in `viewDesign()` |
| | `[human compose]` → `prototype` | palette, drag/resize canvas, and properties panel in `viewDesign()` / `bindCanvasDrag()`. `quickStart()` adds starter controls. |
| 3 Preview, analyze, and repair | `[tool translate]` → `previews` | `renderPrototypeHTML()` in `public/core.js`, drawn as a gallery in `viewPreview()` |
| | `[tool assign]` → `error_tags` | `assignErrorTags()` in core.js |
| | `[human evaluate]` → `diagnosis` | inspect panel and diagnosis textarea in `viewPreview()` |
| | `[human specify]` → `condition` | condition builder in `viewPreview()` (`state.conditionDraft`) |
| | `[tool execute]` → `model_data_2` | `applyCondition()` in core.js, run by the "Calculate column" button |
| | `[human modify]` → loop | the "Revise interface →" button saves the prototype version and the round, then opens Design. There, "Visible when" binds controls to condition columns. |
| 4 Specify desired model behavior | `[human specify]` → `desired_outputs` | `viewDesired()` / `bindDesired()`, exported as CSV |

`PLAN.md` holds the representation table. `NOTES.md` lists the decisions the design left open.
Screenshots from a scripted walkthrough are in `docs/screenshots/`.
