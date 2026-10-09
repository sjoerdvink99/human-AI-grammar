# System X — document synthesis workspace

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 8 processes). Load a collection of multimodal
documents (text + images). The model summarises each one and a tool places them on an overview map.
You build a schema of dimensions and categories, with optional model suggestions. The model then codes every
document against the schema and quotes evidence. The results appear as charts that you can edit
from either side (schema ↔ charts). You can brush documents on the map to get a written report with a figure.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT to change)
npm test             # deterministic tool tests
npm run check        # syntax check of all sources
```

Requires the `claude` CLI on PATH (logged in). Every model step calls
`callModel()` in `server/model.js`, which spawns `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Swap that one function to change provider.
Optional env: `SYSTEMX_MODEL`, `SYSTEMX_CONCURRENCY` (default 3), `SYSTEMX_MODEL_TIMEOUT_MS`, `SYSTEMX_DATA`.

Quick start: **Load samples → Extract & map → add a dimension with categories (or Propose candidates) → Code → click chips to correct → brush the map → Write report.**

## Design → code map

| Process | Step | Code |
|---|---|---|
| P1 | `[model extract]~` r1 → r2 | `extractDocument` (server/ops.js), prompt `extractPrompt` (server/prompts.js); images are read via the CLI's Read tool |
| P1 | `[tool compose]` → r3 | `composeOverviewMap` (server/tools.js), rendered by `renderMap` (public/app.js) |
| P2 | `[human specify]` → r4 | schema outline editor `renderSchema` (public/app.js) → `POST /api/schema/edit` → `applySchemaEdit` |
| P3 | `[model extract]~` → r5 | `proposeCandidates` / `candidatesPrompt`, `POST /api/p3/candidates` |
| P3 | `[human specify]` → r6 | criteria form `#criteria-form` |
| P3 | `[model select]` → r7 | `shortlistCandidates` / `shortlistPrompt` (criteria also enforced in code) |
| P3 | `[human select]` → r8 | "Add" button on a shortlist item |
| P3 | `[tool modify]` → r4 (loop) | `POST /api/p3/accept` → `applySchemaEdit({op:'add'})`; candidates are cleared so the loop restarts from r1 + r4 |
| P4 | `[human specify]` → r9 | coding form `#code-form` |
| P4 | `[tool translate]` → r10 | `buildCodingTasks` |
| P4 | `[model match]` → r11 + r12 | `matchTasks` / `matchPrompt`; evidence checked by `validateEvidence` |
| P4 | `[model translate]~` → r13_1 | `explainAssignments` / `explainPrompt` |
| P4 | `[tool compose]` → r14_1 | `composeCharts`, rendered by `renderCharts` |
| P5 | `[human modify]` r11 → r11_2 | assignment detail panel (`renderDetail`), pending edits, "Apply edits" |
| P5 | `[model translate]~` → r13_2 | `explainAssignments` on modified assignments only (`POST /api/p5/assignments`) |
| P5 | `[tool modify]` → r14_2 | `composeCharts` |
| P6 | `[human modify]` r4 → r4_2 | schema rename / delete / move / merge in the outline |
| P6 | `[tool modify]` → r14_3 | `commitEdit` → `composeCharts` |
| P7 | `[human modify]` r14 → r14_4 | chart: double-click to rename a bar or title, drag a bar onto a bar to merge, ▲▼ to reorder |
| P7 | `[tool modify]` → r4_3 | `chartEditToSchemaEdit` + `applySchemaEdit` (`POST /api/charts/edit`) |
| P8 | `[human select]` → r15 | click / shift-click / drag a box on the overview map |
| P8 | `[model translate]~` → r13_3 | `describeSelection` / `selectionPrompt` |
| P8 | `[tool compose]` → r16 + r17 | `composeReport` + `composeFigure`; report dialog with .md / .svg download |

State fields in `server/store.js` are named after the identifiers (documents = r1, extracts = r2, …).
