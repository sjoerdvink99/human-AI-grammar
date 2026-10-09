# System X — learned chart-quality checker

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). It trains a linear chart-quality model from a
labelled corpus, then assesses a Vega-Lite chart with model-selected checks, deterministic execution
metrics and a composite score, renders an annotated report, and lets you label the report and fix the
chart in a loop.

## Run

```bash
npm install
npm run seed      # (re)generates data/corpus.json, labels.json, examples.json, datasets/ — already committed
npm run dev       # API on :3001, UI on http://localhost:5173
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from
the environment). Set `CLAUDE_MODEL` to pick a model. The provider lives in one function,
`callModel()` in `server/model/provider.ts`; swap its body to use another provider.

Other scripts: `npm run typecheck`, `npm test` (deterministic tools), `npm run build && npm start`
(production build served from :3001), `node scripts/e2e-walkthrough.mjs <outDir>` (browser walk-through
of processes 2→4→3 against `npm run dev`; makes real model calls).

## Design → code

Identifiers keep the design's names in comments (`r1` … `r19`). Types are in `shared/types.ts`; the fixed
check catalog (the categorical set behind r11 and r18) is in `shared/checks.ts`.

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool_1 extract]` r1 → r3 | `extractFeatureTable()` — `server/tools/extract.ts`; `POST /api/p1/extract` |
| 1 | `[model train]` r3 + r2 → r4 | `trainWeights()` — `server/model/ops.ts`; `POST /api/p1/train` |
| 2 | `[tool_1 extract]` r5 + r6 + r7 → r9 + r10 | `extractFeatures()` — `server/tools/extract.ts`; `POST /api/p2/extract` |
| 2 | `[model select]` → r11* | `selectChecks()` — `server/model/ops.ts`; `POST /api/p2/select` |
| 2 | `[model evaluate]` → r12 | `evaluateChecks()` — `server/model/ops.ts`; `POST /api/p2/evaluate` |
| 2, 4 | `[tool_2 execute]` r5 → r13 | `executeSpec()` — `server/tools/execute.ts`; `POST /api/execute` |
| 2, 4 | `[tool_3 compose]` r12 + r13 → r14 | `composeScores()` — `server/tools/compose.ts`; `POST /api/compose` |
| 2, 4 | `[tool_3 assign]` r14 → r15 | `assignVerdicts()` — `server/tools/compose.ts`; `POST /api/assign` |
| 2, 4 | `[tool_4 translate]` r5 + r14 + r15 → r16 | `renderReport()` — `server/tools/translate.ts`; `POST /api/translate` |
| 3 | `[human assign]` r16 → r17 | `LabelForm` — `client/AssessView.tsx`; `POST /api/labels` |
| 4 | `[human select]` r16 → r18 | click on a check row in `ReportView` — `client/widgets.tsx` |
| 4 | `[human specify]` → r19 | `FixForm` — `client/AssessView.tsx` |
| 4 | `[tool_2 modify]` r5_1 + r19 → r5_2 | `applyFix()` — `server/tools/modify.ts`; `POST /api/modify` |
| 4 | loop back to r16 | `applyFixLoop()` — `client/AssessView.tsx` (every round kept in the version bar) |

Process orchestration is client-side (`runAssessment()` and `applyFixLoop()` in `client/AssessView.tsx`)
so each step shows its own status in the stepper.

See `PLAN.md` for the plan and `NOTES.md` for every decision the design left open.
