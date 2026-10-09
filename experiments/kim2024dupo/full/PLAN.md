# PLAN — System X (responsive visualization authoring)

Design: `design.json` (8 processes, no references, no images).

**Note:** every transformation in the design is a `human` or `tool_n` step. None is a `model` step, so
the application makes no LLM calls. The Claude CLI provider would only matter for model steps, and the
design has none. Everything below is deterministic code plus a real ASP solver (clingo compiled to WASM).

## Stack (empty repo → proposed and taken as default)

- Vite + React 18 + TypeScript frontend, zustand for state
- Small Express server (`server/index.ts`, run with `tsx`) that hosts the ASP solver (`tool_3`, clingo-wasm)
  at `POST /api/solve`. Vite proxies `/api` in dev, and Express serves `dist/` in production.
- Vega-Lite + vega-embed as the visualization spec/rendering library (`tool_5`)
- d3-dsv for CSV parsing

## Actors → modules

| Actor | Meaning | Module |
| --- | --- | --- |
| tool_1 | authoring + artboard management UI | `src/authoring/*`, `src/state/store.ts` |
| tool_2 | rule-based recommender / evaluator | `src/recommender/*` |
| tool_3 | ASP solver | `server/index.ts` (`/api/solve`), client `src/recommender/solver.ts` |
| tool_4 | responsive transformation grammar + compiler | `src/grammar/*` |
| tool_5 | spec + rendering library | `src/render/*` (Design → Vega-Lite → SVG) |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| data | `Dataset` {name, columns, rows} | the table being visualized | `src/types.ts`, `src/data/samples.ts` |
| chart_settings | `ChartSettings` record | chart type, x/y/color fields, aggregate, title, annotations | `src/types.ts` |
| source_design | `Design` | spec on the source (desktop) artboard | store `artboards[source]` |
| source_view / responsive_view / branched_view / artboard_views / *_previews | rendered SVG | `ChartView` component | `src/render/ChartView.tsx` |
| target_device | `Device` {name, kind, width, height} | screen of an artboard | `src/data/devices.ts` |
| constraints | `Constraints` {toggles, excluded[]} | which transformations are allowed | `src/types.ts`, store |
| working_design | `Design` of the active artboard; earlier versions kept in `artboard.versions` | store |
| exploration_search / alteration_search | ASP program text | `src/recommender/asp.ts` |
| exploration_candidates / alteration_candidates | answer sets (atom lists) | `solver.ts` |
| exploration_rules / alteration_rules / edit_rule / quick_edit_rules / excluded_rules | `Rule[]` (transformation grammar) | `src/grammar/rules.ts` |
| candidate_designs / alteration_candidate_designs | `Design[]` | `pipeline.ts` |
| candidate_scores / alteration_scores | `Score` {preservation, density, total} | `evaluate.ts` |
| exploration_designs / alteration_designs | top-ranked `Suggestion[]` | store |
| exploration_focus / accepted_suggestion / chosen_alteration / hidden_suggestion | a `Suggestion` reference | store/UI |
| branched_design | `Design` on a new branch artboard | store |
| edit_request | `EditRequest` {target, property, value} | `src/authoring/EditPanel.tsx` |
| propagation_controls | per-artboard lock + "propagate" toggle | store |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| 1 | human specify | `ChartSettingsForm` |
| 1 | tool_1 execute | `settingsToDesign()` `src/authoring/settings.ts` |
| 1 | tool_5 translate | `toVegaLite()` + `ChartView` |
| 2 | human specify | `NewArtboardDialog` (device + constraints), "Suggest" button |
| 2 | tool_1 compose | `composeWorkingDesign()` `src/authoring/artboards.ts` |
| 2 | tool_2 compose | `buildExplorationProgram()` `asp.ts` |
| 2 | tool_3 execute | `solve()` → `/api/solve` |
| 2 | tool_4 translate | `atomsToRules()` `src/grammar/translate.ts` |
| 2 | tool_4 execute | `applyRules()` `src/grammar/compile.ts` |
| 2 | tool_2 evaluate | `scoreDesign()` `evaluate.ts` |
| 2 | tool_2 select | `selectTop()` `evaluate.ts` |
| 2 | tool_5 translate | `ChartView` in `SuggestionCard` |
| 3 | human select | "See similar" button |
| 3 | tool_2 compose | `buildAlterationProgram()` (excludes redundant + already-shown) |
| 3–… | tool_3/4/2/5 | same as above, `runAlteration()` `pipeline.ts`; "More similar" repeats |
| 4 | human select + tool_1 modify | "Apply" → `store.applySuggestion()` (pushes previous version) |
| 5 | human select + tool_1 compose | "Branch" → `store.branchSuggestion()` |
| 6 | human specify | `EditPanel` controls + annotation dragging; lock toggles |
| 6 | tool_1 translate | `editRequestToRule()` `src/authoring/edits.ts` |
| 6 | tool_4 execute | `applyRules()` on active + unlocked artboards |
| 7 | tool_2 match | `matchQuickEdits()` `src/recommender/quickEdits.ts` |
| 7 | human select + tool_4 execute | `QuickEditsPanel` accept → active / all unlocked; dismiss |
| 8 | human select | "Hide" on exploration suggestion |
| 8 | tool_2 extract | `extractUniqueRules()` `src/recommender/hide.ts` |
| 8 | tool_2 modify | `store.hideSuggestion()` → constraints_2; "Unhide" in history reverses |

## Open choices (defaults taken)

- Persistence: in-memory + localStorage snapshot of artboards/constraints.
- Layout: left sidebar (data/settings/edit), center artboard canvas, right sidebar (recommendations, quick edits, history), collapsible "under the hood" drawer showing ASP programs, answer sets and rules.
- Top-k: 6 exploration suggestions, 4 alteration suggestions per round.
