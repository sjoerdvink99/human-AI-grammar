# PLAN — System X (graph query-by-example with model matching)

The design has no goal, description, representation descriptions, references or images.
Read from the expressions alone: a database of graphs is embedded once by two models
(graph-level "match" embeddings and node-level "alignment" embeddings). A user picks a
graph, lassos a region of it, and that region becomes a query graph. Model 1 finds graphs
containing the query, model 2 scores node-to-node alignments, a tool solves the assignment,
and results are visualised. Users can open a side-by-side comparison, filter by attributes,
and ask for approximate matches (iterative query perturbation).

## Stack (repository was empty)
- TypeScript everywhere. Backend: Node + Express (`server/`), run with `tsx`.
- Frontend: Vite + React (`client/`), SVG rendering, `d3-force` for layouts only.
- Shared pure tools in `shared/` (used by server and client, unit-tested with Vitest).
- Model provider: `server/llm.ts → callModel()` spawns `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment. Swap provider by replacing this one function.
- Persistence: preprocessing results cached to `server/cache/*.json`; everything else in memory.

## Representations (inferred content — design gives none)

| id | type | contents | file |
|---|---|---|---|
| graph_database | `Graph[]` | 40 synthetic scene graphs (image regions → nodes with label + area; adjacency → edges; graph attribute `scene`) | shared/types.ts, server/dataset.ts |
| match_embeddings | `MatchEmbedding[]` | per graph, a 10-d vector over named semantic/structural axes, produced by model_1 | shared/types.ts |
| alignment_embeddings | `AlignmentEmbedding[]` | per node, an 8-d vector over named node-role axes, produced by model_2 | shared/types.ts |
| database_overview | `OverviewPoint[]` → scatter | PCA projection of match embeddings, coloured by scene | shared/pca.ts, client/OverviewView.tsx |
| source_graph | `Graph` | the graph the user picked | client/App.tsx |
| query_region | `Point[]` polygon | lasso polygon drawn over the source graph | client/SourceGraphView.tsx |
| query_graph | `QueryGraph` | induced subgraph of nodes inside the lasso | shared/extract.ts |
| matching_graphs | `Match[]` | graphs model_1 judges to contain the query, with confidence | server/pipeline.ts |
| alignment_scores | `AlignmentScore[]` table | (graph, query node, target node, score) rows from model_2 | server/pipeline.ts |
| node_correspondences | `Correspondence[]` table | one-to-one assignment from Hungarian algorithm | shared/hungarian.ts |
| results_view | grid of thumbnails | matches with corresponded nodes highlighted | client/ResultsGrid.tsx |
| result_distribution | bar charts | matches by scene and by size | client/DistributionView.tsx |
| selected_match | `Graph` | match clicked in the results view | client/App.tsx |
| comparison_view | side-by-side view + table | query vs match, colour-linked correspondences | client/ComparisonView.tsx |
| attribute_constraints | `AttributeConstraints` record | scenes, node-count range, required labels, min matched-node area | shared/filter.ts |
| filtered_matches | `Match[]` | matches passing constraints | shared/filter.ts |
| filtered_results_view | grid | same grid over filtered matches | client/ResultsGrid.tsx |
| approximate_mode | `'drop_edge' \| 'drop_node' \| 'relax_label'` | perturbation type chosen with toggle buttons | shared/perturb.ts |
| perturbed_query (v1, v2…) | `QueryGraph[]` | cumulative relaxations of the query; every version kept | shared/perturb.ts |
| additional_matches / new_matches | `Match[]` | model_1 matches for a perturbed query | server/pipeline.ts |
| approximate_matches | `Match[]` | union of earlier matches and new ones (tool compose) | shared/perturb.ts |
| approximate_alignment_scores / approximate_correspondences | tables | as above, vs the final perturbed query | server/pipeline.ts |
| approximate_results_view | grid | approximate matches, new ones flagged | client/ResultsGrid.tsx |

## Transformations

| process | step | code |
|---|---|---|
| P1 | [model_1 translate] graph → match embedding | server/pipeline.ts `model1Translate` |
| P1 | [model_2 translate] nodes → alignment embeddings | server/pipeline.ts `model2Translate` |
| P1 | [tool translate] embeddings → overview | shared/pca.ts `buildDatabaseOverview` |
| P2 | [human select] source graph | click a point in OverviewView / list |
| P2 | [human select] query region | lasso in SourceGraphView |
| P2 | [tool extract] | shared/extract.ts `extractQueryGraph` |
| P3 | [model_1 match] | server/pipeline.ts `model1Match` |
| P3 | [model_2 match] | server/pipeline.ts `model2Match` |
| P3 | [tool assign] | shared/hungarian.ts `assignCorrespondences` |
| P3 | [tool translate] | shared/views.ts `buildResultsView`, `buildResultDistribution` |
| P4 | [human select] match | click a thumbnail |
| P4 | [tool translate] | shared/views.ts `buildComparisonView` |
| P5 | [human specify] constraints | client/FilterPanel.tsx |
| P5 | [tool select] | shared/filter.ts `selectMatches` |
| P5 | [tool translate] | shared/views.ts `buildResultsView` |
| P6 | [human specify] approximate mode | client/ApproximatePanel.tsx |
| P6 | [tool modify] | shared/perturb.ts `perturbQuery` |
| P6 | [model_1 match] | server/pipeline.ts `model1Match` (same role/prompt) |
| P6 | [tool compose] + loop | shared/perturb.ts `composeMatches`, loop in server/pipeline.ts `approximateSearch` |
| P7 | [model_2 match] / [tool assign] / [tool translate] | same functions as P3 |

## Open choices and defaults taken
- Dataset: synthetic, seeded scene graphs (no data supplied by the design).
- Loop stop for P6: stop after 3 rounds, when ≥ 8 new matches found, or when the query would drop below 2 nodes.
- Model: Claude CLI default model, overridable via `CLAUDE_MODEL`.
- Layout: single page, left column (overview + source graph + query), right column (results, distribution, comparison, filters, approximate).
- No steps added beyond the design.
