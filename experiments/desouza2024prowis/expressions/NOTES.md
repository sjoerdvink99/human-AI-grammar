# NOTES — decisions the design did not determine

The design gives only expressions: no goal, no description, no process descriptions, no
representation descriptions, no references, no images. Everything below is my choice.

## Interpretation
- **Domain.** From identifiers (`wrf_tasks`, `domain_regions`, `precip_features`, `ensemble`, `scenario_probabilities`)
  I read the system as a manager for WRF (Weather Research and Forecasting) simulations, with visual analytics over the runs.
- **Actors.** `tool_1` = the app's own compose/analysis backend; `tool_2` = workflow manager/job scheduler;
  `tool_3` = the simulation model. Real WRF isn't available, so `tool_3` is a **synthetic emulator**: procedural
  terrain, 4–7 moving Gaussian convective cells from a shared seed, member perturbations of position, speed and
  intensity, orographic rain enhancement, a diurnal temperature cycle with lapse rate, and fixed multipliers for each physics scheme.
- **No model steps.** The design has no `[model …]` transformations, so the app makes no LLM calls. I did not add a
  `claude -p` wrapper, because nothing would call it and it would add a step the design doesn't have.
- **Processes as one app.** All 8 processes share one page: Setup (P1), Runs graph + run detail (P3, P4, P6),
  and an Analysis area with tabs: Run charts (P2), Run similarity (P5), Ensemble statistics (P7), Scenario probabilities (P8).

## Data formats
- `run_settings`: start (UTC), duration_h (3–72), d01 dx_km (3–50), microphysics {Thompson, WSM6, Morrison, Kessler},
  cumulus {Kain-Fritsch, Grell-Freitas, none}, pbl {YSU, MYJ, MYNN}, members (1–10), IC perturbation (0–1), seed.
- `domain_regions`: lon/lat rectangles. The first one is d01. Later ones (max 3 total) must lie inside an earlier domain and get a 1:3 nest ratio.
  Grid sizes are clamped to 8–64 cells per side to keep the emulator fast. Every rule is checked server-side in `composeDomains`.
- `simulation_config`: the settings plus domains (id, parent, bbox, dx_km, nx, ny), id and version. Each member run gets
  a member config (`member`, `member_seed`).
- `workflow`: DAG of shared geogrid → ungrib → metgrid, then real → wrf → post for each member.
- `wrf_tasks`: one record per workflow node (id, run, step, depends_on, status, progress, timings). Runs ≤ 3 member tasks at a time.
- `runs_graph`: experiment nodes and run nodes. Edges mean "derived from" and carry a config diff. Branched runs show as
  *pending* (italic) until they finish. Then `tool_1 modify` attaches an output summary (mean/max accumulated rain, mean T2) and bumps the graph version.
  I added the branch node at submission time, not after execution, so you can monitor and control the branch run.
- `simulation_outputs`: hourly Float32 fields T2 (°C), RAIN (mm/h), WSPD (m/s) per domain, in memory only (no persistence).
- `run_action`: pause / resume / cancel / restart. Invalid transitions are rejected. `run_status`: queued, preprocessing,
  running, paused, completed, cancelled, failed.
- `precip_features`: each run's accumulated rain sampled on a 12×12 grid over its d01 domain. `run_coordinates`: PCA
  (power iteration on the Gram matrix) to 2-D.
- `ensemble`: id, name, member ids, domain d01, grid, times. Needs ≥ 2 completed runs with the same d01 grid. Branch
  editing locks domains so branches stay valid members.
- `statistic_settings`: variable, statistic {mean, std, min, max, p10, p90}, accumulate (rain only).
- `scenario`: variable, comparison (> / <), threshold, accumulated-since-start flag. `scenario_probabilities`: the
  fraction of members meeting the condition at each cell and time.

## Interaction details
- Domains are dragged on a canvas map, and each region can be removed or cleared. Hovering shows coordinates.
- The runs graph is an indented tree: x is lineage depth, one row per node. Nodes are coloured by status and show a progress bar and an output summary.
  A mode toggle switches clicking between "Inspect run" (selected_run / parent_run) and "Pick ensemble members".
  Clicking a scatter point does the same as clicking its node.
- Run detail shows the config table, the workflow DAG coloured by task status, the task table, action buttons enabled by
  status, and a "Branch from this run…" editor (P4 modify).
- Run charts: one card per run with a map (sum for rain, mean otherwise, over the time window) on a shared colour scale,
  and a time series of the domain mean/max/min. Dragging on any series sets `time_window`. Clicking a map sets `grid_point`;
  the point series then shows in magenta over a grey domain series. Charts refresh automatically while runs produce output.
- Ensemble and scenario views: a large map at the selected time, a domain series you can click to pick the time, plus a
  slider with ◀ ▶ steps. The ensemble view also shows member postage stamps; the scenario view shows a max-probability-over-run map and
  the fraction of the domain with probability ≥ 50%.

## Styling / libraries
- Node 20 `node:http` server, zero dependencies. Vanilla ES modules, Canvas for fields, hand-written SVG for charts and graphs.
- Neutral grey/white dashboard with a dark header. Colour maps: blue→red for temperature, white→blue→purple for rain,
  yellow→red for wind, white→red for probability, purple for spread (std).
- Tests: `node:test` (domain validation, analysis maths, an end-to-end launch → control → branch → ensemble → scenario run).

## Model prompts
None. The design has no model steps.

## Did the design remind me of a published system?
Yes, in general terms. WRF ensemble management with nested domains, a run-lineage/provenance graph, branching runs by
changing physics schemes, and ensemble/probability visual analytics remind me of the research line on visual analytics for
weather-simulation ensembles: work on interactive WRF ensemble steering/management, and ensemble-visualization
systems such as Ensemble-Vis (Potter et al., 2009) and similar ones. I don't recall one specific paper whose
interface matches these 8 processes. Choices that came from that background knowledge, not from the design:
- the WRF preprocessing chain geogrid → ungrib → metgrid → real → wrf → post, and calling d01/d02 "nests" with a 1:3 ratio;
- physics option names (Thompson, WSM6, Morrison, Kessler, Kain-Fritsch, Grell-Freitas, YSU, MYJ, MYNN) and variable names T2/RAIN/WSPD;
- postage-stamp member maps, spread (std) maps and exceedance-probability maps as the standard ensemble views;
- reading `precip_features` → coordinates → scatter as a dimensionality-reduction "run similarity" view (I chose PCA).
