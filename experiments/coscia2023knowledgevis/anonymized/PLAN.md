# PLAN — System X

The design names no goal, no descriptions, no representation contents, no references, no images.
All six processes share r5 (a model-produced table) and three views of it (r7, r8, r9), so I read
it as **a visual-analytics tool for LLM-based annotation of a tabular text dataset**:

> Upload a table of texts (r1), pick a model (r2) and write a codebook (r3). A tool composes one
> prompt per row (r4*), the model predicts a label per row (r5), a second tool assigns quality
> labels to each prediction (r6), and the results are drawn as three linked charts (r7, r8, r9).
> The user edits the dataset/model/codebook and re-runs (loop). Five analysis modes operate on the
> results: term-chart customisation, map zoom, filtering, text search, and export.

(Plan confirmation step: taken my own recommended defaults, per experiment instructions.)

## Stack
- Vite + React + TypeScript frontend, D3 for charts (`src/`)
- Express + TypeScript backend run with `tsx` (`server/`)
- Shared deterministic tools in `shared/` (used by both server and client), Vitest for tests
- Model: `claude -p --output-format json --json-schema … --model <r2>` with `CLAUDECODE` removed,
  wrapped by one function `callModel()` in `server/model.ts`
- Persistence: in-memory on the server (jobs) and in React state (run history); no database

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 dataset | instruction tabular | `Row[]` uploaded CSV or sample; cells editable | `shared/types.ts` (`Dataset`) |
| r2 model | instruction categorical | `"haiku" \| "sonnet" \| "opus"` | `shared/types.ts` (`ModelChoice`) |
| r3 codebook | instruction record | `{task, textColumn, goldColumn?, labels:[{name, definition}]}` | `shared/types.ts` (`Codebook`) |
| r4 prompts | instruction language* | one prompt string per row | `shared/tool1.ts` `composePrompts` |
| r5 predictions | artifact tabular | `{id, text, label, confidence, rationale, gold?}` per row, label validated against codebook | `shared/types.ts` (`Prediction`) |
| r6 assessments | label tabular | `{id, confidenceBand, agreement}` per row | `shared/tool2.ts` |
| r7 distribution chart | artifact visual | bar chart of predicted labels, stacked by agreement | `src/charts/DistributionChart.tsx` |
| r8 term chart | artifact visual | top terms in texts of one label | `src/charts/TermChart.tsx` |
| r9 map | artifact visual | 2D scatter (TF‑IDF → PCA) coloured by label | `src/charts/MapChart.tsx` |
| r10 term-chart label | instruction categorical | which label the term chart shows | `src/App.tsx` state |
| r11 excluded terms | selection language | terms clicked in the term chart to exclude | `src/App.tsx` state |
| r12 zoom region | instruction spatial | brushed rectangle in map coordinates | `src/App.tsx` state |
| r13 filter | instruction record | `{labels[], minConf, maxConf, agreement[]}` | `shared/types.ts` (`Filter`) |
| r14 filtered rows | artifact tabular | subset of r5 | derived in `src/App.tsx` |
| r15 search query | instruction language | text query | `src/App.tsx` state |
| r16 matches | selection tabular | ids of matching rows | `shared/tool1.ts` `matchRows` |
| r17 export kind | instruction categorical | `"full" \| "summary" \| "disagreements"` | `shared/types.ts` |
| r18 export table | artifact tabular | composed table, previewed and downloadable as CSV | `shared/tool1.ts` `composeExport` |

## Transformations

| process | step | function / component | file |
|---|---|---|---|
| 1 | tool_1 compose | `composePrompts(dataset, codebook)` | `shared/tool1.ts` |
| 1 | model predict | `predictRow` → `callModel` (concurrency 4, schema‑validated, label enum enforced) | `server/predict.ts`, `server/model.ts` |
| 1 | tool_2 assign | `assignLabels(predictions)` | `shared/tool2.ts` |
| 1 | tool_1 translate | `translateCharts` (distribution, terms, projection) + chart components | `shared/tool1.ts`, `src/charts/*` |
| 1 | human modify (loop) | editable dataset table, model buttons, codebook editor, "Run again" | `src/components/SetupPanel.tsx` |
| 2 | human specify r10 | label menu above term chart | `src/charts/TermChart.tsx` |
| 2 | human select r11 | click a term bar to exclude it | `src/charts/TermChart.tsx` |
| 2 | tool_1 modify | `termFrequencies(…, excluded)` | `shared/tool1.ts` |
| 3 | human specify r12 | brush on the map | `src/charts/MapChart.tsx` |
| 3 | tool_1 modify | zoom domain to brushed region | `src/charts/MapChart.tsx` |
| 4 | human specify r13 | filter panel | `src/components/FilterPanel.tsx` |
| 4 | tool_1 select | `filterRows` | `shared/tool1.ts` |
| 4 | tool_1 translate | charts re-rendered from r14 | `src/App.tsx` |
| 5 | human specify r15 | search box | `src/components/SearchBox.tsx` |
| 5 | tool_1 match | `matchRows` | `shared/tool1.ts` |
| 5 | tool_1 modify | highlight matches in all three charts | `src/charts/*` |
| 6 | human specify r17 | export kind buttons | `src/components/ExportPanel.tsx` |
| 6 | tool_1 compose | `composeExport` | `shared/tool1.ts` |

## Open choices (defaults taken)
- Domain: LLM text annotation (see above). Sample dataset: 24 short product reviews with a gold column.
- Model provider: Claude Code CLI, default `haiku` for speed.
- Run history: every run is kept; a menu switches between earlier runs (loop in process 1).
- Layout: left setup column, right analysis area with three charts in a grid, results table below.
