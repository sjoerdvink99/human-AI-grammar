# PLAN — implementing "System X" from design.json

The design gives only typed expressions (no goal, descriptions, representation texts, references or images).
Reading the structure, it is a **prompt-evaluation workbench**: a user writes a prompt (r1), picks test
inputs (r2) from a dataset (r12), defines evaluation criteria (r3), runs one or more generation
configurations (r4) under run settings (r5), has an LLM judge (model_2) score every output against every
criterion, and iterates on the prompt. Further modes sample inputs by cluster, validate the judge against
human grades, run larger experiments with a meta-judge, keep a history of runs, and evaluate imported logs.

Defaults taken without waiting (per the experiment instructions): see "Open choices" at the end.

## Representations

| id | type (TS) | contents | file |
|---|---|---|---|
| r1 | `prompt: string` | task prompt template; `{{input}}` is replaced by each test input | src/store.ts |
| r2 | `testInputs: TextItem[]` | test inputs currently used by the workbench | src/store.ts |
| r3 | `criteria: Criterion[]` | `{id,name,description}` evaluation criteria | src/store.ts |
| r4 | `configs: GenConfig[]` | generation configurations `{id,name,model,system}` | src/store.ts |
| r5 | `runSettings: RunSettings` | `{repetitions, judgeModel, concurrency}` | src/store.ts |
| r6 | `GenerationRequest[]` | composed `{inputId, configId, rep, model, system, prompt}` | shared/tools.ts |
| r7 | `outputs: Output[]` | generated texts linked to input/config/rep | src/store.ts |
| r8 | `JudgeRequest[]` | `{outputId, task, input, output, criteria}` | shared/tools.ts |
| r9 | `evaluations: Evaluation[]` | `{outputId, criterionId, score 1–5, rationale, evidence[]}` | src/store.ts |
| r10 | `CriterionSummary[]` | per config × criterion mean score, pass rate, n | shared/tools.ts |
| r11 | `OutputScore[]` | per output overall mean score | shared/tools.ts |
| r12 | `dataset: TextItem[]` | the full dataset of candidate inputs | src/store.ts |
| r13 | `features: number[][]` | model-produced semantic feature vectors (12 dims) | src/store.ts |
| r14 | `clusters: Record<id,string>` | cluster label per dataset item (k-means) | src/store.ts |
| r15 | `CRITERIA_LIBRARY` | built-in criterion templates | shared/library.ts |
| r16 | local selection | templates the user ticked | src/components/CriteriaPanel.tsx |
| r17 | `SuggestRequest` | `{task, existing criteria}` | shared/tools.ts |
| r18 | `Criterion[]` | model-suggested criteria | CriteriaPanel state |
| r19 | local selection | suggestions the user ticked (editable before adding) | CriteriaPanel state |
| r20 | selected `Evaluation` | evaluation the user clicked | src/components/EvalDetail.tsx |
| r21 | rationale text | | EvalDetail |
| r22 | scores of that output (all criteria) | | EvalDetail |
| r23 | evidence quotes (spans in the output) | | EvalDetail |
| r24 | highlighted output + score bars | | EvalDetail |
| r25 | `AlignItem[]` | sampled `{input, output}` records for human grading | src/store.ts |
| r26 | `humanGrades` | pass/fail per item × criterion | src/store.ts |
| r27 | `JudgeRequest[]` | for the sampled items | shared/tools.ts |
| r28 | `Evaluation[]` | judge results on the sampled items | src/store.ts |
| r29 | `Agreement[]` | per criterion % agreement and Cohen's κ | shared/tools.ts |
| r30 | `ExperimentSpec` | `{configIds, clusterIds, perCluster, seed}` | src/store.ts |
| r31 | `TextItem[]` | stratified sample of the dataset | src/store.ts |
| r32 | `GenerationRequest[]` | | shared/tools.ts |
| r33 | `Output[]` | | src/store.ts |
| r34 | `JudgeRequest[]` | | src/store.ts (kept for meta-judge) |
| r35 | `Evaluation[]` | | src/store.ts |
| r36 | `CellSummary[]` | config × cluster × criterion mean / pass rate | shared/tools.ts |
| r37 | per-config mean | | shared/tools.ts |
| r38 | per-cluster mean | | shared/tools.ts |
| r39 | heatmap config × cluster | | src/components/Heatmap.tsx |
| r40 | `MetaVerdict[]` | second judge: agree/disagree + suggested score + reason | src/store.ts |
| r41 | `MetaSummary[]` | per criterion agreement rate | shared/tools.ts |
| r42 | per-criterion agreement numbers | | shared/tools.ts |
| r43 | bar chart of judge reliability | | src/components/BarChart.tsx |
| r44 / r46 | chart click selection | `{configId, cluster}` / `{criterionId}` | ExperimentView |
| r45 / r47 | drill-down rows | input, output, evaluation(s) | ExperimentView |
| r48 | `HistoryEntry[]` | snapshot of r4, r3, r10 per run | src/store.ts |
| r49 | line chart of pass rate per run | | src/components/HistoryPanel.tsx |
| r50 | clicked run | | HistoryPanel |
| r51 | `{configs, criteria}` restored setup | | shared/tools.ts |
| r52 / r53 | imported inputs / outputs | | src/store.ts |
| r54–r57 | judge requests, evaluations, summaries, scores | | ImportView |

