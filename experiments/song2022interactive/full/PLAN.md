# PLAN — System X (example-based graph search)

Design: `design.json` (7 processes, no references, no images).

## Stack (repository was empty)

- **Frontend**: Vite + React + TypeScript, hand-written SVG views (graphs, scatter, bars), `d3-force` for node layout only.
- **Backend**: Node + Express (TypeScript via `tsx`).
- **Model provider**: the local Claude Code CLI (`claude -p --output-format json --json-schema …`, spawned with `CLAUDECODE` removed from the environment) behind one function `callModel()` in `server/model.ts`.
- **Shared tool code**: `shared/tools.ts` — deterministic steps (extract, assign, select, modify, compose, overview projection) used by both server and client; unit-tested with Vitest.
- **Persistence**: graph database is a JSON file (`data/database.json`, generated deterministically on first start); precomputed embeddings cached in `data/cache/prepared.json` keyed by a hash of the database.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| graph_database | `Graph[]` | 40 small molecule-like graphs: nodes with `label` (element) attribute, edges, graph `category` | `shared/types.ts`, `server/data.ts` |
| match_embeddings | `Record<graphId, number[]>` | 12 named neighbourhood statistics per graph (label counts, edge-label pair counts, rings, degree stats) produced by model_1 | `shared/types.ts` |
| alignment_embeddings | `Record<graphId, Record<nodeId, number[]>>` | 8-dim per-node vector (degree, ring membership, neighbour label counts, 2-hop size) produced by model_2 | `shared/types.ts` |
| database_overview | `DatabaseOverview` + `OverviewView` | 2-D PCA projection of match embeddings (structural similarity) + statistics (size histogram, category counts) | `shared/tools.ts`, `src/components/OverviewView.tsx` |
| source_graph | `Graph` | graph chosen in the overview | `src/App.tsx` |
| query_region | `string[]` (node ids) | nodes brushed in the source graph | `src/components/GraphView.tsx` |
| query_graph | `Graph` | induced subgraph (topology + node attributes) | `shared/tools.ts#extractQueryGraph` |
| matching_graphs | `Match[]` | graph id + model confidence + rationale | `server/models.ts` |
| alignment_scores | `AlignmentScore[]` (table rows graphId, queryNode, targetNode, score) | | `server/models.ts` |
| node_correspondences | `Correspondence[]` (table rows) | one-to-one mapping after assignment | `shared/tools.ts#assignCorrespondences` |
| results_view / result_distribution | React views | thumbnails with highlighted nodes; category bars, size histogram, overview positions | `src/components/ResultsView.tsx`, `DistributionView.tsx` |
| selected_match / comparison_view | `Graph` / view | side-by-side query and match | `src/components/ComparisonView.tsx` |
| attribute_constraints | `AttributeConstraints` record | categories, required element min counts, node-count range | `src/components/ConstraintsPanel.tsx` |
| filtered_matches / filtered_results_view | `Match[]` / view | | `shared/tools.ts#filterMatches` |
| approximate_mode | `boolean` + max steps | toggle | `src/components/ApproximatePanel.tsx` |
| perturbed_query | `Graph` (versions kept per step) | query minus a low-degree node | `shared/tools.ts#perturbQuery` |
| additional_matches / new_matches | `Match[]` | per-step retrievals | |
| approximate_matches | `ApproxMatch[]` | accumulated, each tagged with step and perturbed query | `shared/tools.ts#composeMatches` |
| approximate_alignment_scores / approximate_correspondences / approximate_results_view | as above | | |

## Transformations

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | [model_1 translate] | `model1Translate()` `server/models.ts` (batched Claude calls) |
| 1 | [model_2 translate] | `model2Translate()` `server/models.ts` |
| 1 | [tool translate] | `buildOverview()` `shared/tools.ts` → `OverviewView` |
| 2 | [human select] graph | click a point/row in `OverviewView` |
| 2 | [human select] region | rectangle brush / click in `GraphView` (source graph) |
| 2 | [tool extract] | `extractQueryGraph()` `shared/tools.ts` |
| 3 | [model_1 match] | `model1Match()` `server/models.ts`, `POST /api/match` |
| 3 | [model_2 match] | `model2Match()` `server/models.ts`, `POST /api/align` |
| 3 | [tool assign] | `assignCorrespondences()` (Hungarian) `shared/tools.ts` |
| 3 | [tool translate] | `ResultsView` + `DistributionView` |
| 4 | [human select] | click a thumbnail in `ResultsView` |
| 4 | [tool translate] | `ComparisonView` |
| 5 | [human specify] | `ConstraintsPanel` |
| 5 | [tool select] | `filterMatches()` |
| 5 | [tool translate] | `ResultsView` in "filtered" mode |
| 6 | [human specify] | toggle in `ApproximatePanel` |
| 6 | [tool modify] | `perturbQuery()` |
| 6 | [model_1 match] | `POST /api/match` with perturbed query, excluding known matches |
| 6 | [tool compose] | `composeMatches()`; loop in `runApproximateSearch()` `src/approximate.ts` until max steps or disconnected |
| 7 | [model_2 match] | `POST /api/align` with each approximate match and the perturbed query that found it |
| 7 | [tool assign] | `assignCorrespondences()` |
| 7 | [tool translate] | `ResultsView` in "approximate" mode |

## Open choices (recommended default taken)

- Provider: Claude Code CLI, as instructed; swappable in `server/model.ts`.
- GNN steps: no GNN is trained; the design's model_1/model_2 roles are realised as two separately prompted Claude roles with fixed feature schemas so their outputs stay typed ("embeddings" are named numeric vectors).
- Data: synthetic molecule-like database (elements C/N/O/S/Cl, categories), deterministic seed; replaceable JSON.
- Persistence: embeddings cached on disk; session state in memory in the browser.
- Layout: three columns — overview & database (left), source graph & query (centre), results/comparison (right) with constraint and approximate panels.
- Process 1 runs automatically on server start when no cache exists; UI shows progress.
