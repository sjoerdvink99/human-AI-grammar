# NOTES — decisions the design did not determine

The design has 8 process expressions and nothing else. The name is "System X"; goal, descriptions, representation descriptions, references and images are all empty, and every identifier is an opaque `rN`. Everything below beyond the step structure is my choice.

## Model provider
* **The design has no `model` steps.** Every transformation is `human`, `tool_1`, `tool_2` or `tool_3`, and none is generative (`~`). So the app makes no Claude CLI calls, and I did not add a provider wrapper with nothing to wrap. If a model step is added later, it should go behind a single `callModel(prompt, schema)` function in `server/` that runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Domain and meaning of the representations
* **Domain:** ensemble flood simulation on a terrain. I inferred it from the pattern *visual + spatial selections → spec → workflow graph → delegated jobs → run graph → numeric results*, followed by branching a graph node with a modified spec.
* **r1** is a terrain height map shown as a hill-shaded image: a procedural valley by default, or an uploaded image read as grayscale. **r2** is the simulation parameters. **r3\*** is rectangles of kind *source* or *barrier*. **r4** is the scenario spec. **r5** is the workflow DAG. **r6\*** is the per-member job records. **r7** is the run tree, with scenario nodes holding member-run nodes and branches as children. **r8\*** is each run's area/volume/max-depth series plus depth frames.
* **Tool instances:** `tool_1` is the client-side analysis core (`src/tools/tool1.ts`). `tool_2` is the server job scheduler; I read its `delegate` and `execute` as one component. `tool_3` is the simulation running in worker threads.
* **r4 includes the terrain heights** even though r1 is not in the state right before compose. The regions refer to positions on r1, so the spec needs the terrain to be runnable.
* **Ensemble sampling:** member 0 is an unperturbed control run. The other members multiply inflow and rain by `1 + uncertainty·N(0,1)` with a seed derived from the scenario and member.
* **Simulation model:** a simple cellular water-flow scheme. Flow is proportional to surface-height differences, limited by the water available. Boundaries are open, infiltration is constant, and rain is uniform. The grid is 64×64 and depth frames are saved every 3 steps.
* **Compute pacing** (default 15 ms per step) is an artificial delay. Without it jobs finish in milliseconds and the job-control step (process 3) could not be used.
* **r16 commands** are pause / resume / cancel / rerun. **r17 statuses** are queued / running / paused / done / cancelled / failed. A command on a scenario node applies to all of that scenario's runs.
* **Process 4 timing:** the branch joins the tree (`r7_1 → r7_2`) only once all its jobs have finished, as the design orders it (`modify` after `execute`). Until then it shows under "Branches running". It can be selected and controlled there.
* **Branches restart at t = 0** with the modified spec. The design has no time selection for branching, so they do not continue from the parent's state.
* **r15 and r18 are one shared "focused node"** in the UI. The job commands (process 3) and "Branch from here…" (process 4) both act on it.
* **Process 2:** r10 holds per-step mean, median, min, max, p10 and p90. r11 sets the metric, the band (p10–p90 or min–max) and whether member lines show. r12\* is the band line chart, a mean water-depth map at the selected time, a histogram across members, and (once a probe exists) a probe-region depth chart. r13 is a time step picked by click or scrub. r14 is a probe rectangle drawn on the map.
* **Process 3** starts from `r7 + r12`. The run tree and the charts are therefore always on screen together.
* **Process 5:** r19 is the per-scenario run series. r20 is the per-scenario mean profiles, normalized 0..1 across the whole tree, plus relative spread (coefficient of variation of volume). r21 is the "world lines" view: one lane per scenario, indented under its parent, colored over time. r22 is colour-by (area / volume / max depth / spread).
* **Process 6:** r23\* is the checkboxes on scenario and run nodes. r24 is a named comparison set holding its scenario ids and run ids. Several sets can exist, with one active.
* **Process 7:** r26 sets the metric, the statistic (mean/median/min/max/p90) and group-by (scenario or run). r28\* is a line chart plus a bar chart. r29 is a brushed time range that the bar chart averages over.
* **Process 8:** r30 is a metric and a threshold. r31 is the probability over time that members exceed the threshold, per scenario, plus each run's peak value. r32\* is an exceedance line chart plus a dot plot of peaks. r33 is a value range brushed vertically on the dot plot; it dims runs outside the range and adds dashed exceedance lines for the brushed subset.
* **Versions** such as r12_1→r12_2→r12_3 are re-derived React renders, not stored copies, because no step compares them. r4_1/r4_2 and r7 versions are kept: each scenario keeps its own spec, and the tree has a version counter.

## Stack, data formats, persistence
* Vite + React 18 + TypeScript, zustand for state, Express on Node 20, `worker_threads` with a `SharedArrayBuffer` control flag for pause/cancel, and vitest. Charts are hand-written SVG and canvas, with no chart library.
* Workers load TypeScript through a small `worker-entry.mjs` bootstrap that calls `tsx/esm/api`'s `register()`.
* Results go over the wire as JSON, with frames encoded as base64 `Float32Array`. The client polls `/api/jobs` every 500 ms.
* Nothing is persisted. The server keeps jobs and results in memory and the client keeps the tree in memory, so a page reload loses the tree.
* The default port is 3801, because 3001 was already in use on this machine.

## Layout and styling
* Three columns: setup and workflow on the left (410 px), run tree with actions and comparison sets in the middle (330 px), and an analysis area with tabs (Ensemble / World lines / Compare / Exceedance) on the right.
* Light neutral theme with a dark header. The categorical palette starts blue/orange/green/purple. Blue ramps encode magnitudes and an orange ramp encodes uncertainty. Status badges are colored (grey queued, blue running, amber paused, green done, red failed).
* Interactions: drag to draw rectangles, erase by clicking a region, click or scrub to pick a time, drag horizontally to brush a time range, drag vertically to brush a value range.

## Verification
* `npm run build` (tsc + vite) passes and `npm test` passes (8 tests, including the scheduler with real workers: delegate, cancel, rerun).
* A Playwright walkthrough of all 8 processes in the running app produced no console errors. It covered: drawing a barrier, running, pause/resume, time pick and probe, branching with changed inflow (the tree went to v2), world-lines colour-by, creating a comparison set, a compare brush, and an exceedance brush.

## Did the design remind me of a published system?
Yes. The structure reminded me of **World Lines** (Waser, Fuchs, Ribičić, Schindler, Blöschl, Gröller, *IEEE TVCG 2010*), which integrates flood simulation, visual steering and a "world lines" tree of simulation branches. It also reminded me of the follow-up work by the same group: *Visdom* (Ribičić et al.) and the ensemble work on uncertain breach and barrier scenarios. I did not look anything up.

Choices that came from that recollection rather than from the design:
* the **flood-simulation domain** itself, with water **sources** and **barriers** drawn as regions on a terrain;
* reading r7 as a **tree of simulation branches**, and process 4 as "branch a what-if scenario from a node";
* the **World lines** tab and its name: lanes per branch, indented under their parent, colored along a time axis (process 5);
* treating runs as **uncertainty ensembles** (members with perturbed inflow and rain), and the exceedance-probability analysis (process 8);
* reading tool_2 as a compute scheduler with steering commands (pause/resume/cancel/rerun).

The simulation scheme, the parameter set, the UI layout, the chart types, the data formats and all names other than "world lines" are my own and are not taken from those papers.
