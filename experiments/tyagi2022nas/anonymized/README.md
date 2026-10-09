# System X — causal graph explorer

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, six processes, all `tool`/`human` steps).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest
npm run build      # type-check + production build
```

Pick a dataset → edit the suggested causal graph → train → run the genetic search →
explore the landscape, brush regions, adopt consensus edges, and pick a final graph.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[human select]` r1 → r2 | `src/components/DatasetPicker.tsx` (data: `src/lib/datasets.ts`) |
| 1 | `[tool select]` → r3_1 | `selectInitialGraph` in `src/lib/process1.ts` |
| 1 | `[human modify]` r3_1 → r3_2 | `src/components/GraphEditor.tsx`, `editGraph` in `src/state.ts` |
| 1 | `[tool train]` → r4 + r5 | `trainModel` in `src/lib/process1.ts` |
| 2 | `[tool generate]` → r6_1 | `generateGenomes` in `src/lib/process2.ts` |
| 2 | `[tool translate]` → r7 | `decodeGenome` / `initialPopulation` |
| 2 | `[tool evaluate]` → r8 | `Scorer.score` in `src/lib/scoring.ts` (via `evaluatePopulation`) |
| 2 | `[tool evaluate]` → r9 | `agreementScore` in `src/lib/scoring.ts` |
| 2 | `[tool select]` → r10 + r11 | `selectSurvivors` |
| 2 | `[tool compose]` → r12_1 | `crossover` |
| 2 | `[tool modify]` → r12_2 | `mutate` |
| 2 | `[tool translate]` → r13 | `decodeGenome` in `nextGeneration` |
| 2 | `[tool compose]` → r7 (loop) | `mergePopulation`; loop in `evolve` (`src/App.tsx`) |
| 3 | `[tool generate]` → r14 | `generateLandscapeGraphs` in `src/lib/process3.ts` |
| 3 | `[tool match]` → r15 | `matchGraphs` |
| 3 | `[tool translate]` → r16 | `projectMDS` (`classicalMDS` in `src/lib/stats.ts`) |
| 3 | `[tool compose]` → r17 | `src/components/LandscapeView.tsx` + r8 histogram (`App.tsx`) |
| 3 | `[human select]` → r18 | click a point in `LandscapeView` |
| 3 | `[tool translate]` → r19 | `GraphView` with `compare` (`src/components/GraphView.tsx`) |
| 4 | `[human select]` → r20 | drag a rectangle in `LandscapeView` |
| 4 | `[tool select]` → r21 | `graphsInRegion` in `src/lib/process4.ts` |
| 4 | `[tool generate]` → r6_2 | `breedFromGraphs` |
| 4 | `[tool translate]` → r22 | `decodeAll` |
| 5 | `[tool extract]` → r23 | `edgeFrequency` in `src/lib/process5.ts` |
| 5 | `[human select]` → r24 | `src/components/EdgeFrequencyMatrix.tsx` |
| 5 | `[human modify]` → r3_3 | `applyConsensus`, "Apply consensus to my graph" |
| 6 | `[human specify]` → r25 | criterion buttons in `App.tsx` |
| 6 | `[tool select]` → r26 | `pickGraph` in `src/lib/process6.ts` |
| 6 | `[tool evaluate]` → r27 | `evaluateGraph` |

The design has no `model` steps, so the app makes no LLM calls.
