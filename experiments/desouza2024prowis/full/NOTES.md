# NOTES — decisions the design did not determine

The design fixes the eight processes, their steps and actors, and one-line descriptions of each
representation. It has no references and no images. Everything below was my choice.

## Architecture and libraries
- **Stack:** Node 20 with built-in `http` and no npm dependencies. The frontend is plain HTML/CSS/ES modules, and all charts are hand-written canvas/SVG helpers (`public/js/charts.js`). There is no CDN, so it runs offline. Tests use `node --test`. Because there is no build step or type checker, `npm run check` runs `node --check` on every file.
- **Actors:** tool_1 = this app (the HTTP API in `server/index.js` plus the browser UI). tool_2 = an in-process `WorkflowManager` class. tool_3 = a synthetic weather model in `server/tool3/`.
- **No real WRF.** tool_3 is a deterministic analytic model:
  - three moving Gaussian pressure lows, seeded from the start date and shifted and scaled by the ICBC source;
  - a diurnal cycle;
  - orographic enhancement from a procedural terrain;
  - land-only convective rain, scaled by the cumulus scheme;
  - rain intensity scaled by the microphysics scheme;
  - temperature bias and diurnal amplitude set by the PBL scheme;
  - more peaked precipitation at finer resolution;
  - run-specific smooth noise seeded from the physics combination.

  It writes one JSON file per domain per output hour (`data/runs/<run>/<dNN>/hour_NNN.json`), using write-then-rename so readers never see half-written files. Variables are PRECIP (mm/h), T2, WSPD10, RH2 and SLP.
- **Run timing:** 600 ms per forecast hour and 800 ms per preprocessing task by default. Both can be changed through environment variables.
- **Simulated failures:** a fresh run has a 15% chance (`FAIL_PROB`) of failing at a random hour with a "CFL violation" message. Without this, "restart a run that failed" (process 3) could never happen.
- **Persistence:** `data/state.json` holds runs and ensembles, with debounced atomic writes. If the server restarts, runs that were in progress are marked failed ("interrupted"), so they can be restarted.
- **Model provider:** the design has no model steps, so nothing calls a model. As instructed, `server/model.js` provides one swappable `callModel()` that runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. It is not used, and I wrote no prompts.

## Data formats and domain choices
- **Working region:** fixed at 30–50°N, 5°W–25°E, with procedural terrain and coastline. I picked a generic mid-latitude box on purpose rather than any region tied to a known system. There are no real map tiles, which keeps the app offline.
- **run_settings fields and options:**
  - start (UTC, rounded to the hour);
  - duration 3–72 h;
  - ICBC ∈ {GFS, ECMWF-IFS, ERA5, ICON};
  - outer resolution ∈ {27, 18, 9} km;
  - microphysics ∈ {Kessler, WSM6, Thompson, Morrison};
  - cumulus ∈ {Kain-Fritsch, Betts-Miller-Janjic, Grell-Freitas, None};
  - PBL ∈ {YSU, MYJ, MYNN};
  - an optional name.
- **domain_regions:** up to 3 rectangles in lat/lon with a 1:3 nest ratio. Each nest must lie inside its parent with a one-cell margin, and each domain is limited to 90×90 cells. These rules are enforced in `composeSimulationConfig`, not only in the UI.
- **workflow:** a fixed WPS/WRF-style chain: geogrid, then ungrib, then metgrid (which needs both), then real, then wrf.
  - **Reuse rule (process 4):** each preprocessing task has a hash key built from its inputs. geogrid depends on domains and resolution; ungrib on ICBC, start and duration; metgrid and real on both.
  - A child reuses a task when a compatible completed task exists. The parent is checked first, then any other run.
  - A task is reused only if everything it depends on is also reused. A physics-only change therefore reuses all four preprocessing steps.
- **Abort/restart:** abort works on queued, preprocessing or running runs. Restart works on failed or aborted runs and continues from the first unfinished task. For wrf it resumes from the last completed output hour, like a WRF restart file.
- **field_statistics:**
  - spatial aggregations for the time chart: mean, max, min, p90;
  - temporal aggregations for the map: mean, max, min, sum;
  - a point series for the clicked cell.

  When the variable is PRECIP the map defaults to sum (accumulation).
