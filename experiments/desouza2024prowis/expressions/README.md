# System X — simulation run manager with ensemble analytics

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 8 processes). It lets you configure WRF-style
weather simulations on map-drawn domains, launch and control them through a workflow manager,
branch new runs from existing ones in a runs graph, and analyse runs, run similarity, ensembles and
scenario probabilities.

```bash
npm start          # http://localhost:5173  (Node ≥ 20, no dependencies)
npm test           # node:test unit + end-to-end tests
npm run check      # syntax check of all sources
```

The real WRF model is not available, so `tool_3` is a deterministic synthetic emulator
(`server/wrfsim.js`). The design has **no model (AI) steps**; every step is human or tool.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `domain_map_1` | `server/terrain.js` `basemap`, `public/app.js` `drawDomainMap` |
| 1 | `[human specify]` run_settings | `#run-settings` form (`public/index.html`) |
| 1 | `[human select]` domain_regions* | drag rectangles, `initDomainMap` (`public/app.js`) |
| 1 | `[tool_1 compose]` simulation_config | `composeConfig` (`server/compose.js`) |
| 1 | `[tool_1 translate]` workflow | `translateWorkflow` (`server/workflow.js`) |
| 1 | `[tool_2 delegate]` wrf_tasks* | `Scheduler.delegate` (`server/scheduler.js`) |
| 1 | `[tool_1 compose]` runs_graph | `RunsGraph.addExperiment` (`server/compose.js`) |
| 1 | `[tool_3 execute]` simulation_outputs* | `WrfSim.geogrid/real/step` driven by `Scheduler.tick` |
| 2 | `[tool_1 extract]` field_data | `extractField` (`server/analysis.js`) |
| 2 | `[tool_1 execute]` field_statistics | `fieldStatistics` |
| 2 | `[human specify]` display_settings → `[tool_1 translate]` run_charts* | `#display-settings`, `renderCharts` |
| 2 | `[human select]` time_window → translate | brush in `lineChart` (`public/charts.js`), `windowAggregate` |
| 2 | `[human select]` grid_point → translate | click on a card map, `pointSeries` |
| 3 | `[human select]` selected_run | click a runs-graph node or a run-chart title, `pickRun` |
| 3 | `[human specify]` run_action → `[tool_2 execute]` run_status | action buttons, `Scheduler.control` |
| 4 | `[human select]` parent_run, `[human modify]` simulation_config_2 | “Branch from this run…”, `renderBranch`, `modifyConfig` |
| 4 | translate → delegate → execute | `branchRun` (`server/index.js`) |
| 4 | `[tool_1 modify]` runs_graph_2 | `RunsGraph.attachOutputs` on run completion |
| 5 | extract precip_features → translate run_coordinates | `precipFeatures`, `pca2` |
| 5 | translate run_scatter, `[human specify]` color_setting → recolour | `renderSimilarity`, `#color-setting` |
| 6 | `[human select]` ensemble_members* → `[tool_1 compose]` ensemble | “Pick ensemble members” mode, `composeEnsemble` |
| 7 | extract ensemble_fields, specify statistic_settings, execute statistics | `ensembleFields`, `#statistic-settings`, `ensembleStatistics` |
| 7 | translate ensemble_views*, select ensemble_time → views | `renderEnsembleViews` (series click / slider) |
| 8 | specify scenario → execute scenario_probabilities | `#scenario-form`, `scenarioProbabilities` |
| 8 | translate scenario_views*, select scenario_time → views | `renderScenarioViews` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
