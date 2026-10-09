# System X — query graphs by example

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of `design.json` (Human-AI grammar). A database of scene graphs is embedded by two
models; a user lassos part of a graph to form a query; model 1 finds graphs that contain it,
model 2 aligns their nodes, and the results can be compared, filtered, and relaxed into
approximate matches.

## Run

```bash
npm install
npm run dev        # server on :3001 + Vite on http://localhost:5173
# or
npm run build && npm start   # http://localhost:3001
npm test           # unit tests of the deterministic tool steps
```

Requires the `claude` CLI on `PATH`. All model steps go through `callModel()` in
`server/llm.ts` (`claude -p --output-format json`, `CLAUDECODE` removed from the env).
Optional env: `CLAUDE_MODEL` (passed as `--model`), `MODEL_CONCURRENCY` (default 4), `PORT`.
On first start, Process 1 embeds the database (~1 minute); results are cached in `server/cache/`
(delete those files to re-embed).

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[model_1 translate]` graph_database → match_embeddings | `server/pipeline.ts` `model1Translate` |
| 1 | `[model_2 translate]` → alignment_embeddings | `server/pipeline.ts` `model2Translate` |
| 1 | `[tool translate]` → database_overview | `shared/pca.ts` `buildDatabaseOverview`, rendered by `client/OverviewView.tsx` |
| 2 | `[human select]` source_graph | click in `client/OverviewView.tsx` (or the dropdown) |
| 2 | `[human select]` query_region | lasso in `client/GraphView.tsx` (`onLasso`), `App.tsx` `onLasso` |
| 2 | `[tool extract]` → query_graph | `shared/extract.ts` `extractQueryGraph` |
| 3 | `[model_1 match]` → matching_graphs | `server/pipeline.ts` `model1Match` (`POST /api/search`) |
| 3 | `[model_2 match]` → alignment_scores | `server/pipeline.ts` `model2Match` |
| 3 | `[tool assign]` → node_correspondences | `shared/hungarian.ts` `assignCorrespondences` |
| 3 | `[tool translate]` → results_view + result_distribution | `shared/views.ts` `buildResultsView`, `buildResultDistribution`; `client/ResultsGrid.tsx`, `client/DistributionView.tsx` |
| 4 | `[human select]` selected_match | click a card in `client/ResultsGrid.tsx` |
| 4 | `[tool translate]` → comparison_view | `shared/views.ts` `buildComparisonView`; `client/ComparisonView.tsx` |
| 5 | `[human specify]` attribute_constraints | `client/FilterPanel.tsx` |
| 5 | `[tool select]` → filtered_matches | `shared/filter.ts` `selectMatches` |
| 5 | `[tool translate]` → filtered_results_view | `buildResultsView` → "Filtered" tab |
| 6 | `[human specify]` approximate_mode | `client/ApproximatePanel.tsx` |
| 6 | `[tool modify]` → perturbed_query_n | `shared/perturb.ts` `perturbQuery` |
| 6 | `[model_1 match]` → additional/new_matches | `model1Match` (same model role) |
| 6 | `[tool compose]` → approximate_matches, loop | `shared/perturb.ts` `composeMatches`; loop in `server/pipeline.ts` `approximateSearch` (`POST /api/approximate`) |
| 7 | `[model_2 match]` + `[tool assign]` | `alignAndAssign` (`POST /api/approximate/align`), started automatically after Process 6 |
| 7 | `[tool translate]` → approximate_results_view | `buildResultsView` → "Approximate" tab |
