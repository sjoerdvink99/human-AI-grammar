# Responsive chart designer (System X)

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in [`design.json`](design.json). You make a desktop chart from a table, pick a target device and constraints, and the app searches over chart-transformation rules to suggest responsive versions. From there you can accept a suggestion, explore close alterations, branch them into extra artboards, make edits that spread across artboards, apply quick edits suited to the device, and hide suggestions to exclude their rules from later searches.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # walks through every process with the engine
npm run typecheck
npm run build
```

Every step in the design is a human interaction or a deterministic tool, so the app runs in the browser with no backend and no model calls.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[human specify]` data + chart_settings | `src/components/DataPanel.tsx` |
| 1 | `[tool_1 execute]` → source_design | `buildSourceDesign` in `src/engine/design.ts` |
| 1–7 | `[tool_5 translate]` design → view/previews | `ChartView` in `src/components/ChartView.tsx` (Vega-Lite) |
| 2 | `[human specify]` target_device + constraints | `src/components/TargetPanel.tsx` |
| 2 | `[tool_1 compose]` → working_design | `composeWorkingDesign` in `src/engine/design.ts` |
| 2 | `[tool_2 compose]` → exploration_search | `composeExplorationSearch` in `src/engine/search.ts` |
| 2, 3 | `[tool_3 execute]` → candidates (answer sets) | `solve` in `src/engine/solver.ts` |
| 2, 3 | `[tool_4 translate]` → rules | `atomsToRules` in `src/engine/rules.ts` |
| 2, 3, 7 | `[tool_4 execute]` → designs | `applyRules` in `src/engine/rules.ts` (chained in `src/engine/pipeline.ts`) |
| 2, 3 | `[tool_2 evaluate]` → scores | `evaluateDesign` in `src/engine/evaluate.ts` |
| 2, 3 | `[tool_2 select]` → diverse top-k | `selectDiverseTopK` in `src/engine/evaluate.ts` |
| 3 | `[human select]` exploration_focus | "Alterations" button, `exploreAlterations` in `src/App.tsx` |
| 3 | `[tool_2 compose]` → alteration_search | `composeAlterationSearch` in `src/engine/search.ts` |
| 4 | `[human select]` accepted_suggestion | "Accept" button, `accept` in `src/App.tsx` |
| 4 | `[tool_1 modify]` → working_design_2 | `acceptSuggestion` in `src/engine/design.ts` |
| 5 | `[human select]` chosen_alteration | "Branch" button, `branch` in `src/App.tsx` |
| 5 | `[tool_1 compose]` → branched_design | `composeBranch` in `src/engine/design.ts` |
| 6 | `[human specify]` edit_request + propagation_controls | `src/components/EditPanel.tsx` |
| 6 | `[tool_1 translate]` → edit_rule | `editRequestToRule` in `src/engine/edits.ts` |
| 6 | `[tool_4 execute]` → working_design_2 + branched_design_2 | `propagateEdit` in `src/engine/edits.ts` |
| 7 | `[tool_2 match]` → quick_edit_rules | `matchQuickEdits` in `src/engine/edits.ts` |
| 7 | `[human select]` + `[tool_4 execute]` → working_design_3 | quick-edit list in `EditPanel`, `applyQuickEdit` in `src/App.tsx` |
| 8 | `[human select]` hidden_suggestion | "Hide" button, `hide` in `src/App.tsx` |
| 8 | `[tool_2 extract]` → excluded_rules | `extractExcludedRules` in `src/engine/constraints.ts` |
| 8 | `[tool_2 modify]` → constraints_2 | `addExclusions` in `src/engine/constraints.ts` |

Representation types are in `src/types.ts`. See `PLAN.md` for the full mapping and `NOTES.md` for decisions the design left open.
