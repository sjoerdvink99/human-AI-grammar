# PLAN — implementing "System X" (design.json)

The design has no goal, description, representation descriptions, references or images.
Everything below about *meaning* is inferred from the structure of the six processes and is
my recommended default (taken without waiting, per the experiment's instructions).

## Interpretation

A **natural-language-to-chart system** with a step-wise model:

* `r1` is a data table, `r2` the weights of the chart model (`model_1`), which is trained in process 6.
* Process 1: a tool extracts table metadata (`r3`), the analyst types a request (`r4`), `model_1`
  first *selects* columns and then *expands* the partial chart record step by step
  (5 expansions = filters, aggregation, mark, encoding, sort). A tool keeps the valid candidates
  (`r6*`), composes a chart spec for each (`r7*`, Vega-Lite = formal) and a renderer draws them (`r8*`).
  The analyst can rewrite the request and run again (loop back to `r4`).
* Process 2: the analyst picks one chart; a tool extracts its picture, step record and spec.
* Process 3: the analyst picks one step of that record (`r13`), edits it (`r11_2`), a tool keeps the
  steps up to the edited one (`r14`), `model_1` re-expands the later steps, the tool composes and renders.
* Process 4: a tool turns the spec into an editable property record (`r16`), the analyst edits it,
  a tool turns it back into a spec and renders.
* Process 5 (a *developer*, `human_1`, and a separate generator model `model_2`): build training data.
  Pick seed chart records (`r17*` → `r18*`), write a generation instruction (`r19`), `model_2`
  generates NL requests for the charts (`r20*`), developer gives feedback (`r21`), revises the
  instruction (`r19_2`), generates again (`r22*`), a tool merges (`r23*`), the developer
  accepts/rejects each (`r24*`), keeps accepted (`r25*`), tool composes the training set (`r26*`).
* Process 6: a tool extracts per-step examples (`r29*`) from `r26*` using a training config
  (`r27`, JSON = formal), composes prompt/target pairs (`r30*`), selects by config (`r31*`), and
  `model_1` is "trained" from base weights `r28` into `r2`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 table | `{id,name,columns,rows}` | CSV data (sample or upload) | server/data.js |
| r2 model weights | JSON `{version, idf, examples[{vector, ...}]}` | trained retrieval index used as few-shot memory by model_1 | server/fewshot.js, data/model/r2.json |
| r3 metadata | record | per column: name, type (quantitative/nominal/temporal), stats, samples | server/data.js `extractMetadata` |
| r4 request | string | analyst's NL request | public/app.js |
| r5 candidates | `ChartSteps[]` (partial) | columns, filters, aggregate, mark, encoding, sort | server/pipeline.js |
| r6 valid candidates | `ChartSteps[]` | validated, deduplicated | server/pipeline.js `selectValid` |
| r7 specs | Vega-Lite JSON[] | composed specs | server/compose.js |
| r8 charts | SVG (vega-embed) | gallery | public/render.js |
| r9 chosen chart | index | click in gallery | public/app.js |
| r10 / r11 / r12 | chart / steps / spec of the chosen one | detail panel | public/app.js |
| r13 chosen step | one of 6 step names | step list | public/app.js |
| r14 step prefix | partial steps | | server/pipeline.js `extractPrefix` |
| r15 | partial steps during re-expansion | | server/pipeline.js |
| r16 property record | `{mark,title,encoding{ch:{field,type,aggregate,sort}},filters[]}` | form | server/props.js |
| r17 seed pool | chart records | data/seed_pool.json | server/training.js |
| r18 chosen seeds | subset | checkboxes | public/training.js |
| r19 gen. instruction | string | prompt textarea | public/training.js |
| r20/r22 generated | `{id,seedId,query,steps}` | model_2 output | server/training.js |
| r21 feedback | string | textarea | public/training.js |
| r23 merged | union, deduplicated | | server/training.js |
| r24 verdicts | accept/reject per item | toggles | public/training.js |
| r25 accepted | subset | | |
| r26 training set | `{query,dataset,steps}`[] | data/train/r26.json | server/training.js |
| r27 train config | JSON (formal) | editor | data/train_config.json |
| r28 base weights | JSON | data/model/base.json | |
| r29 / r30 / r31 | per-step examples / pairs / selected pairs | | server/training.js |

## Transformations (process order)

| # | actor op | implementation |
|---|---|---|
| P1 | tool_2 extract | `extractMetadata` (server/data.js) |
| | human_2 specify | request field (public/app.js) |
| | model_1 select | `model1Select` (server/pipeline.js) → callModel |
| | model_1 expand ×5 | `model1Expand(step)` for filters, aggregate, mark, encoding, sort |
| | tool_2 select | `selectValid` |
| | tool_2 compose | `composeSpec` (server/compose.js) |
| | tool_3 translate | `renderChart` (public/render.js, vega-embed) |
| | human_2 modify | edit request + "Run again"; earlier rounds kept in a history list |
| P2 | human_2 select / tool_2 extract | gallery click → `openDetail` |
| P3 | human_2 select, modify | step list + step editor |
| | tool_2 extract | `extractPrefix` |
| | model_1 expand × remaining | `model1Expand` |
| | tool_2 compose / tool_3 translate | as above |
| P4 | tool_2 translate | `specToProps` (server/props.js) |
| | human_2 modify | property form |
| | tool_2 translate | `propsToSpec` |
| | tool_3 translate | `renderChart` |
| P5 | human_1 select | seed checklist |
| | human_1 specify | instruction textarea |
| | model_2 generate~ | `model2Generate` (server/training.js) |
| | human_1 evaluate | feedback textarea |
| | human_1 modify | instruction edit |
| | model_2 generate~ | `model2Generate` |
| | tool_1 compose | `mergeGenerated` |
| | human_1 evaluate | accept/reject toggles |
| | human_1 select | "Keep accepted" |
| | tool_1 compose | `composeTrainingSet` |
| P6 | tool_1 extract | `extractStepExamples` |
| | tool_1 compose | `composePairs` |
| | tool_1 select | `selectPairs` |
| | model_1 train | `trainModel1` (server/fewshot.js) |

## Open choices and defaults

* Stack: Node + Express backend, no-build vanilla JS frontend, Vega-Lite + vega-embed served from node_modules, papaparse for CSV, `node:test` for tests.
* Model provider: Claude Code CLI (`claude -p --output-format json --json-schema`, CLAUDECODE removed) behind `callModel` in server/model.js. `model_1` and `model_2` are separate configurations (prompts, model env vars).
* Training: no fine-tuning is possible via the CLI, so "train" builds a TF-IDF retrieval index over training pairs (numeric weights); `model_1` uses the nearest pairs as few-shot examples per step.
* Persistence: JSON files under `data/`.
* Layout: two tabs, *Workspace* (P1–P4) and *Training* (P5–P6).
* Images: none given.
