# PLAN — System X

The design has no goal, no description, no representation descriptions, no references, and no images.
Every identifier's content is therefore inferred from its role, its medium, and the shape of the processes.
The interpretation adopted (default taken without waiting, as instructed):

> **System X is a dataset evaluation and dashboard tool.** A user loads a table (r2), picks an
> evaluator template (r1*/r3), configures criteria (r4), and a model scores every row (r5).
> The user then picks fields (r6) and composes a dashboard layout (r7); a tool renders the
> charts (r8*) and labels them with computed findings (r9). The user writes observations
> (r10), specifies data operations (r11), a tool executes them (r5_2), and the user edits
> and commits the result, which loops back to the dashboard.

## Representations

| id | grammar type | inferred contents | file |
| --- | --- | --- | --- |
| r1 | artifact record * | evaluator templates: `{id, name, category, description, outputType, labels, scaleMin, scaleMax, criteria}` shown as a gallery of cards | `shared/types.ts`, `server/templates.ts` |
| r2 | artifact tabular | the source dataset (CSV upload or built-in sample) — `{columns, rows}` | `shared/types.ts`, `client/src/state.ts` |
| r3 | selection categorical | id of the chosen evaluator template | `client/src/state.ts` |
| r4 | instruction record | evaluation spec: `{templateId, targetColumns[], criteria, outputType: score\|label, labels[], scaleMin, scaleMax, outputColumn, includeRationale}` | `shared/types.ts`, `client/src/components/EvaluationSpecForm.tsx` |
| r5 | artifact tabular | evaluated table = r2 + `<outputColumn>` (+ `<outputColumn>_rationale`); versioned (r5_1, r5_2, …) | `client/src/state.ts` |
| r6 | selection record | chart field selection: `{x, y, color, mark, aggregate}` picked by clicking column headers of r5 | `client/src/components/FieldPicker.tsx` |
| r7 | artifact spatial | dashboard layout: panels `{id, title, field selection (r6), col, row, w, h}` on a 4-column grid | `client/src/components/LayoutCanvas.tsx` |
| r8 | artifact visual * | rendered charts, one per panel (Vega-Lite) | `client/src/tools/translate.ts`, `client/src/components/ChartGallery.tsx` |
| r9 | label tabular | per-chart findings table `{panelId, label, value}` (max group, min group, mean, n, missing) | `client/src/tools/assign.ts` |
| r10 | evaluation language | the human's written observations on the dashboard | `client/src/components/ReviewPanel.tsx` |
| r11 | instruction record | data operation: `{op: filter\|sort\|derive\|drop, column, operator, value, expression, newColumn}` | `client/src/components/OperationForm.tsx` |
| r12 | artifact tabular | data dictionary for r2: `{column, type, description}` rows | `client/src/components/DataDictionary.tsx` |

## Transformations (process order)

| process | step | actor/op | implementation | file |
| --- | --- | --- | --- | --- |
| 4 | r2 → r2+r12 | human specify | Data tab: load CSV/sample, fill the data dictionary table | `DataView.tsx`, `DataDictionary.tsx` |
| 1 | r1*+r2 → r3+r2 | human select | click a template card in the gallery | `TemplateGallery.tsx` |
| 1 | → +r4 | human specify | evaluation spec form (prefilled from template) | `EvaluationSpecForm.tsx` |
| 1 | → r5 | model evaluate | `POST /api/evaluate` → `evaluateRows()` → `callModel()` (claude -p), batched, validated | `server/evaluate.ts`, `server/model.ts` |
| 2 | r5 → r5+r6 | human select | click column headers of r5 to assign x / y / color | `FieldPicker.tsx` |
| 2 | → r5+r7 | human compose | "Add to layout", drag/resize panels on grid canvas | `LayoutCanvas.tsx` |
| 3 | → +r8* | tool translate | `translatePanel()` → Vega-Lite spec, rendered with vega-embed | `tools/translate.ts` |
| 3 | → +r9 | tool assign | `assignLabels()` computes findings per chart | `tools/assign.ts` |
| 3 | → r10 | human evaluate | notes text area next to charts | `ReviewPanel.tsx` |
| 3 | → r11 | human specify | operation form | `OperationForm.tsx` |
| 3 | → r5_2 | tool execute | `executeOperation()` produces preview table | `tools/execute.ts` |
| 3 | → r5_1+r7_1 (loop) | human modify | editable preview; "Commit & re-render" makes it the current table, version history kept with revert | `OperationPreview.tsx`, `state.ts` |

## Images
None in the design.

## Open choices (recommended default taken)

| choice | default |
| --- | --- |
| stack | Vite + React + TypeScript client, Express (tsx) server, one `npm run dev` |
| model provider | local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed) behind `callModel()` in `server/model.ts` |
| persistence | in-browser state persisted to localStorage; no database |
| charts | Vega-Lite via vega-embed |
| layout | tabs per process stage: Data → Evaluate → Dashboard |
| batching | 15 rows per model call, sequential batches, progress streamed via polling a job id |
