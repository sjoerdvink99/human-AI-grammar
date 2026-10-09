# PLAN — System X (weather-simulation visual analytics)

Design: `design.json` (8 processes, no references, no images). Every transformation is performed by
`tool_1` (this application), `tool_2` (workflow manager) or `tool_3` (numerical weather model) or a human.
**There are no model (LLM) steps in the design**, so no prompt is sent anywhere; a swappable
`callModel()` provider function (Claude Code CLI) is still provided in `server/model.js` as requested, but no
design step uses it.

A real WRF installation is not available, so `tool_3` is a **synthetic, deterministic numerical weather
model** that writes hourly output files over time with the same structure a real run would (per domain,
per output hour). It is isolated in `server/tool3/` so a real model wrapper can replace it.

## Stack (repository was empty)

- Backend: Node 20, ES modules, built-in `http` only (no dependencies). Persistence: `data/state.json` + output
  files under `data/runs/<runId>/<domain>/hour_XXX.json`.
- Frontend: plain HTML/CSS/ES modules served statically; charts drawn with canvas/SVG by small in-house helpers
  (no CDN, works offline).
- Tests: `node --test`.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| domain_map | visual (canvas) | equirectangular map of the working region with terrain/coastline | `public/js/setup.js`, `shared/terrain.js` |
| run_settings | record | start, duration h, ICBC source, outer resolution km, microphysics, cumulus, PBL | `public/js/setup.js` form → `server/tool1/config.js` |
| domain_regions | spatial* | up to 3 nested rectangles (d01 ⊃ d02 ⊃ d03) drawn on the map | `public/js/setup.js` |
| simulation_config | record | validated settings + domains with grid sizes, id, parent | `server/tool1/config.js` `composeSimulationConfig` |
| workflow | graph | task DAG geogrid → ungrib → metgrid → real → wrf (with reuse marks) | `server/tool1/config.js` `translateToWorkflow` |
| wrf_tasks | record* | scheduled tasks with status, timings | `server/tool2/workflowManager.js` |
| runs_graph | graph | nodes = runs (status, progress), edges = parent→child | `server/store.js`, `public/js/runsGraph.js` |
| simulation_outputs | numeric* | hourly output files (T2, PRECIP, WSPD10, RH2, SLP grids) | `server/tool3/weatherModel.js` |
| field_data | tabular | (time × cell) values of one variable of one domain | `server/tool1/extract.js` `extractFieldData` |
| field_statistics | tabular | spatial aggregate per time, temporal aggregate per cell, point series | `server/tool1/extract.js` `computeFieldStatistics` |
| display_settings | record | variable, domain, spatial aggregation, temporal aggregation | `public/js/runView.js` |
| run_charts | visual* | time chart + map, linked | `public/js/runView.js` |
| time_window | selection numeric | brushed [t0,t1] in the time chart | `public/js/runView.js` |
| grid_point | selection spatial | clicked map cell (i,j) | `public/js/runView.js` |
| selected_run | selection graph | run picked in runs graph | `public/js/app.js` state |
| run_action | categorical | abort / restart | `public/js/runsGraph.js` buttons |
| run_status | categorical | queued/preprocessing/running/completed/failed/aborted | `server/tool2/workflowManager.js` |
| parent_run | selection graph | run used as derivation basis | `public/js/setup.js` (derive mode) |
| precip_features | numeric* | 9 precipitation statistics per run | `server/tool1/compare.js` |
| run_coordinates | numeric* | PCA 2-D positions | `server/tool1/compare.js` |
| run_scatter | visual | scatter plot | `public/js/compare.js` |
| color_setting | categorical | ICBC / microphysics / cumulus / PBL / resolution / status | `public/js/compare.js` |
| ensemble_members | selection graph* | runs ticked in the runs graph | `public/js/runsGraph.js` |
| ensemble | record | {id, name, members[], created} | `server/tool1/ensemble.js` |
| ensemble_fields | tabular | members' d01 fields regridded to a common grid and common valid times | `server/tool1/ensemble.js` |
| statistic_settings | record | variable + statistic (mean, median, std, min, max, range) | `public/js/ensemble.js` |
| ensemble_statistics | tabular | statistic per (time, cell) | `server/tool1/ensemble.js` |
| ensemble_views | visual* | heat matrices (member×time, latitude×time) + map | `public/js/ensemble.js` |
| ensemble_time | selection numeric | brushed time interval in heat matrix | `public/js/ensemble.js` |
| scenario | record | variable, operator, threshold, accumulation window, time window | `public/js/ensemble.js` |
| scenario_probabilities | tabular | fraction of members meeting the scenario per (time, cell) | `server/tool1/ensemble.js` |
| scenario_views | visual* | probability heat matrix + maps | `public/js/ensemble.js` |
| scenario_time | selection numeric | clicked time column | `public/js/ensemble.js` |

