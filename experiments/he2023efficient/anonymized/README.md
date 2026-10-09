# System X — visual labelling loop

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (one Human-AI grammar process, a loop). A classifier's predictions on a dataset are explored
through automatically recommended scatterplots; the human brushes regions, labels them, and the classifier retrains.

## Run

```bash
npm install
npm run dev          # server on :8787 (model steps) + Vite client on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`, with `CLAUDECODE` removed
from the environment). Optional env: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `CLAUDE_CWD`.
The provider boundary is `callModel()` in `src/server/llm.ts`.

Checks: `npm run typecheck`, `npm test`, and with the server running `npx tsx scripts/walkthrough.ts` (one full round through the API).

CSV upload: a header row; numeric columns become features; optional `id`, `label`, and `p_<class>` columns (initial predictions, r2).

## Design mapping

| # | Design step | Result | Code |
| --- | --- | --- | --- |
| – | start state r1 + r2 | dataset + predictions | `Dataset`, `Predictions` in `src/shared/types.ts`; `DatasetPanel.tsx`; sample in `src/shared/sample.ts` |
| 1 | `[human specify]` | r3 view request (record) | `src/client/components/SpecForm.tsx` |
| 2 | `[tool_1 translate]` | r4* candidate scatterplots | `translateSpecToViews` / `describeView` in `src/shared/tools.ts`; `Scatterplot.tsx`, `ViewGallery.tsx` |
| 3 | `[model_2 train]` | r5 view-model weights | `trainViewModel` in `src/server/models.ts` (`POST /api/view-model/train`); `WeightBars` |
| 4 | `[model_2 evaluate]` | r6* view scores | `evaluateViews` in `src/server/models.ts` (`POST /api/view-model/evaluate`) |
| 5 | `[tool_2 select]` | r7* top views | `selectTopViews` in `src/shared/tools.ts` |
| 6 | `[human select]` | r8* regions, r9* point picks | drag / click in `Scatterplot.tsx` (interactive top views in `App.tsx`) |
| 7 | `[tool_2 extract]` | r10* selected points | `extractSelectedPoints` in `src/shared/tools.ts` (live) |
| 8 | `[tool_2 evaluate]` | r11 selection statistics | `evaluateSelection` in `src/shared/tools.ts`; `SelectionPanel.tsx` |
| 9 | `[human specify]` | r12 class label | class chips in `SelectionPanel.tsx` |
| 10 | `[model_1 train]` → back to r1 + r2 + r3 | labels applied to r1, new r2 | `applyLabel` + `trainClassifier` in `src/server/models.ts` (`POST /api/classifier/train`); `commitLabel` in `App.tsx` |

Steps 2–5 run automatically after "Generate views"; "Re-score views" reruns steps 3–5. Steps 7–8 recompute on every
selection change. Step 10 closes the round, records it in the round history (which also becomes model_2's training
signal), and returns to the view request with r3 kept.
