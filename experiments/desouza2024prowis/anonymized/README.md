# System X — flood-scenario ensemble steering

![Screenshot of the rebuilt app](screenshot.webp)

Built from the Human-AI grammar design in `design.json` (8 processes, all human and tool steps).

```bash
npm install
npm run dev     # server on :3801 (tool_2 / tool_3), Vite client on http://localhost:5173
npm test        # vitest: tool_1 chain, simulation, scheduler with real worker threads
npm run build   # type check + client bundle
npm start       # build, then serve everything from :3801 (PORT to override)
```

## How to use

1. **Set up** (left): draw water sources and barriers on the terrain (or upload a grayscale height map), set parameters, press **Run ensemble**.
2. **Run tree** (middle): watch jobs, select a node, and use pause/resume/cancel/rerun on it. **Branch from here…** loads that scenario into the editor so you can change it and run a branch. Tick nodes and **Create** a comparison set.
3. **Analysis** (right): *Ensemble* (bands, water map with probe, histogram), *World lines* (branch lanes colored over time), *Compare* and *Exceedance* (both use the comparison set).

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | human specify r2 | `src/components/SetupPanel.tsx` (parameter form) |
| 1 | human select r3* | `src/components/MapCanvas.tsx` (draw source/barrier rectangles) |
| 1 | tool_1 compose r4 | `composeScenarioSpec` in `src/tools/tool1.ts` |
| 1 | tool_1 translate r5 | `translateSpecToWorkflow` (shown by `WorkflowView.tsx`) |
| 1 | tool_2 delegate r6* | `delegate` in `server/scheduler.ts` (`POST /api/delegate`) |
| 1 | tool_1 compose r7 | `composeRunTree` |
| 1 | tool_3 execute r8* | `server/worker.ts` → `simulate` in `shared/simulate.ts` |
| 2 | tool_1 extract r9 / execute r10 | `extractTable`, `executeEnsembleStats` |
| 2 | human specify r11, translate r12*, select r13 / r14 | `src/panels/EnsemblePanel.tsx` |
| 3 | human select r15, specify r16 | `src/components/RunTree.tsx` (focus + command buttons) |
| 3 | tool_2 execute r17 | `executeCommand` in `server/scheduler.ts` (`POST /api/command`) |
| 4 | human select r18, modify r4→r4_2 | `startBranch` in `src/store.ts` + `SetupPanel` branch mode |
| 4 | translate r5_2, delegate r6_2, execute r8_2 | same functions as process 1 (`runScenario` in `store.ts`) |
| 4 | tool_1 modify r7→r7_2 | `modifyRunTreeAddBranch` (called from `poll` when all branch jobs finish) |
| 5 | extract r19, translate r20 | `extractBranchSeries`, `translateBranchProfiles` |
| 5 | translate r21, specify r22, translate r21_2 | `src/panels/WorldLinesPanel.tsx` |
| 6 | human select r23*, tool_1 compose r24 | RunTree checkboxes, `composeComparisonSet` |
| 7 | extract r25, execute r27 | `extractComparisonTable`, `executeCompare` |
| 7 | specify r26, translate r28*, select r29 | `src/panels/ComparePanel.tsx` |
| 8 | execute r31 | `executeExceedance` |
| 8 | specify r30, translate r32*, select r33 | `src/panels/ExceedancePanel.tsx` |

Representation types are in `shared/types.ts`. Application state, with each field named after its representation, is in `src/store.ts`. See `PLAN.md` for the full mapping and `NOTES.md` for the decisions the design left open.
