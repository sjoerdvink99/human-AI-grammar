# PLAN — System X

The design (`design.json`) has 8 processes, no goal, no descriptions, no representation
descriptions, no references and no images. Every transformation is a `human` or `tool`
step — **there are no model steps**, so no LLM provider is needed (see NOTES.md).

## Interpretation

Three tool instances appear: `tool_1` (compose / translate / extract / execute / modify — the
application's own analysis core), `tool_2` (delegate jobs; later executes categorical
commands on them — a job scheduler) and `tool_3` (execute jobs producing collections of numeric
output — a simulation engine). The pipeline *image → regions on the image → spec → workflow
graph → delegated jobs → run graph → numeric results*, followed by branching a node of the run
graph with a modified spec, is read as an **ensemble simulation steering** application:

* r1 is a terrain image (height map); the human sets simulation parameters (r2) and draws regions
  (water sources / barriers, r3*) on it.
* A scenario spec (r4) is translated into a workflow graph (r5); a scheduler (tool_2) splits it into
  member jobs (r6*); the jobs become nodes of a run tree (r7); a flood simulation (tool_3) runs each
  job and produces numeric time series + depth grids (r8*).
* Analyses (processes 2, 5, 7, 8), job control (3), what-if branching (4) and comparison sets (6)
  work on that shared state.

Stack: Vite + React + TypeScript client, Node (Express + worker_threads) server, zustand for
state, hand-written SVG/canvas charts, vitest for tests. No persistence (in-memory).

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 terrain | artifact visual | 64×64 height map rendered as hill-shaded image (procedural or uploaded) | src/tools/tool1.ts, src/components/MapCanvas.tsx |
| r2 params | instruction record | inflow, rain, infiltration, flow rate, relief, barrier height, steps, members, uncertainty, flood threshold, pacing | shared/types.ts `SimParams`, src/components/ParamsForm.tsx |
| r3 regions | selection spatial * | rectangles on the map, kind = source/barrier | shared/types.ts `Region` |
| r4 scenarioSpec | instruction record | params + regions + terrain + parent | shared/types.ts `ScenarioSpec` |
| r5 workflow | artifact graph | DAG: terrain → regions → sample → member_i → collect | `WorkflowGraph`, src/components/WorkflowView.tsx |
| r6 jobs | instruction record * | one job per member with sampled params + seed | `JobRecord`, server/scheduler.ts |
| r7 runTree | artifact graph | forest of scenario nodes with member-run children | `RunTree`, src/components/RunTree.tsx |
| r8 results | artifact numeric * | per run: area/volume/maxDepth series, depth frames, max-depth grid | `RunResult` |
| r9 ensembleTable | artifact tabular | rows run × t × metrics | `TableRow[]` |
| r10 ensembleStats | artifact tabular | per t: mean/min/max/p10/p90 | `StatRow[]` |
| r11 ensembleChartSpec | instruction record | metric, band, member lines | src/panels/EnsemblePanel.tsx |
| r12 ensembleCharts | artifact visual * | band line chart, water map, histogram (+ probe chart) | src/panels/EnsemblePanel.tsx |
| r13 timeSelection | selection numeric | time step | " |
| r14 probeRegion | selection spatial | rectangle on the water map | " |
| r15 controlTarget | selection graph | node in run tree | src/components/RunTree.tsx |
| r16 jobCommand | instruction categorical | pause / resume / cancel / rerun | " |
| r17 jobStatus | artifact categorical | queued / running / paused / done / cancelled / failed | " |
| r18 branchSource | selection graph | node in run tree (shared focus with r15) | " |
| r19 branchSeries | artifact numeric * | per-run series per scenario | src/tools/tool1.ts |
| r20 branchProfiles | artifact numeric * | per-scenario mean series normalized to 0..1 + spread | " |
| r21 worldLines | artifact visual | lanes of color strips over time following tree | src/panels/WorldLinesPanel.tsx |
| r22 colorBy | instruction categorical | area / volume / maxDepth / spread | " |
| r23 compareNodes | selection graph * | checked nodes | src/components/RunTree.tsx |
| r24 comparisonSet | artifact record | name + scenario ids + run ids | shared/types.ts |
| r25 comparisonTable | artifact tabular | rows run × t × metrics for the set | src/tools/tool1.ts |
| r26 compareSpec | instruction record | metric, statistic, group by | src/panels/ComparePanel.tsx |
| r27 compareResult | artifact tabular | group × t → value | src/tools/tool1.ts |
| r28 compareCharts | artifact visual * | line chart + bar chart over brushed range | src/panels/ComparePanel.tsx |
| r29 compareRange | selection numeric | brushed time range | " |
| r30 exceedSpec | instruction record | metric, threshold | src/panels/ExceedancePanel.tsx |
| r31 exceedResult | artifact tabular | scenario × t → P(exceed); run peaks | src/tools/tool1.ts |
| r32 exceedCharts | artifact visual * | exceedance line chart + peak dot plot | src/panels/ExceedancePanel.tsx |
| r33 peakRange | selection numeric | brushed peak-value range | " |

## Transformations (process order)

| P | step | code |
|---|---|---|
| 1 | human specify r2 | ParamsForm |
| 1 | human select r3* | MapCanvas draw mode |
| 1 | tool_1 compose r4 | `composeScenarioSpec` (tool1.ts) |
| 1 | tool_1 translate r5 | `translateSpecToWorkflow` |
| 1 | tool_2 delegate r6* | `delegate` (server/scheduler.ts) via POST /api/delegate |
| 1 | tool_1 compose r7 | `composeRunTree` |
| 1 | tool_3 execute r8* | server/worker.ts → shared/simulate.ts `simulate` |
| 2 | tool_1 extract r9 | `extractTable` |
| 2 | tool_1 execute r10 | `executeEnsembleStats` |
| 2 | human specify r11 | EnsemblePanel controls |
| 2 | tool_1 translate r12* | EnsemblePanel charts |
| 2 | human select r13 / r14 | click/drag line chart; draw probe on map |
| 3 | human select r15, specify r16 | RunTree focus + command buttons |
| 3 | tool_2 execute r17 | `executeCommand` (scheduler) via POST /api/command |
| 4 | human select r18, modify r4→r4_2 | RunTree "Branch" → SetupPanel branch mode |
| 4 | tool_1 translate r5_2, tool_2 delegate r6_2, tool_3 execute r8_2 | same functions |
| 4 | tool_1 modify r7→r7_2 | `modifyRunTreeAddBranch` (when branch jobs finish) |
| 5 | tool_1 extract r19, translate r20, translate r21, human specify r22 | WorldLinesPanel + tool1 |
| 6 | human select r23*, tool_1 compose r24 | RunTree checkboxes + `composeComparisonSet` |
| 7 | extract r25, specify r26, execute r27, translate r28, select r29 | ComparePanel + tool1 |
| 8 | specify r30, execute r31, translate r32, select r33 | ExceedancePanel + tool1 |

## Images
None in the design.

## Open choices (defaults taken)
* Provider: none needed (no model steps).
* Persistence: in-memory server + client state.
* Layout: three columns — setup / run tree / analysis tabs.
