# System X

![Screenshot of the rebuilt app](screenshot.webp)

A Human-AI system built from the grammar design in [`design.json`](design.json).

A graph model predicts **which software library fits which development task**. A knowledge graph
of libraries, capabilities, languages and runtimes is combined with the known library→task fits;
code snippets and task descriptions become node features (the descriptions through a generative
model); a graph neural network is trained on the result and predicts the missing fits together
with an explanation subgraph for each one. People then explore the predictions, edit the graph
and retrain to see what the edit does, and compare scenarios.

## Running it

```bash
npm install
npm start           # http://localhost:3000
npm test            # the deterministic transformations
```

The generative step calls the locally installed **Claude Code CLI** (`claude -p --output-format
json`, started with `CLAUDECODE` removed from the environment), so no API key is needed. Replies
are cached in `server/cache/`. The provider lives behind a single function, `callModel()` in
[`server/llm.js`](server/llm.js); swap that body to use any other provider.

The interface has one tab per process. Process 1 must be run first; the others read the
representations it produced.

## The design, mapped to the code

### Process 1 — build and train (`public/p1.js`)

| Transformation | Produces | Implementation |
| --- | --- | --- |
| input | `r1_1`, `r2_1`, `r3_1*`, `r4_1*` | `capabilityGraph()`, `usageGraph()`, `librarySnippets()`, `taskDescriptions()` — `server/data/dataset.js` |
| `[tool_1 compose]` | `r5_1` | `compose()` — `server/pipeline/compose.js` |
| `[tool_1 extract]` | `r6_1*` | `extract()` — `server/pipeline/extract.js` |
| `[model_1 translate]` | `r7_1*` | `translate()` — `server/pipeline/translate.js`, through `callModelJson()` in `server/llm.js` |
| `[tool_1 compose]` | `r8_1*` | `composeFeatures()` — `server/pipeline/features.js` |
| `[model_2 train]` | `r9_1` | `train()` — `server/pipeline/gnn.js` |
| `[model_2 predict]` | `r10_1`, `r11_1*` | `predict()` and `explain()` — `server/pipeline/gnn.js` |
| `[tool_1 evaluate]` | `r12_1` | `evaluate()` — `server/pipeline/evaluate.js` |

Orchestrated by `runProcess1()` in `server/state.js`, behind `POST /api/process1/run`.

### Process 2 — explore the predictions (`public/p2.js`)

| Transformation | Produces | Implementation |
| --- | --- | --- |
| `[tool_2 translate]` | `r13_1` | `renderR13()` — PCA of the task rows of `r8_1` |
| `[human select]` | `r14_1` | click a point or a category chip |
| `[tool_2 select]` | `r15_1` | `renderR15()` — bars of the tasks in that category |
| `[human select]` | `r16_1` | click a bar |
| `[tool_2 select]` | `r17_1` | `renderR17()` — the rows of `r10_1` for that task |
| `[human select]` | `r18_1` | click a table row |
| `[tool_2 translate]` | `r19_1*`, `r20_1` | `renderR19()` plus `drawGraph()` in `public/shared.js` |

### Process 3 — edit, retrain, compare, loop (`public/p3.js`)

| Transformation | Produces | Implementation |
| --- | --- | --- |
| `[tool_2 translate]` | `r21_1` | `renderR21()` — all of `r5_1`, with `r12_1` beside it |
| `[human select]` | `r22_1` | click nodes to toggle them into the selection |
| `[tool_2 translate]` | `r23_1` | `renderR23()` — the selection with its neighbourhood |
| `[human specify]` | `r24_1`, `r25_1` | `renderEditor()` — the edit form and the required rationale |
| `[tool_1 modify]` | `r5_2` | `modify()` / `validateEdits()` — `server/pipeline/modify.js` |
| `[model_2 train]`, `[model_2 predict]`, `[tool_1 evaluate]` | `r9_2`, `r10_2`, `r11_2*`, `r12_2` | `runModelSteps()` — `server/state.js`, behind `POST /api/process3/scenario` |
| `[tool_2 translate]` | `r26_1` | `renderR26()` — `r12_1` against `r12_2`, with deltas |
| `[human select]` → back to the state of `r5_1` | — | “Start another round from r5_1”, `POST /api/process3/revert`; every earlier round is kept |

### Process 4 — scenario explorer (`public/p4.js`)

| Transformation | Produces | Implementation |
| --- | --- | --- |
| `[tool_2 translate]` | `r27_1` | `renderR27()` — heat-map of `r10_2`, rows and columns ordered by PCA of `r8_1` |
| `[human select]` | `r28_1*` | click cells; several can be selected at once |
| `[tool_2 select]` | `r29_1*`, `r30_1` | `renderR29()` — the matching subgraphs of `r11_2`, drawn as small multiples |

### How the processes connect

As the design's connections say: processes 2, 3 and 4 all read the representations process 1
produced, and processes 2 and 4 both work with `r10`, `r11` and `r8`. The server holds one copy
of each representation (`server/state.js`), keyed by its grammar identifier, and the tabs read
from it. Process 2 reads round 1 (`r10_1`); process 4 reads the newest round produced by process
3 (`r10_2`). Every round of the loop is kept, so earlier results stay comparable.

## Layout

```
server/
  index.js              HTTP routes, one per design step
  llm.js                callModel() — the single model provider
  state.js              every representation, keyed by its grammar id; orchestration
  data/dataset.js       r1_1, r2_1, r3_1*, r4_1*
  pipeline/
    compose.js          [tool_1 compose] -> r5
    extract.js          [tool_1 extract] -> r6*
    translate.js        [model_1 translate] -> r7*
    features.js         [tool_1 compose] -> r8*
    gnn.js              [model_2 train] -> r9, [model_2 predict] -> r10 + r11*
    evaluate.js         [tool_1 evaluate] -> r12
    modify.js           [tool_1 modify] -> r5_2
public/                 one module per process, plus shared drawing helpers
test/pipeline.test.js   the deterministic steps, with model_1 stubbed
```

`PLAN.md` records how the opaque design was interpreted; `NOTES.md` records every choice the
design did not determine.
