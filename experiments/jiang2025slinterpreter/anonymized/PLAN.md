# PLAN — System X

The design (`design.json`) has no goal, no description, no representation descriptions, no
references and no images. Identifiers are opaque (`r1` … `r30`), so the meaning of every
representation was inferred from its role, its medium, and its position in the four processes.
This is a controlled experiment, so each open choice was settled with the recommended default
and the work continued without waiting for confirmation. Every such choice is listed in
`NOTES.md`.

## Interpretation of the grammar

Process 1 composes two graphs into one, extracts numbers from a collection of formal items,
has a generative model turn a collection of language items into numbers, composes both into one
numeric collection per node, trains a second model on graph + numbers, predicts a table *and* a
collection of graphs, and evaluates into a table. The only reading that makes all of that fit is
**link prediction on a knowledge graph with node features and graph-shaped explanations**:

* `r11` is a collection of graphs produced *by prediction* → per-prediction explanation subgraphs;
* `r9` is a single numeric artifact produced by `train` → the model weights;
* `r10` is the prediction table.

A concrete domain was needed to make the thing runnable. The chosen one: **which software library
fits which development task**, over a graph of libraries, capabilities, languages and runtimes.
`r3` (formal) is a usage code snippet per library; `r4` (language) is a prose description per task.

Processes 2 and 4 are two exploration flows over the prediction table (a drill-down and a
heat-map). Process 3 is a what-if loop: edit the graph, retrain, compare the two evaluations,
and return to the first state for another round.

## Stack (the repository was empty)

* Node 20, Express 5 backend (`server/`), vanilla ES-module frontend (`public/`) with D3 v7
  served from `node_modules`. No build step, no framework. Tests with `node --test`.
* `tool_1` = server-side deterministic pipeline code. `tool_2` = client-side visualisation code.
* `model_1` (generative) = `callModel()` in `server/llm.js`, one function, which shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping
  providers means replacing that function body and nothing else.
* `model_2` (learned, not generative) = a small graph neural network trained in process in
  JavaScript (`server/pipeline/gnn.js`): two rounds of propagation over the normalised adjacency,
  one tanh layer, a DistMult decoder for the `serves` relation.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1_1 | artifact graph | capability knowledge graph: libraries, capabilities, languages, runtimes | `server/data/dataset.js` |
| r2_1 | artifact graph | usage graph: library –serves→ task, plus task –requires→ capability | `server/data/dataset.js` |
| r3_1* | artifact formal | one usage code snippet per library | `server/data/dataset.js` |
| r4_1* | artifact language | one prose description per task | `server/data/dataset.js` |
| r5_1 / r5_2 | artifact graph | composed graph; a quarter of the `serves` edges held out. v2 = after the human's edits | `server/pipeline/compose.js`, `modify.js` |
| r6_1* | artifact numeric | 16 static code descriptors per library | `server/pipeline/extract.js` |
| r7_1* | artifact numeric | 12 semantic axis ratings per task, from model_1 | `server/pipeline/translate.js` |
| r8_1* | artifact numeric | 34-dim feature vector per node (type one-hot + r6 + r7 + degree) | `server/pipeline/features.js` |
| r9_1 / r9_2 | artifact numeric | trained weights `{ W, relation }` | `server/pipeline/gnn.js` |
| r10_1 / r10_2 | artifact tabular | every library × task pair: score, rank, known/held-out flags | `server/pipeline/gnn.js` |
| r11_1* / r11_2* | artifact graph | explanation subgraph per prediction | `server/pipeline/gnn.js` |
| r12_1 / r12_2 | evaluation tabular | AUROC, AUPRC, Hits@5, MRR, overall and per task category | `server/pipeline/evaluate.js` |
| r13_1 | artifact visual | task map: PCA of the task rows of r8_1 | `public/p2.js` |
| r14_1 | selection categorical | chosen task category | `public/p2.js` |
| r15_1 | artifact visual | bar chart of the tasks in that category | `public/p2.js` |
| r16_1 | selection categorical | chosen task | `public/p2.js` |
| r17_1 | artifact tabular | ranked libraries for that task | `public/p2.js` |
| r18_1 | selection categorical | chosen library | `public/p2.js` |
| r19_1* | artifact graph | contributing paths for the chosen pair | `public/p2.js` |
| r20_1 | artifact visual | node-link drawing of those paths | `public/shared.js` (`drawGraph`) |
| r21_1 | artifact visual | force layout of all of r5_1, with r12_1 beside it | `public/p3.js` |
| r22_1 | selection graph | the set of nodes the human clicked | `public/p3.js` |
| r23_1 | artifact visual | that selection with its neighbourhood | `public/p3.js` |
| r24_1 | instruction record | `{ edits: [{ op, source, relation, target }] }` | `public/p3.js`, `server/pipeline/modify.js` |
| r25_1 | evaluation language | the human's written reason for the edit (required) | `public/p3.js` |
| r26_1 | artifact visual | grouped bars, r12_1 against r12_2, with deltas | `public/p3.js` |
| r27_1 | artifact visual | library × task heat-map of r10_2, ordered by PCA of r8_1 | `public/p4.js` |
| r28_1* | selection categorical | several heat-map cells at once | `public/p4.js` |
| r29_1* | artifact graph | explanation subgraphs for those cells | `public/p4.js` |
| r30_1 | artifact visual | small multiples of r29_1 | `public/p4.js` |

## Transformations

See the table in `README.md`, which is the version kept up to date with the code.

## Open choices and the defaults taken

Recorded in full in `NOTES.md`. The main ones: the demo domain; a learned local GNN rather than
an LLM for `model_2`; in-memory state with an on-disk cache for model_1 replies; a four-tab
single page; "Run the pipeline" as the trigger of process 1; process 3's loop always starting a
new round from r5_1 while keeping every earlier round for processes 2 and 4.
