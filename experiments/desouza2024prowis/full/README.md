# System X — weather simulation setup, monitoring and ensemble analytics

![Screenshot of the rebuilt app](screenshot.webp)

A web-based visual analytics system for configuring, executing, monitoring and comparing numerical weather
model simulations, built from the Human-AI grammar design in `design.json`.

```bash
npm start            # http://localhost:5173  (no dependencies; Node ≥ 18)
npm test             # unit + end-to-end API tests
npm run check        # syntax check of every source file
```

Environment variables: `PORT` (5173), `MS_PER_HOUR` (600, wall-clock ms per simulated forecast hour),
`MS_PER_PREP_STEP` (800, ms per preprocessing task), `FAIL_PROB` (0.15, chance that a fresh run hits a
simulated numerical failure so the restart action can be exercised; set to 0 to disable).
State is kept in `data/` (delete it to start over).

**Important:** no real WRF installation is available, so `tool_3` (the numerical weather model) is a synthetic,
deterministic model (`server/tool3/weatherModel.js`) that writes hourly per-domain output files exactly the way
the rest of the system expects. Replace `runForecast()` to drive a real model.

## Using it

1. **Setup** — drag on the map to draw d01, then up to two nested domains; fill in run settings; *Launch*.
2. **Runs overview** (left) — the derivation tree of all runs, coloured by status with a progress ring. Click a run
   to select it; *Abort* / *Restart* / *Derive child…* / *Explore*. Tick boxes to assemble an ensemble.
3. **Run** — live time chart + map of the selected run. Drag on the chart to choose a time window (map
   re-aggregates); click the map to plot that location's series.
4. **Compare** — runs projected by PCA of nine precipitation statistics; colour by ICBC, physics, resolution,
   status or lineage.
5. **Ensemble** — member×time and latitude×time heat matrices of a statistic over members, brushing a time window
   updates the map; below, scenario probabilities (threshold, accumulation, time window) with clickable times.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Configure and launch | `[human specify]` run_settings | `public/js/setup.js` form (`readSettings`) |
| | `[human select]` domain_regions | `public/js/setup.js` map drag handlers |
| | `[tool_1 compose]` simulation_config | `server/tool1/config.js` `composeSimulationConfig` |
| | `[tool_1 translate]` workflow | `server/tool1/config.js` `translateToWorkflow` |
| | `[tool_2 delegate]` wrf_tasks | `server/tool2/workflowManager.js` `delegate` |
| | `[tool_1 compose]` runs_graph | `server/store.js` `addRun` / `runsGraph` |
| | `[tool_3 execute]` simulation_outputs | `server/tool3/weatherModel.js` `runForecast` (started by `WorkflowManager._execute`) |
| 2 Explore a run at runtime | `[tool_1 extract]` field_data | `server/tool1/extract.js` `extractFieldData` |
| | `[tool_1 execute]` field_statistics | `server/tool1/extract.js` `computeFieldStatistics` |
| | `[human specify]` display_settings | `public/js/runView.js` controls |
| | `[tool_1 translate]` run_charts | `public/js/runView.js` `render` |
| | `[human select]` time_window → translate | chart brush (`lineChart` `onBrush`) |
| | `[human select]` grid_point → translate | map click (`cellAt`) |
| 3 Control a run | `[human select]` selected_run | `public/js/runsGraph.js` node click → `selectRun` |
| | `[human specify]` run_action | Abort / Restart buttons in `renderDetails` |
| | `[tool_2 execute]` run_status | `WorkflowManager.execute` |
| 4 Derive a child | `[human select]` parent_run | *Derive child…* → `setup.js` `setParent` |
| | `[human modify]` simulation_config_2 | prefilled Setup form, changed fields highlighted |
| | `[tool_1 translate]` workflow_2 | `translateToWorkflow(config, candidates)` — reuse of preprocessing |
| | `[tool_2 delegate]`, `[tool_3 execute]` | as in process 1 |
| | `[tool_1 modify]` runs_graph_2 | `parentId` → edge in `Store.runsGraph` |
| 5 Compare runs | `[tool_1 extract]` precip_features | `server/tool1/compare.js` `precipFeatures` |
| | `[tool_1 translate]` run_coordinates | `pca2d` |
| | `[tool_1 translate]` run_scatter | `public/js/compare.js` `render` → `scatter` |
| | `[human specify]` color_setting → translate | *Colour runs by* menu |
| 6 Assemble an ensemble | `[human select]` ensemble_members | tick boxes in runs graph |
| | `[tool_1 compose]` ensemble | `server/tool1/ensemble.js` `composeEnsemble` |
| 7 Ensemble statistics | `[tool_1 extract]` ensemble_fields | `buildEnsembleFields` |
| | `[human specify]` statistic_settings | Ensemble view controls |
| | `[tool_1 execute]` ensemble_statistics | `ensembleStatistics` |
| | `[tool_1 translate]` ensemble_views | `public/js/ensemble.js` `computeStats` (heat matrices + map) |
| | `[human select]` ensemble_time → translate | brush on either heat matrix |
| 8 Scenario probabilities | `[human specify]` scenario | scenario form |
| | `[tool_1 execute]` scenario_probabilities | `scenarioProbabilities` |
| | `[tool_1 translate]` scenario_views | `computeScenario` (heat matrices + maps) |
| | `[human select]` scenario_time → translate | click a heat-matrix column |

There are no model (LLM) steps in the design. `server/model.js` exposes a single swappable `callModel()`
(Claude Code CLI) for future model steps; nothing calls it.

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
Screenshots of a walkthrough are in `docs/screenshots/`.
