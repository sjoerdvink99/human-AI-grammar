# System X: responsive visualization authoring

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative tool for authoring a chart and turning it into responsive versions for other screens. It is built from `design.json`, a Human-AI grammar design with 8 processes.

The design has **no model steps**. Every transformation is either a human interaction or a deterministic tool, so the app makes no LLM calls. The recommender is rule-based, and it searches with a real Answer Set Programming solver (clingo, compiled to WebAssembly).

## Run

```bash
npm install
npm run dev      # API (solver) on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Checks:

```bash
npm run typecheck
npm test                      # vitest: pipeline with the real solver
node scripts/walkthrough.mjs  # headless walkthrough of all 8 processes against `npm start` (writes screenshots/)
```

## Actors

| Design actor | Code |
| --- | --- |
| tool_1: authoring and artboard management UI | `src/components/*`, `src/authoring/*`, `src/state/store.ts` |
| tool_2: rule-based recommender and evaluator | `src/recommender/{asp,evaluate,pipeline,quickEdits,hide}.ts` |
| tool_3: ASP solver | `server/index.ts` (`POST /api/solve`, clingo-wasm); client in `src/recommender/solver.ts` |
| tool_4: transformation grammar and compiler | `src/grammar/{compile,translate,format}.ts` |
| tool_5: spec and rendering library | `src/render/{toVegaLite.ts,ChartView.tsx}` (Vega-Lite + SVG annotation overlay) |

## Transformations → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Author | human specify | `ChartSettingsForm.tsx` (+ `DataPanel.tsx` for `data`) |
| | tool_1 execute | `settingsToDesign()` in `src/authoring/settings.ts`, called by `store.createSource` |
| | tool_5 translate | `toVegaLite()` + `<ChartView>` |
| 2 Explore | human specify | `NewArtboard` in `Canvas.tsx` (target device), constraints editor in `Recommendations.tsx`, "Suggest designs" button |
| | tool_1 compose | `composeWorkingDesign()` in `src/authoring/artboards.ts` |
| | tool_2 compose | `buildExplorationProgram()` in `src/recommender/asp.ts` |
| | tool_3 execute | `/api/solve` (enumerates all answer sets) |
| | tool_4 translate | `answerSetToRules()` in `src/grammar/translate.ts` |
| | tool_4 execute | `applyRules()` in `src/grammar/compile.ts` |
| | tool_2 evaluate | `scoreDesign()` in `src/recommender/evaluate.ts` |
| | tool_2 select | `selectTop()` in `evaluate.ts` |
| | tool_5 translate | `<ChartView>` inside `SuggestionCard` |
| 3 Alteration | human select | "See similar" → `store.seeSimilar`; "More similar" → `store.moreSimilar` |
| | tool_2 compose | `buildAlterationProgram()` (excludes the focus's transformations and alteration sets already shown) |
| | tool_3 / tool_4 / tool_2 / tool_5 | same pipeline: `runAlteration()` in `pipeline.ts` |
| 4 Apply | human select + tool_1 modify | "Apply" → `store.applySuggestion` (pushes the previous version into `artboard.versions`) |
| | tool_5 translate | the artboard's `<ChartView>` |
| 5 Branch | human select + tool_1 compose | "Branch" → `store.branchSuggestion` (new `branch` artboard) |
| 6 Edit + propagate | human specify | `EditPanel.tsx` controls, annotation dragging in `<ChartView>`, lock toggles (`propagation_controls`) |
| | tool_1 translate | `editRequestToRule()` in `src/authoring/edits.ts` |
| | tool_4 execute | `applyRule()` on the active artboard + every unlocked artboard (`store.manualEdit`) |
| | tool_5 translate | each affected artboard re-renders |
| 7 Quick edits | tool_2 match | `matchQuickEdits()` in `src/recommender/quickEdits.ts` (15 predefined patterns) |
| | human select | `QuickEdits.tsx`: Preview / Apply here / Apply to unlocked / Dismiss |
| | tool_4 execute | `store.acceptQuickEdit` |
| 8 Hide | human select | "Hide" on an exploration suggestion |
| | tool_2 extract | `extractUniqueRules()` in `src/recommender/hide.ts` |
| | tool_2 modify | `addExclusion()` → `constraints.excluded` (sent to the solver as `excluded/1` / `excluded_combo/2` facts); "Unhide" in `History.tsx` reverses it |

The **Under the hood** drawer shows each search's logic program, answer sets and translated rules (`exploration_search`, `exploration_candidates`, `exploration_rules`, and the alteration equivalents).

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
