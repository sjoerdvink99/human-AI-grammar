# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web application implementing the Human-AI grammar design in [`design.json`](design.json):
load a table, have a model evaluate every row against criteria you specify, compose a dashboard
of charts from the evaluated table, review it, and iterate with data operations whose results you
edit and commit as new table versions.

## Run

```bash
npm install
npm run dev        # server on :8787 (API), Vite client on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
npm test           # unit tests (tools, layout, model-output validation)
npm run typecheck
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json`,
spawned with `CLAUDECODE` removed). The provider is isolated in `callModel()` in
[`server/model.ts`](server/model.ts); set `SYSTEMX_MODEL` to pass `--model`, or `CLAUDE_BIN` to
point at a different binary.

## Design → code map

Representations (identifiers without version):

| id | type | code |
| --- | --- | --- |
| r1* | artifact record (collection) — evaluator templates | `EvaluatorTemplate` in `shared/types.ts`; `TEMPLATES` in `server/templates.ts`; `TemplateGallery` |
| r2 | artifact tabular — dataset | `AppState.dataset` in `client/src/state.ts` |
| r3 | selection categorical — chosen template | `AppState.selection` |
| r4 | instruction record — evaluation spec | `EvaluationSpec`; `AppState.spec`; `EvaluationSpecForm` |
| r5 | artifact tabular — evaluated table, versioned (r5_1, r5_2, …) | `AppState.evaluated[]`, `currentVersion` |
| r6 | selection record — chart field selection | `FieldSelection`; `AppState.fieldSelection`; `FieldPicker` |
| r7 | artifact spatial — dashboard layout | `Layout` / `Panel`; `AppState.layout`; `LayoutCanvas` |
| r8* | artifact visual (collection) — charts | `translateLayout()` output rendered by `VegaChart` |
| r9 | label tabular — chart findings | `ChartLabel[]` from `assignLabels()`; chips under each chart |
| r10 | evaluation language — observations | `AppState.notes`; `ReviewPanel` |
| r11 | instruction record — data operation | `DataOperation`; `AppState.operation`; `OperationForm` |
| r12 | artifact tabular — data dictionary | `DictionaryEntry[]`; `AppState.dictionary`; `DataDictionary` |

Transformations:

| process | step | implementation |
| --- | --- | --- |
| 4 | `[human specify]` r2 → r2 + r12 | `client/src/components/DataView.tsx`, `DataDictionary.tsx` (Data tab) |
| 1 | `[human select]` r1* + r2 → r3 | `TemplateGallery` in `client/src/components/EvaluateView.tsx` |
| 1 | `[human specify]` → r4 | `EvaluationSpecForm` in `EvaluateView.tsx` |
| 1 | `[model evaluate]` r3 + r2 + r4 → r5 | `POST /api/evaluate` (`server/index.ts`) → `evaluateRows()` / `buildPrompt()` / `normalizeValue()` in `server/evaluate.ts` → `callModel()` in `server/model.ts` |
| 2 | `[human select]` r5 → r6 | `FieldPicker.tsx` + clickable headers of the r5 table in `DashboardView.tsx` |
| 2 | `[human compose]` → r7 | `compose()` in `DashboardView.tsx`; drag/resize in `LayoutCanvas.tsx`, `layoutUtils.ts` |
| 3 | `[tool translate]` r5 + r7 → r8* | `translatePanel()` / `translateLayout()` in `client/src/tools/translate.ts` |
| 3 | `[tool assign]` → r9 | `assignLabels()` in `client/src/tools/assign.ts` |
| 3 | `[human evaluate]` → r10 | `ReviewPanel.tsx` |
| 3 | `[human specify]` → r11 | `OperationForm.tsx` |
| 3 | `[tool execute]` r5_1 + r11 → r5_2 | `executeOperation()` in `client/src/tools/execute.ts` |
| 3 | `[human modify]` → back to r5 + r7 (loop) | `OperationPreview.tsx` (edit cells / remove rows, "Commit & re-render") → `commitPreview` in `state.ts`; earlier versions kept, revert in the Versions list |

See [PLAN.md](PLAN.md) for the plan and [NOTES.md](NOTES.md) for every decision the design left open.