## Transformations (process order)

| process | step | implementation |
| --- | --- | --- |
| 1 | human specify run_settings | Setup view form |
| 1 | human select domain_regions | drag rectangles on domain map |
| 1 | tool_1 compose simulation_config | `composeSimulationConfig` (validation: nesting, grid size) |
| 1 | tool_1 translate workflow | `translateToWorkflow` |
| 1 | tool_2 delegate wrf_tasks | `WorkflowManager.submit` |
| 1 | tool_1 compose runs_graph | `store.addRun` |
| 1 | tool_3 execute outputs | `weatherModel.runForecast` (called by the wrf task) |
| 2 | tool_1 extract field_data | `extractFieldData` (reads files, never touches running task) |
| 2 | tool_1 execute field_statistics | `computeFieldStatistics` |
| 2 | human specify display_settings | Run view controls |
| 2 | tool_1 translate run_charts | `renderRunCharts` |
| 2 | human select time_window → translate | brush on time chart → map re-aggregated |
| 2 | human select grid_point → translate | click map → time chart shows point series |
| 3 | human select selected_run | click node in runs graph |
| 3 | human specify run_action | Abort / Restart buttons |
| 3 | tool_2 execute run_status | `WorkflowManager.abort / restart` |
| 4 | human select parent_run | "Derive child" on selected node |
| 4 | human modify simulation_config_2 | Setup form prefilled from parent |
| 4 | tool_1 translate workflow_2 | `translateToWorkflow(config, parent)` marks reusable preprocessing |
| 4 | tool_2 delegate / tool_3 execute | as in process 1 |
| 4 | tool_1 modify runs_graph_2 | parent→child edge |
| 5 | tool_1 extract precip_features | `precipFeatures` |
| 5 | tool_1 translate run_coordinates | `pca2d` |
| 5 | tool_1 translate run_scatter | Compare view scatter |
| 5 | human specify color_setting → translate | colour-by menu |
| 6 | human select ensemble_members | checkboxes in runs graph |
| 6 | tool_1 compose ensemble | `POST /api/ensembles` |
| 7 | tool_1 extract ensemble_fields | `buildEnsembleFields` |
| 7 | human specify statistic_settings | Ensemble view controls |
| 7 | tool_1 execute ensemble_statistics | `ensembleStatistics` |
| 7 | tool_1 translate ensemble_views | heat matrices + map |
| 7 | human select ensemble_time → translate | brush time axis of heat matrix → map |
| 8 | human specify scenario | scenario form |
| 8 | tool_1 execute scenario_probabilities | `scenarioProbabilities` |
| 8 | tool_1 translate scenario_views | heat matrix + maps |
| 8 | human select scenario_time → translate | click time column → map at that time |

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: none needed (no model steps); `callModel` via `claude -p --output-format json` provided.
- tool_3: synthetic deterministic model (no WRF available). tool_2: in-process workflow manager.
- Persistence: JSON file + output files on disk.
- Layout: left sidebar = runs overview graph + run controls; main area tabs Setup / Run / Compare / Ensemble.
