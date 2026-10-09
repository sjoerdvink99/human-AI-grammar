# PLAN — System X

The design names no goal, no descriptions, no representation contents, no references and no images.
Every identifier is opaque (`r1`…`r33`). The plan therefore **infers a domain from the structure**
and keeps every identifier traceable in code (`r6` → `resultsTable_r6`, etc.).

## Inferred domain

An **LLM evaluation and error-analysis workbench**: run prompt configurations over a set of test
inputs, have a judge model label and explain each output, cluster the inputs into topics, explore
the results in a chart, define slices (subsets) and metrics, and inspect per-slice metrics and
threshold failures.

Structural reasons: `tool execute` over two record collections (configs × inputs) yields a third
collection (outputs); a model then *assigns categorical labels* and *generates language* per item
(judge verdict + rationale) and a tool composes a *table*. Process 2 is the classic
embed → cluster → name clusters → map names back pipeline. Processes 4–7 produce `instruction record`
collections that are later *executed* and *extracted into tables/charts* — i.e. slice/filter and
metric definitions.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | `PromptConfig[]` | prompt configurations: id, name, template with `{{input}}`, model | `shared/types.ts` |
| r2 | `Example[]` | test inputs: id, input, optional reference answer | `shared/types.ts` |
| r3 | `RunOutput[]` | output of config × example: text, latency, length | `shared/types.ts` |
| r4 | `Verdict[]` | judge label ∈ {pass, partial, fail} per output | `shared/types.ts` |
| r5 | `Rationale[]` | judge rationale text per output | `shared/types.ts` |
| r6 | `ResultRow[]` | results table (one row per output, joined fields) | `server/process1.ts` |
| r7 | `Embedding[]` | numeric vector per example (12 semantic axes, model_2) | `server/process2.ts` |
| r8 | `ClusterId[]` | cluster index per example (k-means) | `server/process2.ts` |
| r9 | `ClusterName[]` | name + description per cluster | `server/process2.ts` |
| r10 | `TopicLabel[]` | topic label (cluster name) attached to each example | `server/process2.ts` |
| r11 | visual | initial scatter chart of r6 | `client/ScatterChart.tsx` |
| r12 | categorical | "group/color by" ∈ {verdict, topic, config} | `client/ExploreView.tsx` |
| r13 | visual | re-encoded scatter chart | `client/ScatterChart.tsx` |
| r14 | spatial | brush rectangle on the chart | `client/ScatterChart.tsx` |
| r15 | visual | detail view of the brushed region | `client/BrushDetail.tsx` |
| r16 | `ChartSelection` | clicked legend group / brushed points → field/value record | `client/ExploreView.tsx` |
| r17 | `SliceSpec[]` | candidate slices composed from the selection | `shared/slices.ts` |
| r18 | `Group[]` | topic × config groups of rows | `server/process5.ts` |
| r19 | `GroupCritique[]` | judge critique per group (score, issues) | `server/process5.ts` |
| r20 | `CritiqueReview[]` | second evaluation: confirmed?, severity | `server/process5.ts` |
| r21 | `GroupRef[]` | selected problem groups | `server/process5.ts` |
| r22 | string | insight summary of failure patterns | `server/process5.ts` |
| r23 | `FailureCategory[]` | category per selected group | `server/process5.ts` |
| r24 | `SliceSpec[]` | suggested slices from selected groups | `server/process5.ts` |
| r25 | `SliceSpec` | the candidate the user picked | `client/SlicesView.tsx` |
| r26 | `SliceSpec` | the edited slice | `client/SlicesView.tsx` |
| r27 | `SavedSlice[]` | executed slices (filter applied, matching row ids) | `server/process6.ts` |
| r28 | `MetricSpec` | metric spec defined from the chart view | `client/ExploreView.tsx` |
| r29 | `SavedMetric[]` | validated metrics | `server/process7.ts` |
| r30 | table | slice × config × metric values | `shared/metrics.ts` |
| r31 | visual* | one bar chart per metric | `client/ReportView.tsx` |
| r32 | `Failure[]` | slice/config/metric cells below threshold | `shared/metrics.ts` |
| r33 | visual* | failure cards with mini charts | `client/ReportView.tsx` |

## Transformations

| process | step | implementation | file |
|---|---|---|---|
| 1 | tool_1 execute | `executeRuns_tool1` – runs each config template on each input via the system-under-test LLM | `server/process1.ts` |
| 1 | model_1 assign | `assignVerdicts_model1` (batched, JSON validated against enum) | `server/process1.ts` |
| 1 | model_1 generate~ | `generateRationales_model1` | `server/process1.ts` |
| 1 | tool_3 compose | `composeResultsTable_tool3` | `server/process1.ts` |
| 2 | model_2 translate | `translateEmbeddings_model2` (haiku, 12-axis vectors) | `server/process2.ts` |
| 2 | tool_2 assign | `assignClusters_tool2` k-means | `server/process2.ts` |
| 2 | model_1 generate~ | `generateClusterNames_model1` | `server/process2.ts` |
| 2 | tool_3 match | `matchTopicLabels_tool3` | `server/process2.ts` |
| 3 | tool_3 translate ×3, human specify, human select | chart rendering, group-by control, brush | `client/ExploreView.tsx` |
| 4 | human select, tool_3 compose | legend/brush selection → `composeCandidateSlices_tool3` | `client/ExploreView.tsx`, `shared/slices.ts` |
| 5 | tool_3 compose … tool_3 compose | `runInsights` pipeline | `server/process5.ts` |
| 6 | human select, human modify, tool_3 execute | candidate list, slice editor, `executeSlice_tool3` | `client/SlicesView.tsx`, `server/process6.ts` |
| 7 | human specify, tool_3 execute | metric form prefilled from chart, `executeMetric_tool3` | `client/ExploreView.tsx`, `server/process7.ts` |
| 8 | tool_3 extract, tool_3 translate | `extractMetricTable_tool3`, bar charts | `shared/metrics.ts`, `client/ReportView.tsx` |
| 9 | tool_3 evaluate, tool_3 translate | `evaluateThresholds_tool3`, failure cards | `shared/metrics.ts`, `client/ReportView.tsx` |

## Open choices (defaults taken)

- Stack: Node 20 + Express + TypeScript backend (tsx), React + Vite frontend, hand-written SVG charts.
- Model provider: `claude -p --output-format json` with `CLAUDECODE` unset, behind `callModel()` in `server/llm.ts`.
- model_1 = default Claude model (sonnet); model_2 = haiku; system under test (tool_1) = haiku via the same function.
- Persistence: a JSON file `data/state.json`.
- Layout: single page with tabs: Setup → Results → Topics → Explore → Insights → Slices → Report.
- Seed data: 2 prompt configs × 12 example inputs; user can edit/add/import JSON.
