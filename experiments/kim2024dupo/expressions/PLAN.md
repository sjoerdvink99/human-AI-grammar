# Plan — System X

The design has 8 processes and **no model steps**: every transformation is either a human UI action or a deterministic tool (`tool_1` … `tool_5`). The design has no goal, descriptions, representation descriptions, references or images, so the meaning of each identifier is inferred from its name and its place in the processes.

**Interpretation.** A person makes a chart from tabular data (the *source design*, sized for desktop). They pick a target device and constraints. The system then searches for ways to adapt the chart to that device: it writes a formal search program, a solver enumerates candidate combinations of operations, these become transformation rules, the rules are applied, the results are scored, and a diverse top-k is shown as previews. The person can accept a suggestion into the working design (P4), explore alterations of one suggestion (P3), keep an alteration as a branched artboard (P5), make edits that spread across artboards (P6), apply quick edits matched to the device (P7), and hide suggestions they don't want, which adds the suggestion's rules to the constraints (P8).

## Stack (repository was empty)
- Vite + React + TypeScript, frontend only. Nothing in the design calls a model, so there is no backend. The model-provider function the experiment brief describes is never used (see NOTES.md).
- Vega-Lite + vega-embed for `tool_5 translate` (design record → visual).
- A small solver written in TypeScript for `tool_3 execute` (subset enumeration with choice groups and integrity constraints). It stands in for an ASP solver.
- No persistence beyond memory. The working design keeps an in-memory version history.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| data | `Row[]` + `fields` | table loaded from CSV upload or a bundled sample | `src/types.ts`, `src/data/samples.ts` |
| chart_settings | `ChartSettings` | mark, x, y, color, aggregate, title, width, height | `src/types.ts` |
| source_design | `Design` | Vega-Lite spec sized for desktop, device, applied rules | `src/types.ts` |
| source_view / responsive_view / branched_view / artboard_views / *_previews | rendered `<ChartView>` | Vega-Lite rendering in a device frame | `src/components/ChartView.tsx` |
| target_device | `TargetDevice` | name, width, height | `src/types.ts` |
| constraints | `Constraints` | maxChanges, k, allowed operation families, excludedRules | `src/types.ts` |
| working_design | `Design` (versioned) | target-sized design that the person edits | `src/App.tsx` state `workingVersions` |
| exploration_search / alteration_search | `SearchProgram` + text | choice groups, conflicts, exclusions, cardinality (ASP-like text) | `src/engine/search.ts` |
| exploration_candidates / alteration_candidates | `Atom[][]` | answer sets | `src/engine/solver.ts` |
| exploration_rules / alteration_rules / edit_rule / quick_edit_rules | `Rule[]` + text | declarative transformation rules `target.action {options}` | `src/engine/rules.ts` |
| candidate_designs / alteration_candidate_designs | `Design[]` | rule results | `src/engine/rules.ts` |
| candidate_scores / alteration_scores | `Score[]` | numeric score plus penalty breakdown | `src/engine/evaluate.ts` |
| exploration_designs / alteration_designs | `Design[]` | diverse top-k | `src/engine/evaluate.ts` |
| exploration_focus / accepted_suggestion / chosen_alteration / hidden_suggestion | references to a `Design` | selection state | `src/App.tsx` |
| branched_design | `Design` (versioned) | extra artboard | `src/App.tsx` state `branches` |
| edit_request | `EditRequest` | target, property, value | `src/types.ts` |
| propagation_controls | `PropagationControls` | which artboards, same vs device-scaled value | `src/types.ts` |
| excluded_rules | `Atom[]` | atoms taken from a hidden suggestion | `src/engine/constraints.ts` |

## Transformations

| process | step | function / component | file |
|---|---|---|---|
| P1 | human specify | `DataPanel` (load data, chart settings form) | `src/components/DataPanel.tsx` |
| P1 | tool_1 execute | `buildSourceDesign` | `src/engine/design.ts` |
| P1 | tool_5 translate | `ChartView` | `src/components/ChartView.tsx` |
| P2 | human specify | `TargetPanel` (device + constraints) | `src/components/TargetPanel.tsx` |
| P2 | tool_1 compose | `composeWorkingDesign` | `src/engine/design.ts` |
| P2 | tool_2 compose | `composeExplorationSearch` | `src/engine/search.ts` |
| P2 | tool_3 execute | `solve` | `src/engine/solver.ts` |
| P2 | tool_4 translate | `atomsToRules` | `src/engine/rules.ts` |
| P2 | tool_4 execute | `applyRules` | `src/engine/rules.ts` |
| P2 | tool_2 evaluate | `evaluateDesign` | `src/engine/evaluate.ts` |
| P2 | tool_2 select | `selectDiverseTopK` | `src/engine/evaluate.ts` |
| P2 | tool_5 translate | `SuggestionGallery` → `ChartView` | `src/components/SuggestionGallery.tsx` |
| P3 | human select | "Explore alterations" button on a suggestion | `SuggestionGallery` |
| P3 | tool_2 compose … tool_5 translate | `composeAlterationSearch`, then the same solver, rules, evaluate and select steps | `src/engine/search.ts`, `src/engine/pipeline.ts` |
| P4 | human select | "Accept" on a suggestion | `SuggestionGallery` |
| P4 | tool_1 modify | `acceptSuggestion` | `src/engine/design.ts` |
| P4 | tool_5 translate | working artboard | `Artboards` |
| P5 | human select | "Branch" on an alteration | `AlterationPanel` |
| P5 | tool_1 compose | `composeBranch` | `src/engine/design.ts` |
| P5 | tool_5 translate | branch artboard | `Artboards` |
| P6 | human specify | `EditPanel` (edit request + propagation controls) | `src/components/EditPanel.tsx` |
| P6 | tool_1 translate | `editRequestToRule` | `src/engine/edits.ts` |
| P6 | tool_4 execute | `propagateEdit` | `src/engine/edits.ts` |
| P6 | tool_5 translate | all artboards | `Artboards` |
| P7 | tool_2 match | `matchQuickEdits` | `src/engine/edits.ts` |
| P7 | human select | quick-edit list in `EditPanel` | `EditPanel` |
| P7 | tool_4 execute | `applyRules` | `src/engine/rules.ts` |
| P7 | tool_5 translate | working artboard | `Artboards` |
| P8 | human select | "Hide" on a suggestion | `SuggestionGallery` |
| P8 | tool_2 extract | `extractExcludedRules` | `src/engine/constraints.ts` |
| P8 | tool_2 modify | `addExclusions` | `src/engine/constraints.ts` |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: none needed (no model steps).
- Persistence: in memory only.
- Layout: three columns. Left: data, chart settings, target and constraints. Center: artboards for source, working and branches. Right: suggestion gallery with an alterations panel. The edit panel sits at the bottom of the center column.
- Rules language: a small declarative language for chart transformations (`target.action {options}`). Search language: an ASP-like text with choice groups and `:-` integrity constraints.