## Transformations (process order)

| # | step | function / component | file |
|---|---|---|---|
| P1 | human specify r4,r5 | `ConfigPanel` | src/components/ConfigPanel.tsx |
| P1 | tool compose → r6 | `composeGenerationRequests` | shared/tools.ts |
| P1 | model_1 generate~ → r7 | `POST /api/generate` → `generateOutput` | server/operations.ts |
| P1 | tool compose → r8 | `composeJudgeRequests` | shared/tools.ts |
| P1 | model_2 evaluate~ → r9 | `POST /api/judge` → `judgeOutput` | server/operations.ts |
| P1 | tool evaluate → r10,r11 | `summarizeByCriterion`, `scoreOutputs` | shared/tools.ts |
| P1 | human modify → r1 (loop) | prompt editor + "Run again" | Workbench.tsx |
| P2 | human select r12→r2 | checkboxes in DatasetView | DatasetView.tsx |
| P3 | model_3 translate → r13 | `POST /api/featurize` → `featurize` | server/operations.ts |
| P3 | tool_2 assign → r14 | `kmeans` | shared/tools.ts |
| P4 | tool select → r2 | `stratifiedSample` | shared/tools.ts |
| P5 | human specify → r3 | "Add criterion" form | CriteriaPanel.tsx |
| P6 | human select r15→r16, modify → r3 | library picker + edit-before-add | CriteriaPanel.tsx |
| P7 | compose r17, model_2 generate~ r18, select r19, modify → r3 | `suggestCriteria` | CriteriaPanel.tsx, server/operations.ts |
| P8 | select r20, extract r21–r23, translate r24 | `extractEvaluationDetail`, `EvalDetail` | shared/tools.ts, EvalDetail.tsx |
| P9 | select r25, evaluate r26, compose r27, model_2 evaluate r28, tool evaluate r29 | `ValidateView`, `agreement` | ValidateView.tsx, shared/tools.ts |
| P10 | specify r30 … translate r39 | `ExperimentView`, `summarizeExperiment`, `Heatmap` | ExperimentView.tsx |
| P11 | model_4 evaluate r40, tool evaluate r41,r42, translate r43 | `POST /api/meta-judge`, `summarizeMeta`, `BarChart` | server/operations.ts, ExperimentView.tsx |
| P12 | click heatmap cell → r44 → r45 | `ExperimentView` | |
| P13 | click meta bar → r46 → r47 | `ExperimentView` | |
| P14 | compose r48, translate r49, select r50, extract r51 | `HistoryPanel`, `extractSetup` | HistoryPanel.tsx |
| P15 | compose r54, model_2 evaluate r55, tool evaluate r56,r57 | `ImportView` | ImportView.tsx |

## Open choices and defaults taken

- **Stack**: Vite + React + TypeScript frontend, Express backend run with `tsx`, Zustand store persisted to localStorage, hand-written SVG charts, Vitest for tool functions.
- **Model provider**: Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` unset) behind `callModel()` in `server/llm.ts`.
- **Models**: model_1 = per-config choice (haiku default); model_2 judge = run-settings judge model (haiku default); model_3 featurizer = haiku; model_4 meta-judge = sonnet.
- **Embedding (model_3 translate)**: no embedding endpoint is available, so the model scores each text on 12 fixed semantic dimensions (0–10); k-means (k chosen by user) assigns clusters.
- **Score scale**: 1–5 per criterion; pass = score ≥ 4.
- **Persistence**: browser localStorage; no database.
- **Layout**: tabbed single-page app — Workbench, Dataset, Validate judge, Experiment, Import logs.
