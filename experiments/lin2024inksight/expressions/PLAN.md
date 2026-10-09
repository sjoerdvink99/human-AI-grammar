# PLAN — System X (sketch-based chart documentation)

The design has no goal, description, representation descriptions, references or images, so
everything below is inferred from the six expressions. Reading of the design as a whole:

> A user sketches on a chart. Deterministic tools classify the sketch, find the data it covers,
> decide which kinds of data facts apply, compute them and turn them into template sentences. A
> model polishes those sentences into documentation text. The result becomes a *documentation card*
> tied to its sketch. From a sketch the user can also ask for comparisons (process 2), edit the
> documentation (3), edit cards and their sketches (6), and organise cards into a hierarchy (4, 5).

## Stack (repo was empty — default chosen)

- Vite + React 18 + TypeScript frontend, `d3-scale`/`d3-shape` for SVG charts (so sketches can be
  inverted exactly to data).
- Express backend (TypeScript via `tsx`) exposing the two model operations.
- Model provider: local `claude -p --output-format json` CLI, spawned with `CLAUDECODE` removed,
  behind one function `callModel()` in `server/model.ts`.
- Tests: Vitest for the deterministic tools.
- Persistence: browser `localStorage` (cards, sketches, hierarchy). No database.

## Representations

| Identifier | Type (TS) | Contents (inferred) | File |
| --- | --- | --- | --- |
| chart | rendered `<ChartView>` SVG | the visual chart | `src/components/ChartView.tsx` |
| chart_spec | `ChartSpec` | `{id,title,mark: bar\|line\|point, data rows, x, y, color?}` | `src/types.ts`, `src/data/samples.ts` |
| sketch | `Sketch` | `{id, points:[{x,y}] in chart pixel space, color}` | `src/types.ts` |
| sketch_type | `SketchType` | one of `point`, `region`, `line` | `src/tools/classifySketch.ts` |
| data_subset | `DataSubset` | rows of chart_spec.data covered by the sketch (+ indices) | `src/tools/selectSubset.ts` |
| fact_types | `FactType[]` | subset of `value, difference, rank, extreme, aggregate, range, trend, correlation, outlier, proportion` | `src/tools/selectFactTypes.ts` |
| data_facts | `DataFact[]` | `{type, subject, measure, values…}` computed numbers | `src/tools/extractFacts.ts` |
| draft_texts | `string[]` | one template sentence per fact | `src/tools/translateFacts.ts` |
| documentation | `string` | fluent paragraph from drafts (model), editable | `server/operations.ts`, `src/components/DocumentationEditor.tsx` |
| sketches | `Sketch[]` | all sketches tied to cards | `src/state/store.ts` |
| documentation_cards | `DocCard[]` | `{id, chartId, title, sketchId, sketchType, text, facts, comparisons}` | `src/types.ts` |
| comparison_options | `ComparisonOption[]` | candidate comparisons: subset vs rest / vs overall mean / vs previous range / vs other series | `src/tools/comparisons.ts` |
| comparison_facts | `ComparisonFact[]` | computed differences per option | `src/tools/comparisons.ts` |
| comparison_drafts | `string[]` | template sentence per comparison | `src/tools/comparisons.ts` |
| comparison_texts | `string[]` | model-polished sentence per comparison | `server/operations.ts` |
| comparison_cards | `ComparisonCard[]` | `{id, optionId, text, facts}` | `src/components/ComparisonPanel.tsx` |
| unwanted_comparisons | `Set<id>` | comparison cards the user marks to discard | `src/components/ComparisonPanel.tsx` |
| selected_cards | `Set<id>` | cards checked in the card list | `src/components/CardList.tsx` |
| documentation_hierarchy | `HierarchyNode` tree | groups (titled) containing cards/groups | `src/components/HierarchyView.tsx` |
| selected_card | `id` | the card being edited; its sketch highlighted on the chart | `src/components/CardList.tsx` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | human select (sketch) | freehand pointer drawing over chart | `SketchLayer.tsx` |
| 1 | tool_1 assign | `classifySketch()` (geometry heuristics) | `tools/classifySketch.ts` |
| 1 | tool_1 select | `selectSubset()` (invert scales, hit-test marks) | `tools/selectSubset.ts` |
| 1 | tool_2 select | `selectFactTypes()` (rules on sketch type × mark × subset) | `tools/selectFactTypes.ts` |
| 1 | tool_2 extract | `extractFacts()` | `tools/extractFacts.ts` |
| 1 | tool_3 translate | `translateFacts()` templates | `tools/translateFacts.ts` |
| 1 | model modify~ | `POST /api/documentation` → `refineDocumentation()` | `server/operations.ts` |
| 1 | tool_4 compose | `composeCard()` | `tools/composeCard.ts` |
| 2 | tool_2 expand | `expandComparisons()` | `tools/comparisons.ts` |
| 2 | tool_2 extract | `extractComparisonFacts()` | `tools/comparisons.ts` |
| 2 | tool_3 translate | `translateComparisons()` | `tools/comparisons.ts` |
| 2 | model modify~ | `POST /api/comparisons` → `refineComparisons()` | `server/operations.ts` |
| 2 | tool_4 compose | `composeComparisonCards()` | `tools/comparisons.ts` |
| 2 | human select | "discard" toggles on comparison cards | `ComparisonPanel.tsx` |
| 2 | human modify | edit texts, "Apply" removes discarded → comparison_cards_2 attached to the card | `ComparisonPanel.tsx` |
| 3 | human modify | editable documentation textarea | `DocumentationEditor.tsx` |
| 4 | human select | checkboxes on cards | `CardList.tsx` |
| 4 | human compose | "Group selected" → new group node | `HierarchyView.tsx` / store |
| 5 | human modify | rename, drag/drop, nest, ungroup, reorder groups | `HierarchyView.tsx` |
| 6 | human select | click a card (sketch highlighted) | `CardList.tsx` |
| 6 | human modify | edit title/text, recolor or delete sketch+card | `CardList.tsx` |

## Images

None in the design.

## Open choices (defaults taken)

- Starting chart: a gallery of bundled sample datasets/charts (bar, line, multi-series line, scatter).
- Model: Claude Code CLI; validation checks that numbers in model output appear in the drafts,
  one retry, then fallback to joined drafts with a warning.
- Process 2 trigger: "Suggest comparisons" button on the current sketch result.
- Process 3 edits are written back into the card created from that documentation.
- Layout: three columns — chart+sketch (left), current documentation/comparisons (middle),
  cards + hierarchy (right).