- **precip_features (the nine statistics):** all computed on d01 over the output available so far:
  - mean accumulation;
  - max accumulation;
  - std of accumulation;
  - max hourly rate;
  - mean hourly domain rate;
  - area fraction with accumulation ≥ 1 mm;
  - area fraction with accumulation ≥ 10 mm;
  - peak hour of the domain mean;
  - number of hours with domain mean ≥ 0.1 mm/h.

  PCA is done on z-scored features with power iteration, and the axes show explained variance.
- **color_setting options:** ICBC, microphysics, cumulus, PBL, resolution, run status, and lineage (root run). The last one is my addition so derived families can be seen.
- **ensemble:** `{id, name, members[], created}` with at least 2 members. Several ensembles can exist and can be deleted. Deleting one does not touch its runs.
- **ensemble_fields:**
  - uses each member's d01 field, resampled by nearest neighbour to a common grid;
  - the common grid covers the intersection of the members' d01 boxes, at the coarsest member resolution;
  - members are aligned by valid time, using the union of their times;
  - statistics use the members that have output at each time, so the view works while runs are still in progress, and the UI shows how many members were available.
- **statistic_settings:** a statistic over members (mean, median, std, min, max, range) plus how the map aggregates over the brushed window (mean, max, min, sum).
- **"Heat matrices":** the design does not say what the axes are. I drew two:
  - member × time, showing each member's domain mean;
  - latitude × time, showing the zonal mean of the ensemble statistic.

  Brushing either one sets ensemble_time.
- **scenario:**
  - a variable, an operator (≥ or ≤), a threshold, an accumulation or averaging window of 1–24 h, and a from/to time window;
  - PRECIP is summed over the trailing window, while other variables are averaged over it;
  - the probability is the fraction of members with output that meet the condition.

  The views are a latitude×time probability matrix, a member×time matrix (the fraction of the domain where each member meets the condition), a map at the selected time, and a map of the "at least once in the window" probability. Clicking a column sets scenario_time.

## Layout, styling and interaction
- **Layout:** the left sidebar is always visible. It holds the runs overview tree, the ensemble builder, and details for the selected run (settings, progress bar, workflow task list with reuse marks, and the Abort, Restart, Derive child and Explore buttons). The main area has four tabs: Setup, Run, Compare and Ensemble.
- **Runs graph:** drawn as an indented tree of parent→child derivations. Node colour shows status, a progress ring shows running runs, and a checkbox per node adds it to the ensemble.
- **Live updates:** the UI polls every 1.5 s. The Run view updates whenever a new output file appears and shows a "live" badge.
- **Derive mode:** the form and domains are prefilled from the parent, a banner names the parent, and changed fields are highlighted.
- **Domains:** drawn by dragging on the terrain map. The cell count shows live, and over-limit domains are flagged in red.
- **Colour maps:** sequential per variable (precip blues to purple, temperature diverging, and so on), "prob" for probabilities, and "spread" for std and range.
- **Confirmation:** Abort and deleting an ensemble ask for confirmation.

## Steps not in the design
None were added to the workflow. Things the implementation needed but which are not transformations: simulated failure injection and server-restart recovery in tool_2.

## Did the design remind me of a published system?
Yes, loosely. A web-based visual analytics tool for setting up, running and comparing WRF simulations, with a workflow manager, a run-derivation graph, PCA of precipitation statistics, and ensemble scenario probabilities, reminds me of visual analytics work on managing WRF ensembles for operational urban forecasting, which I believe came from an industrial research lab in Brazil (Rio de Janeiro). I cannot name the paper or its system with confidence, and I did not look it up.

Choices that came from prior knowledge rather than from the design:
- **WRF task names** (geogrid, ungrib, metgrid, real, wrf) and **physics scheme names** (WSM6, Thompson, Kain-Fritsch, YSU, MYJ, and so on). These come from general WRF knowledge, not from that system.
- **ICBC source names** (GFS, ECMWF-IFS, ERA5, ICON). General NWP knowledge.
- **Reusing preprocessing by matching inputs.** The design says the workflow "reuses compatible preprocessing results". Which WPS stages depend on which settings is WRF knowledge.

I deliberately did not use a Brazilian region, so the map does not copy that system. The heat-matrix axes, the nine precipitation statistics, the layout, and the scenario semantics are my own guesses, not recalled from the paper.
