# System X — example-based graph search

![Screenshot of the rebuilt app](screenshot.webp)

An interactive visual analytics app for searching a graph database with subgraph patterns
brushed from example graphs. Implements the Human-AI grammar design in `design.json`
(plan in `PLAN.md`, undetermined decisions in `NOTES.md`).

## Run

```bash
npm install
npm run dev          # API on :3001 (tsx) + Vite UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. Every model step calls
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment
(`server/model.ts#callModel`, the single provider boundary). Optional env: `CLAUDE_MODEL`
(e.g. `haiku`), `MODEL_CONCURRENCY` (default 4), `CLAUDE_BIN`, `PORT`.

On first start the server generates `data/database.json` (40 molecule-like graphs) and runs
process 1, caching embeddings in `data/cache/prepared.json` (~1–2 min). Delete the cache or press
"recompute" to redo it. Replace `data/database.json` with your own graphs
(`{id, category, nodes:[{id,label}], edges:[{source,target}]}`) to search another database.

Checks: `npm run typecheck`, `npm test` (tool steps), `node scripts/smoke.mjs` (headless UI
walkthrough of all processes against a running production server; writes `docs/*.png`).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Prepare graph database | `[model_1 translate]` graph_database → match_embeddings | `server/models.ts#model1Translate` |
| | `[model_2 translate]` → alignment_embeddings | `server/models.ts#model2Translate` |
| | `[tool translate]` → database_overview | `shared/tools.ts#buildOverview`, `src/components/OverviewView.tsx` |
| 2 Construct example-based query | `[human select]` source_graph | click scatter point / thumbnail in `OverviewView` |
| | `[human select]` query_region | rectangle brush / node click in `src/components/GraphView.tsx` |
| | `[tool extract]` → query_graph | `shared/tools.ts#extractQueryGraph` (used in `src/App.tsx`) |
| 3 Retrieve and visualize | `[model_1 match]` → matching_graphs | `server/models.ts#model1Match`, `POST /api/match` |
| | `[model_2 match]` → alignment_scores | `server/models.ts#model2Match`, `POST /api/align` |
| | `[tool assign]` → node_correspondences | `shared/tools.ts#assignCorrespondences` (Hungarian) |
| | `[tool translate]` → results_view + result_distribution | `src/components/ResultsView.tsx`, `DistributionView.tsx` |
| 4 Inspect and compare | `[human select]` selected_match | click a result card |
| | `[tool translate]` → comparison_view | `src/components/ComparisonView.tsx` |
| 5 Refine with constraints | `[human specify]` attribute_constraints | `src/components/ConstraintsPanel.tsx` |
| | `[tool select]` → filtered_matches | `shared/tools.ts#filterMatches` |
| | `[tool translate]` → filtered_results_view | "Filtered" tab of `ResultsView` |
| 6 Approximate matches | `[human specify]` approximate_mode | toggle in `src/components/ApproximatePanel.tsx` |
| | `[tool modify]` → perturbed_query | `shared/tools.ts#perturbQuery` |
| | `[model_1 match]` → additional/new matches | `POST /api/match` with `exclude` |
| | `[tool compose]` → approximate_matches; loop | `shared/tools.ts#composeMatches`, `src/approximate.ts#runApproximateSearch` |
| 7 Visualize approximate results | `[model_2 match]` → approximate_alignment_scores | `POST /api/align` (each match with the perturbed query that found it) |
| | `[tool assign]` → approximate_correspondences | `assignCorrespondences` |
| | `[tool translate]` → approximate_results_view | "Approximate" tab of `ResultsView` |
