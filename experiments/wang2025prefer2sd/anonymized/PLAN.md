# PLAN — implementing "System X" from design.json

The design has three processes and no names, goal, descriptions, representation descriptions, references or images.
Every identifier is opaque (`r1` … `r25`), so the meaning of each representation is inferred from its role, medium,
position, and the connections between processes. The plan below is the interpretation taken as the default
(the experiment asks not to wait for confirmation).

## Overall interpretation

A **multimodal dataset explorer + similarity search + assisted labeling** tool.

* Process 1 — *Build the map*: a table of items (r1) with one image per item (r2*) is turned into two embedding spaces
  (structure graph → vector, image → vector), joined into one enriched table (r7) and projected to 2-D (r8*). The user
  brushes the scatter plot to define a **working set** (r9) and a **focus set** (r10).
* Process 2 — *Similarity search*: the user picks one query item from the focus set (r11). Three nearest-neighbour
  channels retrieve candidate lists (r12*); the user specifies a search configuration (r13: weights, filters, k,
  relevance criterion, threshold); lists are filtered (r14*), fused (r15), judged by a model (r16), thresholded (r17)
  and scored with retrieval metrics (r18). The user edits r13 and reruns (loop); earlier rounds are kept for comparison.
* Process 3 — *Assisted labeling*: the user labels items in the working set (r19). A model proposes labels with
  confidences (r20, r21); a kNN classifier is executed and joined with the proposals (r22); a second model picks the
  items most worth reviewing (r23); labeling metrics are computed (r24). The user picks one item to review (r25), which
  runs the same search pipeline from process 2 (r12_2 … r18_2) to find similar items, then assigns labels to it and
  its neighbours, which updates r19 and closes the loop.

Stack (empty repo → minimal): Node 20 + Express backend (ESM, no build), vanilla-JS single-page frontend with
hand-drawn SVG scatter plot, `node:test` for tests. All model steps go through one function `callModel()` in
`server/llm.js`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed from the env.

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact tabular | uploaded CSV: rows = items; must have `id`, `image` (file name), and a structure column (`structure`, edges `a > b; b > c`) | server/process1.js `r1` |
| r2* | artifact visual | one image per row (PNG/JPG) | data/…/images, `state.r2` |
| r3* | artifact graph | per-row structure graph `{id, nodes[], edges[]}` parsed from the structure column | process1.js `extractR3R4` |
| r4 | artifact tabular | cleaned metadata table (other columns, numbers typed) | process1.js `extractR3R4` |
| r5* | artifact numeric | per-row structure embedding: vector on model-defined axes | process1.js `translateGraphs` |
| r6* | artifact numeric | per-row image embedding: vector on model-defined axes | process1.js `translateImages` |
| r7 | artifact tabular | enriched table: r4 + `g_*` + `v_*` columns | process1.js `composeR7` |
| r8* | artifact spatial | 2-D position per row (PCA of z-scored embeddings) | vec.js `pca2`, process1.js `translateR8` |
| r9 | selection tabular | working set: ids brushed on the scatter (mode "working set") | public/app.js `state.r9` |
| r10 | selection tabular | focus set: ids brushed on the scatter (mode "focus") | public/app.js `state.r10` |
| r11 | selection record | the query item (full row record) chosen from the focus set | app.js / process2.js |
| r12* | artifact tabular | candidate neighbour tables, one per channel (structure, image, metadata) | process2.js `matchR12` |
| r13 | instruction record | search spec `{weights{structure,image,meta}, k, perChannel, filters{col:val}, criterion, minRelevance}` | process2.js `normalizeR13` |
| r14* | artifact tabular | candidate tables after filters | process2.js `selectR14` |
| r15 | artifact tabular | fused ranking (weighted reciprocal-rank fusion), top k | process2.js `composeR15` |
| r16 | evaluation tabular | model relevance judgement per result `{id, relevance 0–1, reason}` | process2.js `evaluateR16` |
| r17 | artifact tabular | results with relevance ≥ threshold | process2.js `selectR17` |
| r18 | evaluation record | metrics: count, mean relevance, channel agreement, diversity, working-set overlap, label precision | process2.js `evaluateR18` |
| r19 | artifact tabular | human labels `{id, label}` over the working set | process3.js |
| r20 | artifact tabular | model-proposed labels for unlabeled working-set items | process3.js `assignR20R21` |
| r21 | evaluation tabular | model confidence + rationale per proposal | process3.js `assignR20R21` |
| r22 | artifact tabular | executed kNN classifier predictions joined with r20/r21 (agreement flag) | process3.js `executeR22` |
| r23 | selection tabular | items a model picks for human review, with priority + why | process3.js `selectR23` |
| r24 | evaluation record | labeling metrics: coverage, distribution, kNN LOO accuracy, model/kNN agreement | process3.js `evaluateR24` |
| r25 | selection record | the review item chosen from r23 | app.js / process3.js |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| P1.1 | tool_1 extract | `extractR3R4` | server/process1.js |
| P1.2 | model_1 translate ~ | `translateGraphs` (batched prompt, validated vectors) | server/process1.js |
| P1.3 | model_2 translate ~ | `translateImages` (model reads image files) | server/process1.js |
| P1.4 | tool_1 compose | `composeR7` | server/process1.js |
| P1.5 | tool_2 translate | `translateR8` (PCA) | server/process1.js, vec.js |
| P1.6 | human select | brush in "working set" mode → r9 | public/app.js |
| P1.7 | human select | brush in "focus" mode → r10 | public/app.js |
| P2.1 | human select | click a row of the focus table → r11 | public/app.js |
| P2.2 | tool_3 match | `matchR12` | server/process2.js |
| P2.3 | human specify | search-spec form → r13 | public/app.js |
| P2.4 | tool_3 select | `selectR14` | server/process2.js |
| P2.5 | tool_3 compose | `composeR15` | server/process2.js |
| P2.6 | model_3 evaluate | `evaluateR16` | server/process2.js |
| P2.7 | tool_3 select | `selectR17` | server/process2.js |
| P2.8 | tool_4 evaluate | `evaluateR18` | server/process2.js |
| P2.9 | human modify | "Refine search" edits r13 and reruns from r12 (round history kept) | public/app.js |
| P3.1 | human assign | label editor over working set → r19 | public/app.js |
| P3.2 | model_4 assign ~ | `assignR20R21` | server/process3.js |
| P3.3 | tool_3 execute | `executeR22` (kNN classifier) | server/process3.js |
| P3.4 | model_5 select ~ | `selectR23` | server/process3.js |
| P3.5 | tool_4 evaluate | `evaluateR24` | server/process3.js |
| P3.6 | human select | click review item → r25 | public/app.js |
| P3.7–3.13 | tool_3 match … tool_4 evaluate | same functions as P2.2–P2.8, with r25 as query, r13_2 prefilled from r13_1 | process2.js |
| P3.14 | human assign | assign a label to r25 and chosen results → r19 updated, loop | public/app.js |

## Images
The design lists none.

## Open choices and defaults taken
* Model provider: local `claude -p` CLI, one function `callModel` (swap point). Responses cached on disk by prompt hash.
* Persistence: server-side JSON file per session (`data/state.json`); single user.
* Sample data: a generated set of 36 fictional emblems (PNG images + CSV with a structure column) so the app runs out of the box.
* Layout: left = scatter (r8) above data table; right = tabbed panel per process.
* Embeddings: model-defined interpretable axes (6 per modality), values 0–1, since no embedding API is available.
