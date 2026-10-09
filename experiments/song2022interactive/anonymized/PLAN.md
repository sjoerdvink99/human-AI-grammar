# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *what* the identifiers contain is inferred from the types and the flow, and taken as
the default without waiting for confirmation (per the experiment instructions).

## Interpretation

A collection of graphs (r1) is embedded by two models: model_1 produces one vector per graph (r2),
model_2 produces one vector per node (r3). The graph embeddings are projected to a 2-D scatterplot (r4).
The user picks a graph from the scatterplot (r5), brushes a region of its node-link drawing (r6) and the
induced subgraph becomes a **query pattern** (r7). model_1 finds graphs in the collection that contain the
pattern (r8); model_2 scores node correspondences between pattern and each match (r9); a deterministic
assignment turns the scores into a one-to-one alignment (r10), shown as a gallery of matches with
highlighted nodes (r11) and an alignment matrix (r12). The user can inspect one match in detail (P4),
filter the matches by graph properties (P5), or grow the pattern step by step (P6) — each round the
query is extended, matched against the current results, and the results composed — and the grown
pattern is then aligned with its matches (P7).

Domain: a synthetic collection of small molecule-like graphs (atoms C, N, O, S, Cl), generated with a fixed
seed, replaceable by uploading JSON.

## Representations

| id | type (TS) | contents | file |
| --- | --- | --- | --- |
| r1 | `Graph[]` | graph collection: id, name, family, labelled nodes, undirected edges | `shared/types.ts`, `server/collection.ts` |
| r2 | `GraphEmbedding[]` | one 8-d vector per graph from model_1 (named, interpretable dims in [0,1]) | `server/models.ts` |
| r3 | `NodeEmbedding[]` | one 6-d vector per node from model_2 | `server/models.ts` |
| r4 | `<EmbeddingScatter>` | 2-D PCA projection of r2, one dot per graph | `web/src/views/EmbeddingScatter.tsx` |
| r5 | `Graph` | graph the user picked from r4 | app state `r5` |
| r6 | `Rect` | brush rectangle on r5's node-link view | `web/src/views/GraphBrush.tsx` |
| r7 | `QueryGraph` | induced subgraph inside r6 — the query pattern | `shared/tools.ts:extractQuery` |
| r8 | `Graph[]` | graphs that contain r7 (model_1 match) | `server/models.ts:matchGraphs` |
| r9 | `NodeScore[]` table | (graph, query node, target node, score) | `server/models.ts:matchNodes` |
| r10 | `Alignment[]` table | one-to-one query→target node assignment per graph | `shared/tools.ts:assignAlignment` |
| r11 | `<MatchGallery>` | small multiples of r8 with aligned nodes highlighted | `web/src/views/MatchGallery.tsx` |
| r12 | `<AlignmentMatrix>` | matrix: matched graphs × query nodes, cell = aligned label, colour = score | `web/src/views/AlignmentMatrix.tsx` |
| r13 | `Graph` | match the user picked in r11 | app state |
| r14 | `<MatchDetail>` | query and selected match side by side, correspondences colour-coded | `web/src/views/MatchDetail.tsx` |
| r15 | `MatchFilter` record | minNodes, maxNodes, mustContainLabel, nameContains | `web/src/views/FilterPanel.tsx` |
| r16 | `Graph[]` | r8 filtered by r15 | `shared/tools.ts:filterMatches` |
| r17 | `<MatchGallery>` (no alignment) | gallery of r16 | `FilterPanel.tsx` |
| r18 | `GrowLabel` categorical | label of the node to attach each round: C, N, O, S, Cl | `web/src/views/GrowPanel.tsx` |
| r19 | `QueryGraph` (versions) | grown query; r19_1, r19_2, … kept as rounds | `shared/tools.ts:growQuery` |
| r20/r22 | `Graph[]` | matches of the current r19 among current results | `server/models.ts:matchGraphs` |
| r21 | `ComposedResult` | graphs still matching + per-round history | `shared/tools.ts:composeResults` |
| r23 | `NodeScore[]` | node scores for grown query | `server/models.ts:matchNodes` |
| r24 | `Alignment[]` | assignment | `shared/tools.ts:assignAlignment` |
| r25 | `<MatchGallery>` | gallery of r21 with grown-pattern alignment | `GrowPanel.tsx` |

## Transformations (process order)

| P | step | code |
| --- | --- | --- |
| 1 | [model_1 translate] r1 → r2 | `POST /api/model1/translate` → `server/models.ts:embedGraphs` |
| 1 | [model_2 translate] r1 → r3 | `POST /api/model2/translate` → `server/models.ts:embedNodes` |
| 1 | [tool translate] r2 → r4 | `shared/tools.ts:projectEmbeddings` + `EmbeddingScatter` |
| 2 | [human select] r4 → r5 | click a dot in `EmbeddingScatter` |
| 2 | [human select] r5 → r6 | drag a rectangle in `GraphBrush` |
| 2 | [tool extract] r5+r6 → r7 | `shared/tools.ts:extractQuery` |
| 3 | [model_1 match] r7+r1+r2 → r8 | `POST /api/model1/match` → `matchGraphs` |
| 3 | [model_2 match] r7+r8+r3 → r9 | `POST /api/model2/match` → `matchNodes` |
| 3 | [tool assign] r9 → r10 | `assignAlignment` |
| 3 | [tool translate] → r11, r12 | `MatchGallery`, `AlignmentMatrix` |
| 4 | [human select] r11 → r13 | click a card in `MatchGallery` |
| 4 | [tool translate] r7+r13+r10 → r14 | `MatchDetail` |
| 5 | [human specify] → r15 | `FilterPanel` form |
| 5 | [tool select] r15+r8 → r16 | `filterMatches` |
| 5 | [tool translate] r16 → r17 | `MatchGallery` in `FilterPanel` |
| 6 | [human specify] → r18 | label buttons in `GrowPanel` |
| 6 | [tool modify] r7+r18 → r19 | `growQuery` |
| 6 | [model_1 match] r19+r8+r2 → r20 | `matchGraphs` |
| 6 | [tool compose] r8+r20 → r21 | `composeResults` |
| 6 | loop: [tool modify] → r19_n, [model_1 match], [tool compose] | `GrowPanel` loop, stops in code |
| 7 | [model_2 match] r19+r21+r3 → r23 | `matchNodes` |
| 7 | [tool assign] → r24 | `assignAlignment` |
| 7 | [tool translate] → r25 | `MatchGallery` in `GrowPanel` |

Loop stop rule (P6, tool acts last → check in code): stop when a round yields no matches (revert to the
previous round's r19/r21), when the query cannot grow further, or after 4 rounds. All rounds are kept and shown.

## Open choices and defaults taken

- Stack: Node 20, Express + tsx backend, React 18 + Vite + TypeScript frontend, d3 for layout/scales.
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed),
  behind `server/llm.ts:callModel`. model_1 and model_2 are separate prompt configurations.
- Persistence: none for app state; model results cached on disk (`.cache/`) keyed by prompt hash, since no step is generative.
- Layout: single page, three columns (collection | query & matches | detail/filter/grow tabs).
- Process 1 runs on app load; P3 on "Search"; P7 runs automatically when the P6 loop ends.
