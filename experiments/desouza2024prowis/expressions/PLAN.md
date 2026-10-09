# PLAN — System X (WRF ensemble run manager and visual analytics)

The design has 8 processes, no goal/description, no representation descriptions, no references, no images.
All actors are `human` or `tool_1..3`; **there are no model steps**, so no LLM call is needed.
Reading of the identifiers (`wrf_tasks`, `precip_features`, `domain_map`, `ensemble`, `scenario_probabilities`):
a system to configure and launch WRF-style numerical weather simulations over map-drawn domains,
manage the runs as a lineage graph (branching new runs from old ones), and analyse single runs, run
similarity, ensembles and scenario probabilities.

Tool roles (inferred):
- `tool_1` — the application's own analysis/compose backend (Node).
- `tool_2` — a workflow manager / job scheduler (task queue, run control).
- `tool_3` — the simulation engine. Real WRF is not available, so `tool_3` is a deterministic
  synthetic WRF emulator (terrain + moving convective cells + diurnal cycle + physics-scheme factors).

## Stack (default chosen)
Node 20, zero dependencies: `node:http` server, in-memory state, vanilla JS front end with Canvas/SVG.
Tests with `node:test`. Run: `npm start` → http://localhost:5173.

## Representations

| id | type | contents | file |
|---|---|---|---|
| domain_map | visual | procedural terrain/coastline basemap over a fictional region, drawn on canvas | server/terrain.js, public/app.js |
| run_settings | instruction record | start time, duration, dx, physics schemes, members, perturbation | public/index.html form |
| domain_regions | selection spatial * | rectangles dragged on the map (d01 + nested d02..) | public/app.js |
| simulation_config | instruction record (versions 1,2) | experiment config: settings + domains with grid sizes | server/compose.js |
| workflow | artifact graph | DAG geogrid→ungrib→metgrid→real→wrf→post per member | server/workflow.js |
| wrf_tasks | instruction record * | scheduler job records (id, run, step, deps, status, progress) | server/scheduler.js |
| runs_graph | artifact graph (v1, v2) | experiment + run nodes, derived-from edges with config diffs | server/compose.js |
| simulation_outputs | artifact numeric * | per run/domain/hour fields T2, RAIN, WSPD | server/wrfsim.js |
| field_data | tabular | frames of one variable for each run | server/analysis.js |
| field_statistics | tabular | per run/time mean/min/max | server/analysis.js |
| display_settings | instruction record | variable, domain, statistic line | public/app.js |
| run_charts | visual * (v1–3) | one card per run: map + time series | public/app.js, public/charts.js |
| time_window | selection numeric | brushed [t0,t1] | public/charts.js |
| grid_point | selection spatial | clicked lon/lat | public/charts.js |
| selected_run | selection graph | one node in runs graph | public/app.js |
| run_action | instruction categorical | pause/resume/cancel/restart | public/app.js |
| run_status | artifact categorical | queued/preprocessing/running/paused/completed/cancelled | server/scheduler.js |
| parent_run | selection graph | node chosen to branch from | public/app.js |
| precip_features | numeric * | accumulated-precip vector per run (resampled 12×12 + hourly totals) | server/analysis.js |
| run_coordinates | numeric * | PCA 2-D coordinates per run | server/analysis.js |
| run_scatter | visual (v1,2) | scatter plot of runs | public/charts.js |
| color_setting | instruction categorical | colour by experiment/microphysics/cumulus/pbl/total precip/status | public/app.js |
| ensemble_members | selection graph * | multi-selected run nodes | public/app.js |
| ensemble | artifact record | id, name, members, domain, grid, times | server/analysis.js |
| ensemble_fields | tabular | member frames for a variable | server/analysis.js |
| statistic_settings | instruction record | variable, statistic, accumulate | public/app.js |
| ensemble_statistics | tabular | per-time statistic maps + domain series | server/analysis.js |
| ensemble_views | visual * (v1,2) | statistic map, series with time cursor, member stamps | public/app.js |
| scenario | instruction record | variable, comparison, threshold, accumulated? | public/app.js |
| scenario_probabilities | tabular | per-time probability maps | server/analysis.js |
| scenario_views | visual * (v1,2) | probability map at t, max-probability map, area series | public/app.js |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| P1 | human specify run_settings | settings form |
| P1 | human select domain_regions | drag rectangles on map canvas |
| P1 | tool_1 compose simulation_config | `composeConfig` server/compose.js |
| P1 | tool_1 translate workflow | `translateWorkflow` server/workflow.js |
| P1 | tool_2 delegate wrf_tasks | `Scheduler.delegate` server/scheduler.js |
| P1 | tool_1 compose runs_graph | `RunsGraph.addExperiment` server/compose.js |
| P1 | tool_3 execute outputs | `WrfSim` server/wrfsim.js via scheduler |
| P2 | tool_1 extract / execute | `extractField`, `fieldStatistics` |
| P2 | human specify display_settings → translate | display controls → `renderRunCharts` |
| P2 | human select time_window → translate | brush on series → window maps (`windowAggregate`) |
| P2 | human select grid_point → translate | click on map → point series (`pointSeries`) |
| P3 | human select run → specify action → tool_2 execute | runs graph click / chart header click; action buttons → `Scheduler.control` |
| P4 | select parent → modify config → translate → delegate → execute → tool_1 modify graph | "Branch" editor → POST /api/runs/:id/branch |
| P5 | extract features → PCA → scatter → colour setting → recolour | `precipFeatures`, `pca2`, `renderScatter` |
| P6 | select members → compose ensemble | multi-select mode in runs graph → `composeEnsemble` |
| P7 | extract → stat settings → execute → views → select time → views | `ensembleFields`, `ensembleStatistics`, ensemble tab |
| P8 | scenario → execute → views → select time → views | `scenarioProbabilities`, scenario tab |

## Open choices (defaults taken)
- Provider: no model steps, so none. Persistence: in-memory only. Layout: two-row dashboard
  (Setup | Runs) over a tabbed Analysis area. Simulation: synthetic emulator, 1-hourly output.
